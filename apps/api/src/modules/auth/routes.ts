import type { FastifyInstance } from 'fastify';

import {
  LoginRequestSchema,
  PasswordResetConfirmSchema,
  PasswordResetRequestSchema,
  RegisterRequestSchema,
  SeenReleaseRequestSchema,
  SeenReleaseResponseSchema,
  SessionResponseSchema,
  type PasswordResetConfirm,
  type PasswordResetRequest,
  type RegisterRequest,
  type SeenReleaseRequest,
} from '@arbestra/contracts';

import type { AppConfig } from '../../config.js';
import type { Database } from '../../database/schema.js';
import type { Kysely } from 'kysely';
import { authenticate, getSessionForAccount, login, logout, markReleaseSeen, register } from './service.js';

import { HttpError } from '../../errors.js';
import { mailPasswordReset, resetPassword, type SendMail } from './password-reset.js';
import { AttemptLimiter } from '../../security/attempt-limiter.js';

function cookieOptions(config: AppConfig) {
  return {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: config.sessionTtlDays * 86_400,
    ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  db: Kysely<Database>,
  config: AppConfig,
  sendMail: SendMail | null = null,
): Promise<void> {
  const attempts = new AttemptLimiter();
  const mails = new Set<Promise<void>>();
  app.addHook('onClose', async () => void (await Promise.all(mails)));
  app.post(
    '/api/auth/register',
    {
      schema: { body: RegisterRequestSchema, response: { 201: SessionResponseSchema } },
    },
    async (request, reply) => {
      attempts.consume([{ key: `register:ip:${request.ip}`, maximum: 5 }]);
      const body = request.body as RegisterRequest,
        result = await register(db, config, body.email, body.password);
      reply.setCookie(config.cookieName, result.token, cookieOptions(config));
      return reply.status(201).send(result.session);
    },
  );
  app.post(
    '/api/auth/login',
    {
      schema: { body: LoginRequestSchema, response: { 200: SessionResponseSchema } },
    },
    async (request, reply) => {
      const body = request.body as { email: string; password: string };
      attempts.login(request.ip, body.email);
      const result = await login(db, config, body.email, body.password);
      reply.setCookie(config.cookieName, result.token, cookieOptions(config));
      return result.session;
    },
  );

  // The answer is the same, and as fast, whether the address has an account or
  // not: the account is looked up and the mail sent after it.
  app.post('/api/auth/password-reset', { schema: { body: PasswordResetRequestSchema } }, async (request, reply) => {
    const { passwordReset } = config,
      email = (request.body as PasswordResetRequest).email.trim().toLowerCase();
    if (!passwordReset || !sendMail)
      throw new HttpError(503, 'MAIL_UNAVAILABLE', 'L’envoi d’e-mails est momentanément indisponible.');
    attempts.consume([
      { key: `reset:ip:${request.ip}`, maximum: 10 },
      { key: `reset:identity:${email}`, maximum: 3 },
      { key: 'reset:all', maximum: 40 },
    ]);
    const mail = mailPasswordReset(db, passwordReset, sendMail, email)
      .catch(() => app.log.error({ code: 'PASSWORD_RESET_MAIL_FAILED' }, 'Password reset mail not sent'))
      .finally(() => mails.delete(mail));
    mails.add(mail);
    return reply.status(202).send();
  });
  app.post(
    '/api/auth/password-reset/confirm',
    { schema: { body: PasswordResetConfirmSchema, response: { 200: SessionResponseSchema } } },
    async (request, reply) => {
      attempts.consume([{ key: `reset-confirm:ip:${request.ip}`, maximum: 20 }]);
      const { token, password } = request.body as PasswordResetConfirm,
        result = await resetPassword(db, config, token, password);
      reply.setCookie(config.cookieName, result.token, cookieOptions(config));
      return result.session;
    },
  );

  app.get(
    '/api/auth/session',
    {
      schema: { response: { 200: SessionResponseSchema } },
    },
    async (request) => {
      const account = await authenticate(db, request.cookies[config.cookieName]);
      return getSessionForAccount(db, account);
    },
  );

  // The "Compris" of the release notes (docs/SPEC-NOUVEAUTES-ORACLE.md): a
  // per-account acknowledgement, not a village command, so no protocol header.
  app.post(
    '/api/account/seen-release',
    {
      schema: { body: SeenReleaseRequestSchema, response: { 200: SeenReleaseResponseSchema } },
    },
    async (request) => {
      const account = await authenticate(db, request.cookies[config.cookieName]);
      return markReleaseSeen(db, account.id, (request.body as SeenReleaseRequest).releaseId);
    },
  );

  app.delete('/api/auth/session', async (request, reply) => {
    await logout(db, request.cookies[config.cookieName]);
    reply.clearCookie(config.cookieName, {
      path: '/',
      ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
    });
    return reply.status(204).send();
  });
}
