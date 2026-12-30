/** Groves redrawn per frame at most: many trees may change stage together. */
export const STAGES_PER_FRAME = 4;
const NONE: readonly string[] = [];
/** A new measure of the server's clock further back than this is a correction, not its usual jitter. */
const CORRECTION_MS = 1000;

/**
 * Server clock the trees' stages are read at (epoch ms). It never goes back for
 * a little: a tree would return to the stage it just left. It does when the
 * clock of the computer was set right (api/server-clock.ts): held in the future,
 * the trees would stay ahead of their server until the page is loaded again.
 */
export class WoodClock {
  #last = 0;
  now(serverNow: number): number {
    return (this.#last = Math.max(this.#last, serverNow));
  }
  /** The server's clock was measured again. True: this one went back with it, what was drawn is to be read again. */
  measured(serverNow: number): boolean {
    if (this.#last - serverNow <= CORRECTION_MS) return false;
    this.#last = serverNow;
    return true;
  }
}

/**
 * When each rendered grove next changes stage without new data from the server
 * (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §6). Asked every frame: one comparison
 * until the earliest deadline, then one pass over the groves, then a few groves
 * per frame, the first due served first. Dates are compared, no timer is set:
 * 28 days do not fit the 32 bits of a `setTimeout`.
 *
 * Holds one number per rendered grove with a tree growing or rotting; the scene
 * takes a grove out when its meshes go.
 */
export class GroveStages {
  readonly #deadlines = new Map<string, number>();
  /** Groves due, not served yet. */
  readonly #due = new Set<string>();
  /** No deadline is earlier; it may itself be gone, which costs one pass for nothing. */
  #next = Infinity;
  /** Passes over the groves, for tests and diagnostics. */
  passes = 0;
  /** Groves followed. */
  get size(): number {
    return this.#deadlines.size;
  }
  /** Groves due that `take` has not given yet. */
  get waiting(): number {
    return this.#due.size;
  }
  /** Next deadline of a grove as it is now drawn (epoch ms, server clock); null: it changes no more by itself. */
  set(id: string, deadline: number | null): void {
    this.#due.delete(id);
    if (deadline === null) {
      this.#deadlines.delete(id);
      return;
    }
    this.#deadlines.set(id, deadline);
    if (deadline < this.#next) this.#next = deadline;
  }
  delete(id: string): void {
    this.set(id, null);
  }
  /** Groves to redraw whatever their deadline: the clock they were drawn at went back. */
  redraw(ids: Iterable<string>): void {
    for (const id of ids) this.#due.add(id);
  }
  /** The groves to redraw this frame. Each leaves until its new deadline is set. */
  take(now: number): readonly string[] {
    if (now >= this.#next) this.#collect(now);
    if (!this.#due.size) return NONE;
    const ids: string[] = [];
    for (const id of this.#due) {
      if (ids.length === STAGES_PER_FRAME) break;
      ids.push(id);
      this.delete(id);
    }
    return ids;
  }
  #collect(now: number): void {
    this.passes++;
    this.#next = Infinity;
    const due: Array<[id: string, deadline: number]> = [];
    for (const [id, deadline] of this.#deadlines)
      if (this.#due.has(id)) continue;
      else if (now >= deadline) due.push([id, deadline]);
      else if (deadline < this.#next) this.#next = deadline;
    for (const [id] of due.sort((a, b) => a[1] - b[1])) this.#due.add(id);
  }
}
