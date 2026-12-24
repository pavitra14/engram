/**
 * When Today says a backup has stopped working (#76), and what it says. Only for backups
 * that are on: someone who chose not to have one is never told about it. No phone in
 * here; tested in scripts/check.ts.
 */
export const DAY = 86_400_000;
export const WEEK = 7 * DAY;

/** A weekly backup is written on the first opening after a week, so older than this means it isn't being written. */
export const TOO_OLD = 10 * DAY;

/** "Not now" hides the card this long. The Google one waits longer: only fewer notes or a full backup help. */
export const HIDE_FOR = { weekly: WEEK, google: 30 * DAY } as const;

export type Failure = { at: number; message: string };

export function parseFailure(raw: string | null | undefined): Failure | null {
  if (!raw) return null;
  try {
    const f = JSON.parse(raw) as Partial<Failure>;
    return typeof f.at === 'number' && typeof f.message === 'string' ? { at: f.at, message: f.message } : null;
  } catch {
    return null;
  }
}

/** Whether to write the weekly backup now. A last one dated in the future (the clock was wrong) counts as due. */
export const weeklyDue = (last: number, now: number, notes: number): boolean => notes > 0 && (now - last >= WEEK || last > now);

export type Hidden = { kind: Warning['kind']; until: number };

export function parseHidden(raw: string | null | undefined): Hidden | null {
  const m = /^(weekly|google):(\d+)$/.exec(raw ?? '');
  return m ? { kind: m[1] as Hidden['kind'], until: Number(m[2]) } : null;
}

export const hide = (kind: Warning['kind'], now: number): string => `${kind}:${now + HIDE_FOR[kind]}`;

export type Warning = { kind: 'weekly' | 'google'; title: string; body: string };

export function backupWarning({
  weeklyOn,
  last,
  failure,
  notes,
  googleOn,
  googleBig,
  hidden,
  now,
  day,
}: {
  weeklyOn: boolean;
  /** When the weekly backup was last written, or 0. */
  last: number;
  failure: Failure | null;
  notes: number;
  googleOn: boolean;
  /** The Google copy has grown past what Google keeps, so it is no longer renewed. */
  googleBig: boolean;
  hidden: Hidden | null;
  now: number;
  /** A date as the person reads it, "12 December". */
  day: (at: number) => string;
}): Warning | null {
  const showing = (kind: Warning['kind']) => !(hidden && hidden.kind === kind && now < hidden.until && hidden.until - now <= HIDE_FOR[kind]);
  if (weeklyOn && notes > 0 && (failure || (last > 0 && now - last > TOO_OLD)) && showing('weekly')) {
    return {
      kind: 'weekly',
      title: 'Your weekly backup has stopped',
      body: `Engram can’t write to the backup folder. It may have been moved or deleted. ${last > 0 ? `The last backup is from ${day(last)}.` : 'No backup has been written yet.'} Choose a folder and a new one is written straight away.`,
    };
  }
  if (googleOn && googleBig && showing('google')) {
    return {
      kind: 'google',
      title: 'Your Google backup is no longer up to date',
      body: 'Your notes have grown past the 24 MB Google keeps for one app, so newer notes are not in that copy. A full backup holds everything.',
    };
  }
  return null;
}
