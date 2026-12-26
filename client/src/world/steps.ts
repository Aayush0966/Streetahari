/**
 * Long work in short steps. A builder written as a generator yields wherever it could pause;
 * `run` goes straight through it, `Pace` spreads it out so that the page stays alive.
 */
export type Steps<T> = Generator<void, T, unknown>;

/** All at once, for tests, workers and whoever cannot wait. */
export function run<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/** After the next picture, or soon where there are none (a hidden tab). */
export const breathe = () =>
  new Promise<void>((resolve) => {
    const id = window.setTimeout(resolve, 60);
    requestAnimationFrame(() => {
      window.clearTimeout(id);
      window.setTimeout(resolve);
    });
  });

/** Let whatever else is waiting go first. */
const step = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

export class Pace {
  private until = 0;

  constructor(
    /** Milliseconds of building at a stretch. */
    private readonly budget: () => number,
    /** Whether a picture has to be drawn after every stretch. */
    private readonly drawing: () => boolean,
    private readonly signal: AbortSignal,
  ) {}

  /** Go on if there is time left, or else let the page have its turn. */
  async rest() {
    this.signal.throwIfAborted();
    if (performance.now() < this.until) return;
    await (this.drawing() ? breathe() : step());
    this.signal.throwIfAborted();
    this.until = performance.now() + this.budget();
  }

  async spread<T>(steps: Steps<T>): Promise<T> {
    for (;;) {
      await this.rest();
      do {
        const next = steps.next();
        if (next.done) return next.value;
      } while (performance.now() < this.until);
    }
  }

  /** Something that cannot pause. */
  async once<T>(build: () => T): Promise<T> {
    await this.rest();
    return build();
  }

  async each<T>(list: Iterable<T>, act: (item: T) => void) {
    for (const item of list) {
      await this.rest();
      act(item);
    }
  }
}
