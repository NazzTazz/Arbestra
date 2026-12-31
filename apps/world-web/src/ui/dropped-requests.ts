import type { WoodDroppedRequest } from '@arbestra/contracts';

const TALES: Record<WoodDroppedRequest['reason'], string> = {
  rotted: 'Du bois a pourri avant qu’on vienne le chercher. J’ai goûté. Ne goûtez pas.',
  grown: 'Des arbres à défricher ont grandi avant l’arrivée de vos habitants. Ils restent.',
};
const QUIET_MS = 24 * 3_600_000;

/** When the Oracle last spoke of each reason, for one village. */
export interface SaidStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}
/** Kept by the browser; without it, for the life of the page. */
export function browserSaidStore(): SaidStore {
  const kept = new Map<string, string>();
  return {
    get(key) {
      try {
        return localStorage.getItem(key) ?? kept.get(key) ?? null;
      } catch {
        return kept.get(key) ?? null;
      }
    },
    set(key, value) {
      kept.set(key, value);
      try {
        localStorage.setItem(key, value);
      } catch {
        /* said again at the next visit */
      }
    },
  };
}

/**
 * What the Oracle says of the wood orders dropped: one sentence per reason,
 * however many groves, then nothing on what drops within a day of it. The
 * Grimoire keeps none of it: it holds the village's great moments.
 */
export function droppedRequestNews(
  villageId: string,
  requests: readonly WoodDroppedRequest[],
  now: number,
  store: SaidStore,
): string[] {
  return (['rotted', 'grown'] as const).flatMap((reason) => {
    const key = `arbestra:dropped-wood:${villageId}:${reason}`,
      said = Number(store.get(key) ?? 0);
    if (
      !requests.some(
        (request) => request.reason === reason && (said === 0 || Date.parse(request.droppedAt) > said + QUIET_MS),
      )
    )
      return [];
    store.set(key, String(now));
    return [TALES[reason]];
  });
}
