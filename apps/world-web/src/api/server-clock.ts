/** How far the server's clock is ahead of this computer's.
 * A message always arrives after the instant it carries, so each one falls short by the time it took:
 * the highest figure is the closest. It is taken as the message arrives, never when the village is shown
 * again: the last message may then be half a minute old, and the works would go back by as much. */
export class ServerClock {
  #offset: number | null = null;
  /** Where this computer's clock stood against its stopwatch when that figure was taken. */
  #origin = 0;

  observe(instant: string): void {
    const now = Date.now(),
      origin = now - performance.now(),
      offset = Date.parse(instant) - now;
    if (!Number.isFinite(offset)) return;
    // The computer's clock has been set since: the figure kept no longer holds.
    const set = Math.abs(origin - this.#origin) > 1_000;
    if (this.#offset !== null && !set && offset <= this.#offset) return;
    this.#offset = offset;
    this.#origin = origin;
  }
  /** Milliseconds to add to `Date.now()`. */
  get offsetMs(): number {
    return this.#offset ?? 0;
  }
}
/** One server, one page. */
export const serverClock = new ServerClock();
