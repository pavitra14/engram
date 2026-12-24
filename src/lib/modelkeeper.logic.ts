/**
 * Keeps one language model in memory only while Engram is on screen (#68). Google Play
 * counts what an app holds in the background, and Android closes the largest apps first.
 *
 * A model is never let go while it is working: native code would be reading memory that is
 * gone. It goes as soon as the last piece of work ends. Knows nothing about the phone or the
 * model, so scripts/check.ts can test it.
 */
export class ModelKeeper<T extends { dispose: () => void }> {
  private held: T | null = null;
  private loading: Promise<void> | null = null;
  private working = 0;
  private hidden = false;
  private leaving = false;

  constructor(
    private readonly make: () => Promise<T>,
    private readonly onChange: (loaded: boolean) => void = () => {},
  ) {}

  /** Whether work can be given to it now. False once Engram is hidden, even while the last work ends. */
  get ready(): boolean {
    return this.held !== null && !this.hidden && !this.leaving;
  }

  /** Loads the model unless it is loaded or Engram is hidden. */
  load(): Promise<void> {
    if (this.hidden) return Promise.resolve();
    this.leaving = false;
    if (this.held) return Promise.resolve();
    this.loading ??= (async () => {
      try {
        this.held = await this.make();
      } finally {
        this.loading = null;
      }
      this.settle();
      if (this.held) this.onChange(true);
    })();
    return this.loading;
  }

  /** Runs some work with the model, or gives null when there is none to use. */
  async use<R>(work: (model: T) => Promise<R>): Promise<R | null> {
    const model = this.held;
    if (!model || !this.ready) return null;
    this.working += 1;
    try {
      return await work(model);
    } finally {
      this.working -= 1;
      this.settle();
    }
  }

  /** Engram left the screen: let the model go. */
  hide(): void {
    this.hidden = true;
    this.settle();
  }

  /** Engram is back. The model stays away until the next `load`, unless it never left. */
  show(): void {
    this.hidden = false;
  }

  /** Switched off: let the model go until the next `load`. */
  drop(): void {
    this.leaving = true;
    this.settle();
  }

  private settle(): void {
    if (!this.held || this.working > 0 || !(this.hidden || this.leaving)) return;
    const model = this.held;
    this.held = null;
    try {
      model.dispose();
    } catch {
      // Nothing useful to do if the native side has already let go.
    }
    this.onChange(false);
  }
}
