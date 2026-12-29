/** Map direction of a smoke: x to the east, y to the south. */
export function smokeHeading(direction: number): { x: number; y: number } {
  const angle = (direction * Math.PI) / 8;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}
