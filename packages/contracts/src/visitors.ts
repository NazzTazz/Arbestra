import './formats.js';
import { Type, type Static } from '@sinclair/typebox';
import { OfferingSchema } from './expeditions.js';

export const VISITOR_MEAL_CARROTS = 2;
const id = Type.String({ format: 'uuid' });
const time = Type.String({ format: 'date-time' });
/** What a host does with a visitor. Repeating a gesture changes nothing more. */
export const VisitorCommandSchema = Type.Object(
  {
    visitId: id,
    action: Type.Union([
      /** The host's player has seen the visitor: it was there. */
      Type.Literal('seen'),
      Type.Literal('lodge'),
      Type.Literal('meal'),
      Type.Literal('dismiss'),
    ]),
  },
  { additionalProperties: false },
);
export type VisitorCommand = Static<typeof VisitorCommandSchema>;
/** A deposit seen on the way, told over a meal: a wind and tens of cells from the camp. */
export const RumourSchema = Type.Object({
  resourceCode: Type.Literal('stone'),
  direction: Type.Union([
    Type.Literal('north'),
    Type.Literal('north-east'),
    Type.Literal('east'),
    Type.Literal('south-east'),
    Type.Literal('south'),
    Type.Literal('south-west'),
    Type.Literal('west'),
    Type.Literal('north-west'),
  ]),
  distance: Type.Integer({ minimum: 10 }),
});
export type Rumour = Static<typeof RumourSchema>;
/** The stop of an expedition come home, as its own player learns it. */
export const VoyageSchema = Type.Object({
  activityId: id,
  villageId: id,
  returnedAt: time,
  /** Null when that village no longer exists. */
  hostName: Type.Union([Type.String(), Type.Null()]),
  lodged: Type.Boolean(),
  answer: Type.Union([Type.Literal('meal'), Type.Literal('dismissed'), Type.Null()]),
  offering: Type.Union([Type.Literal('given'), Type.Literal('returned'), Type.Null()]),
});
export type Voyage = Static<typeof VoyageSchema>;
/** A visitor as its host knows it, during the camp and a few days after. Nothing
 * tells where it comes from: neither player, nor village, nor expedition. */
export const VisitorSchema = Type.Object(
  {
    id,
    camp: Type.Object({ cellX: Type.Integer({ minimum: 0 }), cellY: Type.Integer({ minimum: 0 }) }),
    arrivesAt: time,
    leavesAt: time,
    lodgedAt: Type.Union([time, Type.Null()]),
    /** The house it sleeps in; null in its tent, or when that house was demolished. */
    lodgedBuildingId: Type.Union([id, Type.Null()]),
    answer: Type.Union([Type.Literal('meal'), Type.Literal('dismissed'), Type.Null()]),
    offering: OfferingSchema,
    offeringReceived: Type.Boolean(),
    rumour: Type.Union([RumourSchema, Type.Null()]),
    seenAt: Type.Union([time, Type.Null()]),
  },
  { additionalProperties: false },
);
export type Visitor = Static<typeof VisitorSchema>;
