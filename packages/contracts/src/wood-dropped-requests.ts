import './formats.js';
import { Type, type Static } from '@sinclair/typebox';

/** Trees of a wood order dropped at its admission, one entry per case, gesture
 * and reason (docs/SPEC-BOIS-REPOUSSE-2026-12-29.md §5): the young trees to
 * remove became adult (`grown`), or the trunks to cut rotted (`rotted`). */
export const WoodDroppedRequestSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    featureId: Type.String({ format: 'uuid' }),
    /** Cell of the case: its chunk may not be loaded when the player reads this. */
    cellX: Type.Integer({ minimum: 0 }),
    cellY: Type.Integer({ minimum: 0 }),
    /** In ascending order. */
    treeIndices: Type.Array(Type.Integer({ minimum: 0 }), { minItems: 1, maxItems: 256 }),
    gesture: Type.Union([Type.Literal('cut'), Type.Literal('clear')]),
    reason: Type.Union([Type.Literal('grown'), Type.Literal('rotted')]),
    droppedAt: Type.String({ format: 'date-time' }),
  },
  { additionalProperties: false },
);
export type WoodDroppedRequest = Static<typeof WoodDroppedRequestSchema>;
/** Requests shown to the player: the newest ones, for 30 days. */
export const WOOD_DROPPED_REQUESTS_MAX = 64;
export const WOOD_DROPPED_REQUESTS_MS = 30 * 86_400_000;

/** The requests shown at `observedAt`, newest first. */
export function recentWoodDroppedRequests(
  requests: readonly WoodDroppedRequest[],
  observedAt: string,
): WoodDroppedRequest[] {
  const since = Date.parse(observedAt) - WOOD_DROPPED_REQUESTS_MS;
  return requests
    .filter((request) => Date.parse(request.droppedAt) >= since)
    .sort((a, b) => Date.parse(b.droppedAt) - Date.parse(a.droppedAt) || a.id.localeCompare(b.id))
    .slice(0, WOOD_DROPPED_REQUESTS_MAX);
}
