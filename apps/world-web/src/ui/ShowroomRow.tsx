import { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Chevron } from './RegionEdges';
import { rowPage, rowReach } from './showroom-pages';
import './showroom-row.css';

const LABELS = { back: 'Fiches précédentes', on: 'Fiches suivantes' };

/** A row of catalogue cards without a scrollbar: a chevron at each end turns the page, fingers and wheels still scroll. */
export function ShowroomRow({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null),
    // Where the row is going: a second press during the movement turns one more page.
    goal = useRef<number | null>(null),
    [reach, setReach] = useState({ back: false, on: false }),
    count = Children.count(children);
  const measure = () => {
    const { scrollLeft, clientWidth, scrollWidth } = track.current!,
      next = rowReach({ left: scrollLeft, width: clientWidth }, scrollWidth);
    setReach((now) => (now.back === next.back && now.on === next.on ? now : next));
  };
  useLayoutEffect(() => {
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(track.current!);
    return () => resize.disconnect();
  }, [count]);
  const turn = (way: 'back' | 'on') => {
    const row = track.current!,
      cards = Array.from(row.children as HTMLCollectionOf<HTMLElement>, ({ offsetLeft, offsetWidth }) => ({
        start: offsetLeft,
        end: offsetLeft + offsetWidth,
      }));
    goal.current = Math.min(
      rowPage(cards, { left: goal.current ?? row.scrollLeft, width: row.clientWidth }, way),
      row.scrollWidth - row.clientWidth,
    );
    row.scrollTo({
      left: goal.current,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  const arrived = () => {
    goal.current = null;
  };
  const chevron = (way: 'back' | 'on') => (
    <button
      type="button"
      className="showroom-chevron"
      aria-label={LABELS[way]}
      // Not `disabled`: the keyboard would lose its place at the end of the row.
      aria-disabled={!reach[way]}
      // The whole row fits: its place is kept, so that the cards never move.
      hidden={!reach.back && !reach.on}
      // The scene keeps the keyboard under a click.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => reach[way] && turn(way)}
    >
      <Chevron edge={way === 'back' ? 'left' : 'right'} />
    </button>
  );
  return (
    <section className={`construction-showroom has-chevrons ${className}`} aria-label={label}>
      {chevron('back')}
      <div
        ref={track}
        className="showroom-track"
        onScroll={measure}
        onScrollEnd={arrived}
        // A finger or a wheel takes over, and some browsers never say that a scroll ends.
        onPointerDown={arrived}
        onWheel={arrived}
      >
        {children}
      </div>
      {chevron('on')}
    </section>
  );
}
