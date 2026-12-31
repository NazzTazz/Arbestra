import './formats.js';
import { Type, type Static } from '@sinclair/typebox';
import { CARRIED_PER_WORKER } from './market.js';
/** One cartographer travels with what one inhabitant carries: an offering, all resources together,
 * and carrots for the way (Tristan, 29 December). */
export const OFFERING_MAX_AMOUNT = 200;
export const PROVISIONS_MAX_AMOUNT = CARRIED_PER_WORKER - OFFERING_MAX_AMOUNT;
/** What the game packs (Tristan, 30 December): one resource or nothing as an offering, always in the full
 * amount, and these carrots, or what the stock holds when it holds less. */
export const PACKED_CARROTS = 20;
export const OfferingSchema = Type.Array(
  Type.Object({
    resourceCode: Type.String({ minLength: 1, maxLength: 64 }),
    amount: Type.Integer({ minimum: 1, maximum: OFFERING_MAX_AMOUNT }),
  }),
  { maxItems: 8 },
);
export type Offering = Static<typeof OfferingSchema>;
/** Asked by the player at the departure; absent from older clients, whose expeditions never stop. */
export const ExpeditionStopSchema = {
  stopAtNeighbours: Type.Optional(Type.Boolean()),
  offering: Type.Optional(OfferingSchema),
  /** Sleep on the way when tired, instead of leaving only with the energy of the whole trip. */
  restOnTheWay: Type.Optional(Type.Boolean()),
  /** Carrots eaten when tired, before sleeping; those left come back. */
  provisions: Type.Optional(Type.Integer({ minimum: 0, maximum: PROVISIONS_MAX_AMOUNT })),
  /** An exploration towards the smoke seen from the village. The server alone knows where it leads:
   * `target` is then the village itself. */
  followSmoke: Type.Optional(Type.Boolean()),
};
const point = Type.Object({ cellX: Type.Integer({ minimum: 0 }), cellY: Type.Integer({ minimum: 0 }) });
export const ExpeditionIntentSchema = Type.Object({
  commandId: Type.String({ format: 'uuid' }),
  action: Type.Union([Type.Literal('survey'), Type.Literal('explore')]),
  target: point,
  budgetSeconds: Type.Integer({ minimum: 60, maximum: 86400 }),
  ...ExpeditionStopSchema,
});
export type ExpeditionIntent = Static<typeof ExpeditionIntentSchema>;
const base = {
  kind: Type.Literal('expedition-receipt'),
  commandId: Type.String({ format: 'uuid' }),
  worldId: Type.String({ format: 'uuid' }),
  villageId: Type.String({ format: 'uuid' }),
  version: Type.Integer({ minimum: 1 }),
  receivedAt: Type.String({ format: 'date-time' }),
  requestedTarget: point,
};
export const ExpeditionReceiptSchema = Type.Union([
  Type.Object({
    ...base,
    status: Type.Literal('pending'),
    /** No cartographer is awake at home: the order leaves with the first one that is (Tristan, 30 December). */
    waiting: Type.Optional(Type.Literal(true)),
  }),
  Type.Object({
    ...base,
    status: Type.Literal('admitted'),
    activityId: Type.String({ format: 'uuid' }),
    startedAt: Type.String({ format: 'date-time' }),
    completesAt: Type.String({ format: 'date-time' }),
    effectiveTarget: point,
    /** The place asked for holds a building: the mission goes all the way to the free cell next to it. */
    besideTarget: Type.Optional(Type.Literal(true)),
  }),
  Type.Object({
    ...base,
    status: Type.Union([Type.Literal('rejected'), Type.Literal('failed')]),
    code: Type.String(),
    message: Type.String(),
    /** An order may have waited for hours before its refusal. */
    answeredAt: Type.Optional(Type.String({ format: 'date-time' })),
  }),
]);
export type ExpeditionReceipt = Static<typeof ExpeditionReceiptSchema>;
export function mergeExpeditionReceipt(
  current: ExpeditionReceipt | undefined,
  next: ExpeditionReceipt,
): ExpeditionReceipt {
  if (!current) return next;
  if (current.worldId !== next.worldId || current.villageId !== next.villageId || current.commandId !== next.commandId)
    return current;
  if (current.status !== 'pending' || next.version <= current.version) return current;
  return next;
}

export function expeditionReceiptIsValid(value: unknown): value is ExpeditionReceipt {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  const point = (p: unknown) =>
    !!p &&
    typeof p === 'object' &&
    Number.isInteger((p as { cellX: unknown }).cellX) &&
    Number.isInteger((p as { cellY: unknown }).cellY);
  if (
    r.kind !== 'expedition-receipt' ||
    typeof r.commandId !== 'string' ||
    typeof r.worldId !== 'string' ||
    typeof r.villageId !== 'string' ||
    !Number.isSafeInteger(r.version) ||
    Number(r.version) < 1 ||
    typeof r.receivedAt !== 'string' ||
    !point(r.requestedTarget)
  )
    return false;
  if (r.status === 'pending') return true;
  if (r.status === 'admitted')
    return (
      typeof r.activityId === 'string' &&
      typeof r.startedAt === 'string' &&
      typeof r.completesAt === 'string' &&
      point(r.effectiveTarget)
    );
  return (
    (r.status === 'failed' || r.status === 'rejected') && typeof r.code === 'string' && typeof r.message === 'string'
  );
}
