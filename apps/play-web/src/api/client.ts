import type {
  LoginRequest,
  SessionResponse,
  RegisterRequest,
  PasswordResetConfirm,
  AvailableWorlds,
  JoinWorldRequest,
  JoinWorldResponse,
} from '@arbestra/contracts';

export class ApiError extends Error {
  public constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = (await response.json().catch(() => ({ message: 'Une erreur est survenue.' }))) as {
      message?: string;
    };
    throw new ApiError(error.message ?? 'Une erreur est survenue.', response.status);
  }
  return response.json() as Promise<T>;
}

export async function getSession(): Promise<SessionResponse | null> {
  const response = await fetch('/api/auth/session', { credentials: 'same-origin' });
  if (response.status === 401) return null;
  return parseResponse<SessionResponse>(response);
}

export async function login(credentials: LoginRequest): Promise<SessionResponse> {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  return parseResponse<SessionResponse>(response);
}

export async function logout(): Promise<void> {
  const response = await fetch('/api/auth/session', { method: 'DELETE', credentials: 'same-origin' });
  if (!response.ok) throw new ApiError('Impossible de fermer la session.', response.status);
}

export async function register(credentials: RegisterRequest): Promise<SessionResponse> {
  return parseResponse<SessionResponse>(
    await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(credentials),
    }),
  );
}
/** The answer never tells whether the address has an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  const response = await fetch('/api/auth/password-reset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) await parseResponse(response);
}
export async function confirmPasswordReset(request: PasswordResetConfirm): Promise<SessionResponse> {
  return parseResponse<SessionResponse>(
    await fetch('/api/auth/password-reset/confirm', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}
export async function getWorlds(): Promise<AvailableWorlds> {
  return parseResponse<AvailableWorlds>(await fetch('/api/worlds', { credentials: 'same-origin' }));
}
export async function joinWorld(slug: string, request: JoinWorldRequest): Promise<JoinWorldResponse> {
  return parseResponse<JoinWorldResponse>(
    await fetch(`/api/worlds/${encodeURIComponent(slug)}/join`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}
