import './formats.js';
import { VoyageSchema } from './visitors.js';
import { Type, type Static } from '@sinclair/typebox';
import { ExpeditionStopSchema, OfferingSchema } from './expeditions.js';

export const ScienceDisciplineSchema = Type.Union([
  Type.Literal('mathematics'),
  Type.Literal('geography'),
  Type.Literal('astronomy'),
]);
export type ScienceDiscipline = Static<typeof ScienceDisciplineSchema>;

export const ScienceProgramStatusSchema = Type.Union([
  Type.Literal('available'),
  Type.Literal('blocked'),
  Type.Literal('working'),
  Type.Literal('waiting-data'),
  Type.Literal('waiting-means'),
  Type.Literal('paused'),
  Type.Literal('acquired'),
]);
const PointSchema = Type.Object({ cellX: Type.Integer({ minimum: 0 }), cellY: Type.Integer({ minimum: 0 }) });
/** Smoke on the horizon: a neighbour this player has never met. Neither who, nor how far. */
export const SmokeSchema = Type.Object({
  /** Sixteenths of a turn on the map, from the east towards the south. */
  direction: Type.Integer({ minimum: 0, maximum: 15 }),
  /** A cartographer is following it. */
  underway: Type.Boolean(),
});
export type Smoke = Static<typeof SmokeSchema>;
export const ScienceStateSchema = Type.Object({
  serverTime: Type.String({ format: 'date-time' }),
  levels: Type.Object({
    mathematics: Type.Integer({ minimum: 0 }),
    geography: Type.Integer({ minimum: 0 }),
    astronomy: Type.Integer({ minimum: 0 }),
  }),
  knowledgeCoefficient: Type.Number({ minimum: 0, maximum: 1 }),
  geographyRevision: Type.Number({ minimum: 0 }),
  globalModelAvailable: Type.Boolean(),
  programs: Type.Array(
    Type.Object({
      code: Type.String(),
      discipline: ScienceDisciplineSchema,
      level: Type.Integer({ minimum: 1 }),
      title: Type.String(),
      description: Type.String(),
      status: ScienceProgramStatusSchema,
      workDoneMs: Type.Number({ minimum: 0 }),
      workRequiredMs: Type.Number({ minimum: 1 }),
      needs: Type.Array(Type.String()),
      spontaneous: Type.Boolean(),
      acquiredAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
    }),
  ),
  universities: Type.Array(
    Type.Object({
      buildingId: Type.String({ format: 'uuid' }),
      villageId: Type.String({ format: 'uuid' }),
      level: Type.Integer({ minimum: 1 }),
      centres: Type.Integer({ minimum: 1 }),
      workerCapacity: Type.Integer({ minimum: 1 }),
      occupiedCentres: Type.Integer({ minimum: 0 }),
      mobilizedWorkers: Type.Integer({ minimum: 0 }),
    }),
  ),
  activities: Type.Array(
    Type.Object({
      id: Type.String({ format: 'uuid' }),
      villageId: Type.String({ format: 'uuid' }),
      buildingId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
      kind: Type.Union([
        Type.Literal('research'),
        Type.Literal('training'),
        Type.Literal('survey'),
        Type.Literal('exploration'),
      ]),
      programCode: Type.Union([Type.String(), Type.Null()]),
      workerCount: Type.Integer({ minimum: 1 }),
      startedAt: Type.String({ format: 'date-time' }),
      completesAt: Type.String({ format: 'date-time' }),
      path: Type.Array(Type.Object({ cellX: Type.Number(), cellY: Type.Number() })),
      target: Type.Union([PointSchema, Type.Null()]),
      /** One-way duration of a survey or exploration, fixed at its admission;
       * null before 10 November (derive it from the path), absent from older servers. */
      transportMs: Type.Optional(Type.Union([Type.Integer({ minimum: 0 }), Type.Null()])),
      /** The cartographer camps, or has camped, near a village on the way out. Neither the
       * place nor the host is told. Absent until the arrival. */
      camp: Type.Optional(
        Type.Object({
          arrivesAt: Type.String({ format: 'date-time' }),
          leavesAt: Type.String({ format: 'date-time' }),
        }),
      ),
      offering: Type.Optional(OfferingSchema),
      provisions: Type.Optional(Type.Integer({ minimum: 0 })),
      /** Rests taken on the way, the last one possibly under way. */
      rests: Type.Optional(
        Type.Array(
          Type.Object({ startsAt: Type.String({ format: 'date-time' }), endsAt: Type.String({ format: 'date-time' }) }),
        ),
      ),
    }),
  ),
  cartographers: Type.Integer({ minimum: 0 }),
  surveyedPlaces: Type.Integer({ minimum: 0 }),
  /** Places a cartographer surveyed: their deposits may be worked at any distance. Absent from older servers. */
  surveyed: Type.Optional(Type.Array(PointSchema)),
  solarObservations: Type.Object({
    since: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
    readyAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
    complete: Type.Boolean(),
  }),
  villageReports: Type.Array(
    Type.Object({
      villageId: Type.String({ format: 'uuid' }),
      name: Type.String(),
      anchor: PointSchema,
      observedAt: Type.String({ format: 'date-time' }),
    }),
  ),
  /** Stops of the expeditions come home in the last days; absent when there is none. */
  voyages: Type.Optional(Type.Array(VoyageSchema)),
  /** Absent when every neighbour is known. */
  smoke: Type.Optional(SmokeSchema),
});
export type ScienceState = Static<typeof ScienceStateSchema>;

export const ScienceCommandSchema = Type.Union([
  Type.Object({
    action: Type.Literal('research'),
    buildingId: Type.String({ format: 'uuid' }),
    programCode: Type.String(),
    workerCount: Type.Integer({ minimum: 1, maximum: 15 }),
  }),
  Type.Object({ action: Type.Union([Type.Literal('pause'), Type.Literal('resume')]), programCode: Type.String() }),
  Type.Object({ action: Type.Literal('train'), buildingId: Type.String({ format: 'uuid' }) }),
  Type.Object({
    action: Type.Union([Type.Literal('survey'), Type.Literal('explore')]),
    commandId: Type.Optional(Type.String({ format: 'uuid' })),
    target: PointSchema,
    budgetSeconds: Type.Integer({ minimum: 60, maximum: 86400 }),
    ...ExpeditionStopSchema,
  }),
  /** Withdraws an expedition that has not left. */
  Type.Object({ action: Type.Literal('cancel'), commandId: Type.String({ format: 'uuid' }) }),
  Type.Object({ action: Type.Literal('recall'), activityId: Type.String({ format: 'uuid' }) }),
]);
export type ScienceCommand = Static<typeof ScienceCommandSchema>;
