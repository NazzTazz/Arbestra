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

/** Answers, for the pieces that are there, which ones hold to the ground by nothing at all. */
export function supportOf<T extends Block>(pieces: readonly T[]) {
  const squares = new Map<string, number[]>(),
    touching = pieces.map((): number[] => []);
  const near = (a: T, b: T) =>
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
  return (there: (piece: T) => boolean): T[] => {
    const loose = new Set<number>(),
      held: number[] = [];
    pieces.forEach((p, index) => {
      if (!there(p)) return;
      if (p.y - p.hy < LAWN) held.push(index);
      else loose.add(index);
    });
    for (let next = held.pop(); next !== undefined; next = held.pop())
      for (const other of touching[next]!) if (loose.delete(other)) held.push(other);
    return [...loose].map((index) => pieces[index]!);
  };
}
