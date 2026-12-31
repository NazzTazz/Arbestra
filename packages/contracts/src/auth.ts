import './formats.js';
import { Type, type Static } from '@sinclair/typebox';

export const LoginRequestSchema = Type.Object({
  email: Type.String({ format: 'email', maxLength: 320 }),
  password: Type.String({ minLength: 1, maxLength: 1024 }),
});

export type LoginRequest = Static<typeof LoginRequestSchema>;

export const RegisterRequestSchema = Type.Object(
  {
    email: Type.String({ format: 'email', maxLength: 320 }),
    password: Type.String({ minLength: 8, maxLength: 128 }),
  },
  { additionalProperties: false },
);
export type RegisterRequest = Static<typeof RegisterRequestSchema>;
export const PasswordResetRequestSchema = Type.Object(
  { email: Type.String({ format: 'email', maxLength: 320 }) },
  { additionalProperties: false },
);
export type PasswordResetRequest = Static<typeof PasswordResetRequestSchema>;
/** `token`: from the link the player received by mail. */
export const PasswordResetConfirmSchema = Type.Object(
  {
    token: Type.String({ minLength: 1, maxLength: 256 }),
    password: Type.String({ minLength: 8, maxLength: 128 }),
  },
  { additionalProperties: false },
);
export type PasswordResetConfirm = Static<typeof PasswordResetConfirmSchema>;
export const JoinWorldRequestSchema = Type.Object(
  {
    playerName: Type.String({ minLength: 1, maxLength: 40, pattern: '\\S' }),
    villageName: Type.String({ minLength: 1, maxLength: 60, pattern: '\\S' }),
  },
  { additionalProperties: false },
);
export type JoinWorldRequest = Static<typeof JoinWorldRequestSchema>;
export const AvailableWorldsSchema = Type.Array(
  Type.Object({
    slug: Type.String(),
    name: Type.String(),
    spawnMode: Type.Optional(Type.Union([Type.Literal('atlas'), Type.Literal('automatic')])),
    joined: Type.Boolean(),
    canJoin: Type.Boolean(),
  }),
);
export type AvailableWorlds = Static<typeof AvailableWorldsSchema>;
export const JoinWorldResponseSchema = Type.Object({ villageId: Type.String({ format: 'uuid' }) });
export type JoinWorldResponse = Static<typeof JoinWorldResponseSchema>;

export const AccountSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  email: Type.String({ format: 'email' }),
  /** Last version of the release notes the player acknowledged (releases.ts); null until known. */
  lastSeenRelease: Type.Union([Type.String(), Type.Null()]),
});

export type Account = Static<typeof AccountSchema>;

export const WorldSummarySchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  slug: Type.String(),
  name: Type.String(),
  playerName: Type.String(),
});

export type WorldSummary = Static<typeof WorldSummarySchema>;

export const SessionResponseSchema = Type.Object({
  account: AccountSchema,
  worlds: Type.Array(WorldSummarySchema),
});

export type SessionResponse = Static<typeof SessionResponseSchema>;
