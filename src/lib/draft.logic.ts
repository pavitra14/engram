/** Capture-bar state, shared by every screen and testable without React Native. */
export const CAPTURE_DRAFT_KEY = 'capture_draft';

export type Submission = Readonly<{ words: string }>;
type Snapshot = Readonly<{ words: string; saving: boolean }>;

export class CaptureDraft {
  private state: Snapshot = { words: '', saving: false };
  private pending: Submission | null = null;
  private listeners = new Set<() => void>();

  snapshot = (): Snapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private show(words: string, saving = this.state.saving): void {
    if (words === this.state.words && saving === this.state.saving) return;
    this.state = { words, saving };
    this.listeners.forEach((listener) => listener());
  }

  edit(words: string): boolean {
    if (this.pending || words === this.state.words) return false;
    this.show(words);
    return true;
  }

  /** Only one send or editor hand-off may be pending, even across screens. */
  begin(): Submission | null {
    if (this.pending || !this.state.words.trim()) return null;
    this.pending = { words: this.state.words };
    this.show(this.state.words, true);
    return this.pending;
  }

  /** Clear on the durable database commit, not when the button is pressed. */
  stored(submission: Submission): void {
    if (submission === this.pending) this.show('', true);
  }

  /** Failure leaves the original words untouched; stale completions do nothing. */
  finish(submission: Submission): void {
    if (submission !== this.pending) return;
    this.pending = null;
    this.show(this.state.words, false);
  }

  forget(): void {
    this.show('');
  }
}
