import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { File, Paths } from 'expo-file-system';
import { useDb } from '@/db/provider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import * as repo from '@/db/repo';

import { capture, deleteMedia, importMedia, remindFromWords } from './capture';
import { count, M } from '@/lib/usage';
import { joinSections, joinWav } from './voice.logic';

export const SPEECH_LANGS = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'hi-IN', label: 'Hindi' },
] as const;

export function defaultSpeechLang(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    if (SPEECH_LANGS.some((l) => l.code === locale)) return locale;
  } catch {
    // fall through
  }
  return 'en-US';
}

export async function speechLang(db: Parameters<typeof repo.getMeta>[0]): Promise<string> {
  return (await repo.getMeta(db, 'speech_lang')) ?? defaultSpeechLang();
}

/** True when this phone can transcribe speech without sending audio anywhere. */
export function canTranscribeOnDevice(): boolean {
  try {
    return (
      Platform.OS === 'android' &&
      Number(Platform.Version) >= 33 &&
      ExpoSpeechRecognitionModule.isRecognitionAvailable() &&
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()
    );
  } catch {
    return false;
  }
}

type Phase = 'idle' | 'listening' | 'paused' | 'saving';
type Mode = 'transcribe' | 'record';

const join = (a: string, b: string) => (a && b ? `${a} ${b}` : a || b).trim();

/** Joins the recordings of each stretch into one file. Pieces that cannot be joined: the longest is kept. */
async function joinAudio(uris: string[]): Promise<string | null> {
  if (uris.length === 0) return null;
  if (uris.length === 1) return uris[0];
  try {
    const files = uris.map((u) => new File(u));
    const bytes = await Promise.all(files.map((f) => f.bytes()));
    const whole = joinWav(bytes);
    if (whole) {
      const out = new File(Paths.cache, `voice-joined-${Date.now()}.wav`);
      if (out.exists) out.delete();
      out.create();
      await out.write(whole);
      for (const u of uris) deleteMedia(u);
      return out.uri;
    }
    const longest = bytes.reduce((best, b, i) => (b.length > bytes[best].length ? i : best), 0);
    uris.forEach((u, i) => i !== longest && deleteMedia(u));
    return uris[longest];
  } catch {
    return uris[0];
  }
}

/**
 * Voice capture. Where the phone has on-device speech recognition, the note
 * is transcribed live and the audio is kept. Otherwise the audio alone is
 * recorded. Audio is never sent to a server.
 */
export function useVoice(onNotice: (message: string) => void) {
  const db = useDb();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [phase, setPhase] = useState<Phase>('idle');
  const [mode, setMode] = useState<Mode>('transcribe');
  const [text, setText] = useState('');
  const [level, setLevel] = useState(0);
  const [startedAt, setStartedAt] = useState(0);

  const phaseRef = useRef<Phase>('idle');
  const modeRef = useRef<Mode>('transcribe');
  const finals = useRef('');
  // Each stretch of speech between pauses, kept apart so a long note can be set out in paragraphs.
  const segments = useRef<string[]>([]);
  const interim = useRef('');
  // After a pause: the words and recordings of each finished stretch.
  const sections = useRef<string[]>([]);
  const audioParts = useRef<string[]>([]);
  const pausing = useRef(false);
  const autoPaused = useRef(false);
  const held = useRef(0);
  const [heldMs, setHeldMs] = useState(0);
  const cancelled = useRef(false);
  const started = useRef(0);
  const fallbackPending = useRef(false);
  const notice = useRef(onNotice);
  useEffect(() => {
    notice.current = onNotice;
  });

  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const reset = useCallback(() => {
    finals.current = '';
    segments.current = [];
    sections.current = [];
    audioParts.current = [];
    pausing.current = false;
    autoPaused.current = false;
    interim.current = '';
    cancelled.current = false;
    setText('');
    setLevel(0);
    go('idle');
  }, []);

  const save = useCallback(
    async (body: string, uri: string | null, mime: string, ext: string) => {
      go('saving');
      try {
        if (cancelled.current || (!body && !uri)) {
          if (uri) deleteMedia(uri);
          if (!cancelled.current) notice.current('Nothing was recorded.');
          return;
        }
        const media = uri ? await importMedia(uri, mime, ext) : null;
        if (uri && media) deleteMedia(uri);
        // A note over a minute long with several pauses reads better as one paragraph per stretch of speech.
        const long = sections.current.length === 0 && Date.now() - started.current > 60_000 && segments.current.length >= 3;
        const words = long ? [...segments.current, interim.current.trim()].filter(Boolean).join('\n\n') : body;
        const saved = await capture(db, {
          kind: 'voice',
          body: words,
          media_path: media,
          duration_ms: Date.now() - started.current,
          source: 'voice',
        });
        count(M.voice);
        // "Call the bank Friday at ten" spoken aloud sets its reminder, the same as when typed.
        await remindFromWords(db, saved, 'voice');
      } catch (e) {
        notice.current(`Could not save the voice note. ${e instanceof Error ? e.message : ''}`.trim());
      } finally {
        reset();
      }
    },
    [db, reset],
  );

  const startRecorder = useCallback(async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      notice.current('Microphone access is off. Turn it on in system settings to record.');
      reset();
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    modeRef.current = 'record';
    setMode('record');
    started.current = Date.now();
    setStartedAt(started.current);
    go('listening');
  }, [recorder, reset]);

  const beginSession = useCallback(async () => {
    ExpoSpeechRecognitionModule.start({
      lang: await speechLang(db),
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: true,
      recordingOptions: { persist: true },
      volumeChangeEventOptions: { enabled: true, intervalMillis: 90 },
    });
  }, [db]);

  const start = useCallback(async () => {
    if (phaseRef.current !== 'idle') return;
    cancelled.current = false;
    finals.current = '';
    segments.current = [];
    sections.current = [];
    audioParts.current = [];
    interim.current = '';
    setText('');
    try {
      if (!canTranscribeOnDevice()) {
        await startRecorder();
        return;
      }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        notice.current('Microphone access is off. Turn it on in system settings to record.');
        return;
      }
      modeRef.current = 'transcribe';
      setMode('transcribe');
      started.current = Date.now();
      setStartedAt(started.current);
      go('listening');
      await beginSession();
    } catch (e) {
      notice.current(`Could not start recording. ${e instanceof Error ? e.message : ''}`.trim());
      reset();
    }
  }, [reset, startRecorder, beginSession]);

  const switchToRecorder = useCallback(() => {
    if (!fallbackPending.current) return;
    fallbackPending.current = false;
    phaseRef.current = 'idle';
    startRecorder().catch(() => reset());
  }, [startRecorder, reset]);

  const finishRecorder = useCallback(async () => {
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
    } catch {
      // Stopping an already-stopped recorder is harmless.
    }
    await save('', recorder.uri ?? null, 'audio/mp4', 'm4a');
  }, [recorder, save]);

  /** Saves what a recognised note holds: the words of every stretch and the joined recording. */
  const finishTranscribed = useCallback(async () => {
    const current = join(finals.current, interim.current);
    const body = sections.current.length ? joinSections(sections.current, current) : current;
    const uri = await joinAudio(audioParts.current);
    audioParts.current = [];
    await save(body, uri, 'audio/wav', 'wav');
  }, [save]);

  const stop = useCallback(() => {
    const p = phaseRef.current;
    if (p !== 'listening' && p !== 'paused') return;
    if (modeRef.current === 'record') void finishRecorder();
    else if (p === 'paused') void finishTranscribed();
    else ExpoSpeechRecognitionModule.stop();
  }, [finishRecorder, finishTranscribed]);

  const cancel = useCallback(() => {
    const p = phaseRef.current;
    if (p !== 'listening' && p !== 'paused') return;
    cancelled.current = true;
    if (modeRef.current === 'record') void finishRecorder();
    else if (p === 'paused') {
      for (const u of audioParts.current) deleteMedia(u);
      audioParts.current = [];
      void save('', null, 'audio/wav', 'wav');
    } else ExpoSpeechRecognitionModule.abort();
  }, [finishRecorder, save]);

  /** Holds the recording. Words and audio so far are kept; resuming carries on in a new paragraph. */
  const pause = useCallback(
    (auto = false) => {
      if (phaseRef.current !== 'listening') return;
      held.current = Date.now() - started.current;
      setHeldMs(held.current);
      setLevel(0);
      if (auto) autoPaused.current = true;
      if (modeRef.current === 'record') {
        recorder.pause();
        go('paused');
      } else {
        // The session ends; the "end" event below files its words and moves to "paused".
        pausing.current = true;
        ExpoSpeechRecognitionModule.stop();
      }
    },
    [recorder],
  );

  const resume = useCallback(async () => {
    if (phaseRef.current !== 'paused') return;
    started.current = Date.now() - held.current;
    setStartedAt(started.current);
    try {
      if (modeRef.current === 'record') recorder.record();
      else {
        finals.current = '';
        interim.current = '';
        await beginSession();
      }
      go('listening');
    } catch (e) {
      notice.current(`Could not carry on recording. Save what you have. ${e instanceof Error ? e.message : ''}`.trim());
    }
  }, [recorder, beginSession]);

  // Leaving the app (a call, the home button) holds the recording instead of recording silence.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') pause(true);
      else if (autoPaused.current) {
        autoPaused.current = false;
        notice.current('Paused while you were away. Tap Resume to carry on.');
      }
    });
    return () => sub.remove();
  }, [pause]);

  useSpeechRecognitionEvent('result', (e) => {
    const t = e.results[0]?.transcript ?? '';
    if (e.isFinal) {
      finals.current = join(finals.current, t);
      if (t.trim()) segments.current.push(t.trim());
      interim.current = '';
    } else {
      interim.current = t;
    }
    setText(joinSections(sections.current, join(finals.current, interim.current)));
  });

  useSpeechRecognitionEvent('volumechange', (e) => {
    // The recogniser reports roughly -2 (silence) to 10 (loud).
    setLevel(Math.max(0, Math.min(1, (e.value + 2) / 12)));
  });

  useSpeechRecognitionEvent('audioend', (e) => {
    if (e.uri) audioParts.current.push(e.uri);
  });

  useSpeechRecognitionEvent('error', (e) => {
    if (phaseRef.current !== 'listening' || modeRef.current !== 'transcribe') return;
    if (pausing.current) return;
    if (e.error === 'aborted' || e.error === 'no-speech' || e.error === 'speech-timeout') return;
    const nothingYet = !finals.current && !interim.current;
    if (nothingYet && !cancelled.current) {
      // Usually the offline speech pack for this language is missing. Keep the note as audio.
      notice.current('On-device transcription is unavailable for this language, so this note is audio only. See Settings.');
      fallbackPending.current = true;
      setTimeout(switchToRecorder, 1500); // in case no "end" event follows
    }
  });

  useSpeechRecognitionEvent('end', () => {
    if (modeRef.current !== 'transcribe') return;
    if (phaseRef.current !== 'listening') return;
    if (pausing.current) {
      // A pause: file this stretch's words as a paragraph and wait.
      pausing.current = false;
      const part = join(finals.current, interim.current);
      if (part) sections.current.push(part);
      finals.current = '';
      interim.current = '';
      go('paused');
      return;
    }
    if (fallbackPending.current) {
      switchToRecorder();
      return;
    }
    void finishTranscribed();
  });

  return { phase, mode, text, level, startedAt, heldMs, start, stop, cancel, pause, resume };
}
