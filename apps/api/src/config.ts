import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { isIP } from 'node:net';

try {
  loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

export interface AppConfig {
  readonly nocHttpSlowMs?: number;
  readonly nocHttpLogMode?: 'anomalies' | 'off';
  readonly adminAccountIds?: readonly string[];
  readonly adminOrigin?: string;
  readonly worldOrigin?: string;
  readonly trustedProxyCidrs?: readonly string[];
  readonly expeditionWorkerEnabled?: boolean;
  /** Player journey journal (JOURNEY_ENABLED=1); off by default. */
  readonly journeyEnabled?: boolean;
  readonly expeditionWorkerCount?: 1 | 2;
  readonly worldGeneratorOperatorEmails?: readonly string[];
  /** Links of forgotten passwords: what signs them, and the lobby they open. */
  readonly passwordReset?: { readonly secret: string; readonly lobbyOrigin: string };
  readonly smtp?: {
    readonly host: string;
    readonly port: number;
    readonly user: string;
    readonly password: string;
    readonly from: string;
  };
  readonly databaseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly isProduction: boolean;
  readonly cookieName: string;
  readonly cookieDomain?: string;
  readonly sessionTtlDays: number;
  readonly constructionDurationOverrideMs: number | null;
  readonly scheduledTaskPollIntervalMs: number;
}

function adminAccountIds(value: string | undefined): readonly string[] {
  if (!value?.trim()) return [];
  const values = value.split(',').map((id) => id.trim().toLowerCase());
  if (values.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))) {
    throw new Error('ADMIN_ACCOUNT_IDS must contain only canonical account UUIDs');
  }
  return [...new Set(values)];
}

function adminOrigin(value: string | undefined, production: boolean, enabled: boolean): string | undefined {
  if (!value) {
    if (enabled) throw new Error('ADMIN_ORIGIN is required when ADMIN_ACCOUNT_IDS is configured');
    return undefined;
  }
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    throw new Error('ADMIN_ORIGIN must be an absolute HTTP(S) origin');
  }
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    (production && origin.protocol !== 'https:')
  ) {
    throw new Error(
      'ADMIN_ORIGIN must be an origin without credentials, path, query or fragment, using HTTPS in production',
    );
  }
  return origin.origin;
}

/** `https://{world}.arbestra.world`: each world is served on the subdomain named after its slug. */
function worldOriginTemplate(value: string | undefined, production: boolean): string | undefined {
  if (!value?.includes('{world}')) return adminOrigin(value, production, false);
  if (!/^https?:\/\/\{world\}\.[^{}]+$/.test(value))
    throw new Error('WORLD_ORIGIN must name the world as its first host label: https://{world}.example');
  return adminOrigin(value.replace('{world}', 'w'), production, false)!.replace('//w.', '//{world}.');
}

/** Absent in production: no link is given. Development signs with a fixed word. */
function passwordReset(environment: NodeJS.ProcessEnv, production: boolean): AppConfig['passwordReset'] {
  const secret = environment.PASSWORD_RESET_SECRET || (production ? '' : 'development-only-password-reset-secret'),
    origin = environment.LOBBY_ORIGIN || (production ? '' : 'http://localhost:5173');
  if (!secret && !origin) return undefined;
  if (secret.length < 32) throw new Error('PASSWORD_RESET_SECRET must hold at least 32 characters');
  let lobby: URL | undefined;
  try {
    lobby = new URL(origin);
  } catch {
    // Reported below.
  }
  if (!lobby || lobby.origin !== origin || (production && lobby.protocol !== 'https:'))
    throw new Error('LOBBY_ORIGIN must be the exact origin of the lobby, using HTTPS in production');
  return { secret, lobbyOrigin: origin };
}

function smtp(environment: NodeJS.ProcessEnv): AppConfig['smtp'] {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: password, MAIL_FROM: from } = environment,
    port = Number(environment.SMTP_PORT || 465);
  if (!host && !user && !password && !from) return undefined;
  if (!host || !user || !password || !from)
    throw new Error('SMTP_HOST, SMTP_USER, SMTP_PASSWORD and MAIL_FROM go together');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be a port');
  return { host, port, user, password, from };
}

function trustedProxyCidrs(value: string | undefined): readonly string[] {
  if (!value?.trim()) return [];
  const entries = value.split(',').map((entry) => entry.trim());
  for (const entry of entries) {
    const [address, prefix, ...extra] = entry.split('/');
    const family = isIP(address ?? '');
    if (
      !family ||
      extra.length ||
      (prefix !== undefined &&
        (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (family === 4 ? 32 : 128)))
    ) {
      throw new Error('TRUSTED_PROXY_CIDRS must contain explicit IP addresses or restricted CIDRs');
    }
  }
  return [...new Set(entries)];
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = environment.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const cookieDomain = environment.COOKIE_DOMAIN;
  const isProduction = environment.NODE_ENV === 'production';
  const admins = adminAccountIds(environment.ADMIN_ACCOUNT_IDS);
  const origin = adminOrigin(environment.ADMIN_ORIGIN, isProduction, admins.length > 0);
  const worldOrigin = worldOriginTemplate(environment.WORLD_ORIGIN, isProduction);
  const reset = passwordReset(environment, isProduction),
    mail = smtp(environment);
  const slowText = environment.NOC_HTTP_SLOW_MS ?? '2000';
  if (!/^\d+$/.test(slowText) || Number(slowText) < 250 || Number(slowText) > 60_000) {
    throw new Error('NOC_HTTP_SLOW_MS must be an integer between 250 and 60000');
  }
  const logMode = environment.NOC_HTTP_LOG_MODE ?? 'anomalies';
  if (logMode !== 'anomalies' && logMode !== 'off') throw new Error('NOC_HTTP_LOG_MODE must be anomalies or off');
  if (environment.EXPEDITION_WORKERS && !/^[12]$/.test(environment.EXPEDITION_WORKERS))
    throw Error('EXPEDITION_WORKERS must be 1 or 2');
  if (environment.JOURNEY_ENABLED && !/^[01]$/.test(environment.JOURNEY_ENABLED))
    throw Error('JOURNEY_ENABLED must be 0 or 1');

  return {
    nocHttpSlowMs: Number(slowText),
    nocHttpLogMode: logMode,
    adminAccountIds: admins,
    ...(origin ? { adminOrigin: origin } : {}),
    ...(worldOrigin ? { worldOrigin } : {}),
    ...(reset ? { passwordReset: reset } : {}),
    ...(mail ? { smtp: mail } : {}),
    trustedProxyCidrs: trustedProxyCidrs(environment.TRUSTED_PROXY_CIDRS),
    databaseUrl,
    journeyEnabled: environment.JOURNEY_ENABLED === '1',
    expeditionWorkerCount: environment.EXPEDITION_WORKERS === '2' ? 2 : 1,
    worldGeneratorOperatorEmails: (environment.WORLD_GENERATOR_OPERATOR_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    host: environment.HOST ?? '127.0.0.1',
    port: Number(environment.PORT ?? 3000),
    isProduction,
    cookieName: environment.COOKIE_NAME ?? 'arbestra_session',
    ...(cookieDomain ? { cookieDomain } : {}),
    sessionTtlDays: Number(environment.SESSION_TTL_DAYS ?? 30),
    constructionDurationOverrideMs: environment.CONSTRUCTION_DURATION_MS
      ? Number(environment.CONSTRUCTION_DURATION_MS)
      : null,
    scheduledTaskPollIntervalMs: Number(environment.SCHEDULED_TASK_POLL_INTERVAL_MS ?? 250),
  };
}
