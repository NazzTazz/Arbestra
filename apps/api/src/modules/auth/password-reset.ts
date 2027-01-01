import { createTransport } from 'nodemailer';
import type { Kysely } from 'kysely';
import type { SessionResponse } from '@arbestra/contracts';

import type { AppConfig } from '../../config.js';
import type { Database } from '../../database/schema.js';
import { HttpError } from '../../errors.js';
import { hashPassword } from '../../security/passwords.js';
import {
  createPasswordResetToken,
  readPasswordResetToken,
  verifyPasswordResetToken,
} from '../../security/password-reset-token.js';
import { createSessionToken, hashSessionToken } from '../../security/sessions.js';
import { getSessionForAccount } from './service.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type SendMail = (mail: Mail) => Promise<void>;

/** The mail server of the environment; without one, development prints the mail and production sends none. */
export function mailSender(config: AppConfig): SendMail | null {
  const { smtp } = config;
  if (!smtp)
    return config.isProduction
      ? null
      : async (mail) => void process.stdout.write(`[mail] ${mail.to} — ${mail.subject}\n${mail.text}\n`);
  const transport = createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    // Never a password in clear: STARTTLS is required on the other ports.
    requireTLS: smtp.port !== 465,
    auth: { user: smtp.user, pass: smtp.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return async (mail) => void (await transport.sendMail({ from: { name: 'Arbestra', address: smtp.from }, ...mail }));
}

const invalidLink = () =>
  new HttpError(400, 'RESET_LINK_INVALID', 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.');

/** The token stays in the fragment: it never reaches a server log nor a referrer. */
const resetLink = (origin: string, token: string) => `${origin}/#nouveau-mot-de-passe=${token}`;

/** The link of an account, or null for an unknown address. */
export async function passwordResetLink(
  db: Kysely<Database>,
  reset: NonNullable<AppConfig['passwordReset']>,
  email: string,
): Promise<{ email: string; link: string } | null> {
  const account = await db
    .selectFrom('accounts')
    .select(['id', 'email', 'passwordHash'])
    .where('email', '=', email.trim().toLowerCase())
    .executeTakeFirst();
  return account
    ? { email: account.email, link: resetLink(reset.lobbyOrigin, createPasswordResetToken(reset.secret, account)) }
    : null;
}

export async function mailPasswordReset(
  db: Kysely<Database>,
  reset: NonNullable<AppConfig['passwordReset']>,
  send: SendMail,
  email: string,
): Promise<void> {
  const found = await passwordResetLink(db, reset, email);
  if (!found) return;
  await send({
    to: found.email,
    subject: 'Votre mot de passe Arbestra',
    text: `Bonjour,

Vous avez demandé à changer le mot de passe de votre compte Arbestra. Ouvrez ce lien pour en choisir un nouveau :

${found.link}

Ce lien est valable une heure et ne sert qu’une fois.

Si vous n’avez rien demandé, ignorez ce message : votre mot de passe ne change pas.

Arbestra
`,
  });
}

/** Changes the password, closes every session of the account and opens a new one. */
export async function resetPassword(
  db: Kysely<Database>,
  config: AppConfig,
  token: string,
  password: string,
): Promise<{ token: string; session: SessionResponse }> {
  const reset = config.passwordReset,
    claim = readPasswordResetToken(token);
  if (!reset || !claim) throw invalidLink();
  const account = await db
    .selectFrom('accounts')
    .select(['id', 'email', 'lastSeenRelease', 'passwordHash'])
    .where('id', '=', claim.accountId)
    .executeTakeFirst();
  if (!account || !verifyPasswordResetToken(reset.secret, token, account)) throw invalidLink();
  const passwordHash = await hashPassword(password),
    session = createSessionToken();
  await db.transaction().execute(async (tx) => {
    // The hash the link was signed with: of two uses at once, one finds it changed.
    const changed = await tx
      .updateTable('accounts')
      .set({ passwordHash })
      .where('id', '=', account.id)
      .where('passwordHash', '=', account.passwordHash)
      .returning('id')
      .executeTakeFirst();
    if (!changed) throw invalidLink();
    await tx.deleteFrom('sessions').where('accountId', '=', account.id).execute();
    await tx
      .insertInto('sessions')
      .values({
        tokenHash: hashSessionToken(session),
        accountId: account.id,
        expiresAt: new Date(Date.now() + config.sessionTtlDays * 86_400_000),
      })
      .execute();
  });
  const { id, email, lastSeenRelease } = account;
  return { token: session, session: await getSessionForAccount(db, { id, email, lastSeenRelease }) };
}
