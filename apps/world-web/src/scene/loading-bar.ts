/**
 * Where the loading bar stands, outside React's state: a step must be painted in the frame that made it, and going
 * through the application's state redrew the whole interface each time, late enough to open the village at 80 %.
 */
let fraction = 0;
const listeners = new Set<() => void>();
export const loadingBar = {
  get: () => fraction,
  set(next: number) {
    if (next === fraction) return;
    fraction = next;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
