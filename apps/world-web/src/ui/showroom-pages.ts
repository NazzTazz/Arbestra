/** Where a row of cards stands, in pixels of its content. */
export interface RowView {
  left: number;
  width: number;
}
export interface RowCard {
  start: number;
  end: number;
}

/** Browsers round the widths and the scroll position apart: under two pixels, nothing is left to see. */
const SLACK = 2;

/** Which ways the row still has cards to show. */
export const rowReach = ({ left, width }: RowView, content: number) => ({
  back: left >= SLACK,
  on: left + width <= content - SLACK,
});

/**
 * Where a chevron takes the row: to the next or the previous page of whole cards, so that none is skipped and the
 * first one is never cut. A card wider than the row is read one width at a time.
 */
export function rowPage(cards: readonly RowCard[], { left, width }: RowView, way: 'back' | 'on'): number {
  if (way === 'on') {
    const cut = cards.find(({ end }) => end >= left + width + SLACK);
    return cut && cut.start >= left + SLACK ? cut.start : left + width;
  }
  const hidden = cards.findLast(({ start }) => start <= left - SLACK),
    first = hidden && cards.find(({ start }) => start >= hidden.end - width - SLACK);
  return Math.max(0, first && first.start <= hidden.start ? first.start : left - width);
}
