// Single-queue throttle for outbound calls. Each task starts at least `gapMs` after the
// previous task started. Used for Nominatim, whose policy is one request per second.

export type ThrottleOptions = {
  gapMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export type Throttle = <T>(fn: () => Promise<T>) => Promise<T>;

export const DEFAULT_THROTTLE_GAP_MS = 1100;

export function createThrottle(options: ThrottleOptions = {}): Throttle {
  const gapMs = options.gapMs ?? DEFAULT_THROTTLE_GAP_MS;
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let chain: Promise<unknown> = Promise.resolve();
  let lastStart = Number.NEGATIVE_INFINITY;

  return function run<T>(fn: () => Promise<T>): Promise<T> {
    const task = chain.then(async () => {
      const wait = lastStart + gapMs - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
      return fn();
    });
    // Keep the queue alive after a failure so later tasks still run.
    chain = task.catch(() => undefined);
    return task;
  };
}

/** Shared throttle for Nominatim calls. */
export const nominatimThrottle: Throttle = createThrottle();
