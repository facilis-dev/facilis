/**
 * The retry backoff (D-20261211, docs/JOBS.md §7): the delay before attempt *n* doubles from
 * the configured base up to a cap, and "equal jitter" spreads the retries of a failing burst
 * instead of letting them all return to the queue at the same instant.
 *
 * Kept pure and separate from the engine closure so the sequence is testable without a clock.
 */

/** The slice of the config the backoff depends on. */
export interface RetryDelayConfig {
  /** Delay of the first retry; doubles per further attempt. */
  readonly retryDelayMs: number;
  /** Ceiling of the exponential growth. */
  readonly retryMaxDelayMs: number;
}

/** Equal jitter: half the ceiling is fixed, half is drawn at random, so it never reaches 0. */
export function retryDelay(
  config: RetryDelayConfig,
  attempts: number,
  random: () => number,
): number {
  const ceiling = Math.min(
    config.retryMaxDelayMs,
    config.retryDelayMs * 2 ** Math.max(0, attempts - 1),
  );
  // A 1 ms floor keeps a 0 base (or a 1 ms ceiling) from turning the retry into a busy loop.
  return Math.max(1, Math.floor(ceiling / 2 + random() * (ceiling / 2)));
}
