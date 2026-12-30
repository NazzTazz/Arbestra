import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertFavicon, restFavicon } from './favicon-eye.js';

const RESTING = '/favicon.svg?v=1';
let href: string;
let shown: string[];
let reducedMotion: boolean;
let page: EventTarget & { hidden: boolean; querySelector: () => unknown };

beforeEach(() => {
  vi.useFakeTimers();
  href = RESTING;
  shown = [];
  reducedMotion = false;
  const link = {
    getAttribute: () => href,
    setAttribute: (_name: string, value: string) => {
      href = value;
      shown.push(value);
    },
  };
  page = Object.assign(new EventTarget(), { hidden: true, querySelector: () => link });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reducedMotion }) });
});

afterEach(() => {
  restFavicon();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('favicon eye', () => {
  it('blinks six times in a hidden tab, then stays wide open', () => {
    alertFavicon();
    alertFavicon();
    vi.runAllTimers();
    expect(shown.filter((icon) => icon === '/favicon-closed.svg')).toHaveLength(6);
    expect(shown).toHaveLength(13);
    expect(href).toBe('/favicon-alert.svg');
  });

  it('restores the resting icon when the player comes back, and can call again', () => {
    alertFavicon();
    vi.advanceTimersByTime(2_000);
    expect(href).toBe('/favicon-closed.svg');
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(href).toBe(RESTING);
    expect(vi.getTimerCount()).toBe(0);
    page.hidden = true;
    alertFavicon();
    expect(href).toBe('/favicon-alert.svg');
  });

  it('stays wide open when the browser slows the hidden tab', () => {
    alertFavicon();
    vi.setSystemTime(Date.now() + 60_000);
    vi.runAllTimers();
    expect(shown).toEqual(['/favicon-alert.svg']);
  });

  it('does not blink when reduced motion is requested', () => {
    reducedMotion = true;
    alertFavicon();
    expect(shown).toEqual(['/favicon-alert.svg']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves a visible tab alone', () => {
    page.hidden = false;
    alertFavicon();
    expect(shown).toEqual([]);
  });
});
