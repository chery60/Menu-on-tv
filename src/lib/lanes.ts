/** Too much was waiting to be saved. Nothing was changed, so the same request can be sent again. */
export class BusyError extends Error {
  constructor(options?: ErrorOptions) {
    super('A lot is happening at once. Try again in a moment.', options);
  }
}

export interface LaneLimits {
  /** Keys working at the same time. */
  readonly width: number;
  /** Tasks one key may have, the running one included. */
  readonly depth: number;
  /** A task that waited longer than this is turned away instead of run: whoever asked has given up by then. */
  readonly waitMs: number;
}

/**
 * Tasks with the same key run one after another; different keys side by side, up to `width`. What doesn't fit is told
 * so with a `BusyError` instead of waiting without end, so one busy key can't hold up the others.
 */
export class Lanes {
  private readonly tails = new Map<string, Promise<unknown>>();
  private readonly depths = new Map<string, number>();
  private readonly waiting: (() => void)[] = [];
  private running = 0;

  constructor(private readonly limits: LaneLimits) {}

  async run<R>(key: string, task: () => Promise<R>): Promise<R> {
    const depth = this.depths.get(key) ?? 0;
    if (depth >= this.limits.depth) throw new BusyError();
    this.depths.set(key, depth + 1);
    const asked = performance.now();
    const result = (this.tails.get(key) ?? Promise.resolve()).then(() =>
      this.withRoom(() => {
        if (performance.now() - asked > this.limits.waitMs) throw new BusyError();
        return task();
      }),
    );
    this.tails.set(
      key,
      result.catch(() => undefined),
    );
    try {
      return await result;
    } finally {
      const left = (this.depths.get(key) ?? 1) - 1;
      if (left > 0) this.depths.set(key, left);
      else {
        this.depths.delete(key);
        this.tails.delete(key);
      }
    }
  }

  private async withRoom<R>(run: () => R | Promise<R>): Promise<R> {
    if (this.running >= this.limits.width) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.running += 1;
    try {
      return await run();
    } finally {
      // The room passes straight to the next one waiting, so nobody can slip in between.
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
