/** One energy point, at a scale divisible by every rate: 22 idle hours are exactly ten points. */
export const ENERGY_POINT_UNITS = 79_200_000;
/** Units regained by one millisecond of sleep: five hours from empty to full. */
export const RESTING_RATE = 44;

/** When a sleeper is at full energy again, which is when it wakes. */
export function wakesAt(clock: { energy: number; progress: number; updatedAt: string }): string {
  const missing = (10 - clock.energy) * ENERGY_POINT_UNITS - clock.progress;
  return new Date(Date.parse(clock.updatedAt) + Math.max(0, Math.ceil(missing / RESTING_RATE))).toISOString();
}
