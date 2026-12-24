/**
 * What "Report a problem" puts in the email (#75): which Engram and which Android, and from
 * the error screen the error it shows. No note, no count and no id ever goes in here.
 * Tested in scripts/check.ts.
 */
export const CONTACT = 'contact@engrm.app';

export const PLAY_APP = 'market://details?id=dev.pavitra.engram';
export const PLAY_PAGE = 'https://play.google.com/store/apps/details?id=dev.pavitra.engram';

export type Versions = {
  /** Engram's own, "0.17.0". */
  app: string;
  /** "16", when the phone says it. */
  android?: string | null;
  /** 36 */
  api?: number | string | null;
};

export function versionLine({ app, android, api }: Versions): string {
  const phone = android ? `Android ${android}${api ? ` (API ${api})` : ''}` : api ? `Android API ${api}` : 'Android';
  return `Engram ${app}, ${phone}`;
}

/** The mailto: address that opens a problem report. `details` is the crash screen's own text. */
export function reportUrl(v: Versions, details?: string): string {
  const body = ['What happened, and what were you doing just before?', '', '', '', '---', versionLine(v), ...(details ? ['', details] : [])].join('\n');
  // Mail apps read %20 as a space but some show a + as it is, so no URLSearchParams here.
  return `mailto:${CONTACT}?subject=${encodeURIComponent(`A problem in Engram ${v.app}`)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
}
