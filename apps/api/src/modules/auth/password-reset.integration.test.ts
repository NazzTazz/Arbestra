import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import { createDatabase } from '../../database/connection.js';
import { testDatabaseUrl } from '../../database/test-environment.js';
import { migrateToLatest } from '../../database/migrate.js';
import { hashPassword } from '../../security/passwords.js';
import {
  PASSWORD_RESET_TTL_MS,
  createPasswordResetToken,
  verifyPasswordResetToken,
} from '../../security/password-reset-token.js';
import type { Mail } from './password-reset.js';

const url = testDatabaseUrl();
if (!/^\/arbestra(_\d+)?_test$/.test(new URL(url).pathname)) throw Error('Unexpected password reset test database');
const db = createDatabase(url),
  config = loadConfig({ ...process.env, DATABASE_URL: url, NODE_ENV: 'test' }),
  secret = config.passwordReset!.secret,
  sent: Mail[] = [],
  sendMail = vi.fn(async (mail: Mail) => void sent.push(mail));
let app: Awaited<ReturnType<typeof buildApp>>;
const accounts: string[] = [];

async function player() {
  const id = randomUUID(),
    email = `${id}@reset.test`;
  await db
    .insertInto('accounts')
    .values({ id, email, passwordHash: await hashPassword('ancien-secret') })
    .execute();
  accounts.push(id);
  return { id, email };
}
// Each caller has its own address: the attempts of one test never count for another.
let caller = 0;
const post = (path: string, payload: object, remoteAddress = `10.9.0.${++caller}`) =>
  app.inject({ method: 'POST', url: `/api/auth/${path}`, payload, remoteAddress });
const login = async (email: string, password: string) => (await post('login', { email, password })).statusCode;
async function linkFor(email: string) {
  const before = sent.length;
  expect((await post('password-reset', { email })).statusCode).toBe(202);
  await vi.waitFor(() => expect(sent.length).toBe(before + 1));
  return /#nouveau-mot-de-passe=(\S+)/.exec(sent.at(-1)!.text)![1]!;
}

describe('forgotten password', () => {
  beforeAll(async () => {
    await migrateToLatest(url);
    app = await buildApp(config, db, { sendMail });
    await app.ready();
  }, 120000);
  afterAll(async () => {
    if (accounts.length) await db.deleteFrom('accounts').where('id', 'in', accounts.splice(0)).execute();
    await app?.close();
    await db.destroy();
  }, 30000);

  it('mails a link that changes the password, closes the open sessions and connects the player', async () => {
    const { email } = await player(),
      open = await post('login', { email, password: 'ancien-secret' }),
      cookie = (response: typeof open) => `${config.cookieName}=${response.cookies[0]!.value}`;
    const token = await linkFor(` ${email.toUpperCase()}`.trim());
    expect(sent.at(-1)).toMatchObject({ to: email });
    expect(sent.at(-1)!.text).toContain(`${config.passwordReset!.lobbyOrigin}/#nouveau-mot-de-passe=`);

    const changed = await post('password-reset/confirm', { token, password: 'nouveau-secret' });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ account: { email } });
    const session = (value: string) =>
      app.inject({ method: 'GET', url: '/api/auth/session', headers: { cookie: value } });
    expect((await session(cookie(open))).statusCode).toBe(401);
    expect((await session(cookie(changed))).statusCode).toBe(200);
    expect(await login(email, 'ancien-secret')).toBe(401);
    expect(await login(email, 'nouveau-secret')).toBe(200);
  });

  it('ends every link sent before a change of password, and serves one of two uses at once', async () => {
    const { email } = await player(),
      token = await linkFor(email),
      other = await linkFor(email);
    const both = await Promise.all(
      ['premier-choix', 'second-choix'].map((password) => post('password-reset/confirm', { token, password })),
    );
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    for (const used of [token, other]) {
      const refused = await post('password-reset/confirm', { token: used, password: 'troisieme-choix' });
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).toMatchObject({ code: 'RESET_LINK_INVALID' });
    }
  });

  it('refuses an altered link, the link of another account and a password too short', async () => {
    const [mine, theirs] = [await player(), await player()],
      token = await linkFor(mine.email),
      [, expiry, mac] = token.split('.') as [string, string, string];
    for (const forged of [
      `${theirs.id}.${expiry}.${mac}`,
      `${mine.id}.${Number(expiry) + 1}.${mac}`,
      `${mine.id}.${expiry}.${'A'.repeat(43)}`,
      `${randomUUID()}.${expiry}.${mac}`,
      'nimporte-quoi',
    ])
      expect((await post('password-reset/confirm', { token: forged, password: 'nouveau-secret' })).statusCode).toBe(
        400,
      );
    expect((await post('password-reset/confirm', { token, password: 'court' })).statusCode).toBe(400);
    expect(await login(mine.email, 'ancien-secret')).toBe(200);
    expect(await login(theirs.email, 'ancien-secret')).toBe(200);
  });

  it('answers the same for an unknown address, and mails nothing', async () => {
    const { email } = await player();
    await linkFor(email);
    const calls = sendMail.mock.calls.length,
      known = await post('password-reset', { email }),
      unknown = await post('password-reset', { email: `${randomUUID()}@reset.test` });
    expect([unknown.statusCode, unknown.body]).toEqual([known.statusCode, known.body]);
    await vi.waitFor(() => expect(sendMail.mock.calls.length).toBe(calls + 1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendMail.mock.calls.length).toBe(calls + 1);
  });

  it('answers the same when the mail server fails, and mails one address three times at most', async () => {
    const { email } = await player();
    sendMail.mockRejectedValueOnce(new Error('550 refused'));
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await post('password-reset', { email })).statusCode);
    expect(codes).toEqual([202, 202, 202, 429]);
  });

  it('says so when the environment sends no mail', async () => {
    const mute = await buildApp(config, db, { sendMail: null });
    try {
      const answer = await mute.inject({
        method: 'POST',
        url: '/api/auth/password-reset',
        payload: { email: 'x@reset.test' },
      });
      expect(answer.statusCode).toBe(503);
      expect(answer.json()).toMatchObject({ code: 'MAIL_UNAVAILABLE' });
    } finally {
      await mute.close();
    }
  }, 60000);
});

describe('password reset link', () => {
  const account = { id: randomUUID(), passwordHash: 'scrypt$a$b' };
  it('lasts one hour, for the password and the secret it was signed with', () => {
    const token = createPasswordResetToken(secret, account, 1_800_000_000_000),
      at = (now: number, over = {}, key = secret) => verifyPasswordResetToken(key, token, { ...account, ...over }, now);
    expect(at(1_800_000_000_000 + PASSWORD_RESET_TTL_MS - 1)).toBe(true);
    expect(at(1_800_000_000_000 + PASSWORD_RESET_TTL_MS)).toBe(false);
    expect(at(1_800_000_000_000, { passwordHash: 'scrypt$a$c' })).toBe(false);
    expect(at(1_800_000_000_000, {}, 'another-secret-of-thirty-two-characters')).toBe(false);
  });
  it('never signs in production without its own secret and the exact lobby', () => {
    const production = (over: object) =>
      loadConfig({ DATABASE_URL: url, NODE_ENV: 'production', ...over }).passwordReset;
    expect(production({})).toBeUndefined();
    expect(() => production({ PASSWORD_RESET_SECRET: 'court', LOBBY_ORIGIN: 'https://play.example' })).toThrow('32');
    const long = 'x'.repeat(32);
    expect(() => production({ PASSWORD_RESET_SECRET: long })).toThrow('LOBBY_ORIGIN');
    expect(() => production({ PASSWORD_RESET_SECRET: long, LOBBY_ORIGIN: 'http://play.example' })).toThrow('HTTPS');
    expect(production({ PASSWORD_RESET_SECRET: long, LOBBY_ORIGIN: 'https://play.example' })).toBeDefined();
  });
});
