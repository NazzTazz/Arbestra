/**
 * What carries what in a building under construction. Never imported by the player application.
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §12.
 */
interface Block {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/** Joints between two pieces of a same wall, and between a wall and the lawn. */
const JOINT = 0.03,
  LAWN = 0.05;

/** For each piece, the others it touches, by their index. */
function touchingOf(pieces: readonly Block[]) {
  const squares = new Map<string, number[]>(),
    touching = pieces.map((): number[] => []);
  const near = (a: Block, b: Block) =>
    Math.abs(a.x - b.x) < a.hx + b.hx + JOINT &&
    Math.abs(a.y - b.y) < a.hy + b.hy + JOINT &&
    Math.abs(a.z - b.z) < a.hz + b.hz + JOINT;
  pieces.forEach((p, index) => {
    const met = new Set<number>();
    for (let i = Math.floor((p.x - p.hx - JOINT) * 2); i <= (p.x + p.hx + JOINT) * 2; i++)
      for (let j = Math.floor((p.z - p.hz - JOINT) * 2); j <= (p.z + p.hz + JOINT) * 2; j++) {
        const key = `${i}:${j}`,
          square = squares.get(key);
        if (!square) squares.set(key, [index]);
        else {
          for (const other of square) if (near(p, pieces[other]!)) met.add(other);
          square.push(index);
        }
      }
    for (const other of met) {
      touching[index]!.push(other);
      touching[other]!.push(index);
    }
  });
  return touching;
}
const onLawn = (p: Block) => p.y - p.hy < LAWN;

/** Answers, for the pieces that are there, which ones hold to the ground by nothing at all. */
export function supportOf<T extends Block>(pieces: readonly T[]) {
  const touching = touchingOf(pieces);
  return (there: (piece: T) => boolean): T[] => {
    const loose = new Set<number>(),
      held: number[] = [];
    pieces.forEach((p, index) => {
      if (!there(p)) return;
      if (onLawn(p)) held.push(index);
      else loose.add(index);
    });
    for (let next = held.pop(); next !== undefined; next = held.pop())
      for (const other of touching[next]!) if (loose.delete(other)) held.push(other);
    return [...loose].map((index) => pieces[index]!);
  };
}

/** What two builders set, or take away, side by side; each list is in the order of its dates. */
interface Task<T> {
  kind: string;
  pieces?: readonly [T[], T[]];
  removes?: boolean;
}

/**
 * Reorders each task in place, so that no piece is set before one that carries it, nor taken
 * away after it: the next piece that would hold goes first, the others wait for their turn.
 * The dates and the builders' places stay. `pieces` is all there is, `block` its shape.
 */
export function settle<T extends Block>(
  tasks: readonly Task<T>[],
  pieces: readonly T[],
  block: (piece: T) => Block = (piece) => piece,
) {
  // A copy: the tasks' own lists change as they go.
  const all = [...pieces],
    blocks = all.map(block),
    touching = touchingOf(blocks),
    indexOf = new Map(all.map((piece, index) => [piece, index]));
  const works = tasks.flatMap(({ pieces: groups, removes = false }) => (groups ? [{ groups, removes }] : []));
  const there = new Set(all.keys());
  for (const { groups, removes } of works)
    if (!removes) for (const piece of groups.flat()) there.delete(indexOf.get(piece)!);
  for (const { groups, removes } of works) {
    const own = groups.map((group) => group.map((piece) => indexOf.get(piece)!));
    if (removes) for (const index of own.flat()) there.delete(index);
    const held = new Set<number>();
    const holds = (index: number) => onLawn(blocks[index]!) || touching[index]!.some((other) => held.has(other));
    /** That piece holds, and so does all that was only waiting for it. */
    const hold = (first: number) => {
      const next = [first];
      held.add(first);
      for (let index = next.pop(); index !== undefined; index = next.pop())
        for (const other of touching[index]!)
          if (there.has(other) && !held.has(other)) {
            held.add(other);
            next.push(other);
          }
    };
    for (const index of there) if (!held.has(index) && onLawn(blocks[index]!)) hold(index);
    // A removal is a construction seen backwards.
    const waiting = own.map((list) => (removes ? list.reverse() : list)),
      order: number[][] = [[], []];
    const turns = waiting
      .flatMap((list, builder) => list.map((_, i) => ({ builder, at: (i + 0.5) / list.length })))
      .sort((a, b) => a.at - b.at);
    for (const { builder } of turns) {
      const list = waiting[builder]!,
        [index] = list.splice(Math.max(0, list.findIndex(holds)), 1) as [number];
      order[builder]!.push(index);
      there.add(index);
      if (holds(index)) hold(index);
    }
    groups.forEach((group, builder) => {
      const list = order[builder]!;
      if (removes) list.reverse();
      list.forEach((index, i) => (group[i] = all[index]!));
    });
    if (removes) for (const index of order.flat()) there.delete(index);
  }
}
