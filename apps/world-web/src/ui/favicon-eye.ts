/** The cat's eye of the browser tab: it opens wide and blinks when something happens in a hidden tab. */

const BLINKS = 6;
const OPEN_MS = 2_000;
const CLOSED_MS = 1_000;
/** Browsers slow the timers of a hidden tab, sometimes to one per minute: a blink that late must not go on. */
const LATE_MS = 1_500;

let timer: ReturnType<typeof setTimeout> | undefined;
/** Address of the resting icon while the eye calls the player, null otherwise. */
let resting: string | null = null;

const iconLink = () => document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
const show = (href: string) => iconLink()?.setAttribute('href', href);

function wait(delay: number, next: (late: boolean) => void) {
  const due = Date.now() + delay;
  timer = setTimeout(() => next(Date.now() - due > LATE_MS), delay);
}

/** Always ends wide open, never closed. */
function blink(remaining: number) {
  show('/favicon-alert.svg');
  if (remaining === 0) return;
  wait(OPEN_MS, (late) => {
    if (late) return;
    show('/favicon-closed.svg');
    wait(CLOSED_MS, (lateAgain) => blink(lateAgain ? 0 : remaining - 1));
  });
}

function restWhenSeen() {
  if (!document.hidden) restFavicon();
}

/** Calls a player whose tab is hidden, until they come back to it. Does nothing in a visible tab. */
export function alertFavicon() {
  const href = iconLink()?.getAttribute('href');
  if (!document.hidden || resting !== null || !href) return;
  resting = href;
  document.addEventListener('visibilitychange', restWhenSeen);
  blink(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : BLINKS);
}

export function restFavicon() {
  if (resting === null) return;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', restWhenSeen);
  show(resting);
  resting = null;
}
