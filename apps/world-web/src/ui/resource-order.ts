const ORDER = ['wood', 'timber', 'stone', 'cut-stone', 'carrot'];
const rank = (code: string) => (ORDER.indexOf(code) < 0 ? 99 : ORDER.indexOf(code));

/** The order in which the market shows the resources. */
export const inMarketOrder = <T extends { code: string }>(resources: readonly T[]): T[] =>
  [...resources].sort((a, b) => rank(a.code) - rank(b.code));
