import { type FormEvent, useEffect, useState } from 'react';
import type { AvailableWorlds, SessionResponse } from '@arbestra/contracts';
import {
  confirmPasswordReset,
  getSession,
  getWorlds,
  joinWorld,
  login,
  logout,
  register,
  requestPasswordReset,
} from './api/client';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
const TITLES: Record<AuthMode, string> = {
  login: 'Entrer dans le monde',
  register: 'Créer votre compte',
  forgot: 'Mot de passe oublié',
  reset: 'Nouveau mot de passe',
};
const SUBMIT: Record<AuthMode, string> = {
  login: 'Se connecter',
  register: 'Créer mon compte',
  forgot: 'Recevoir le lien',
  reset: 'Changer mon mot de passe',
};
/** The mailed link carries its token in the fragment, which no server sees. */
const linkToken = () => /^#nouveau-mot-de-passe=(.+)$/.exec(window.location.hash)?.[1] ?? null;

const WORLD_CLIENT_URL =
  import.meta.env.VITE_WORLD_CLIENT_URL ?? `${window.location.protocol}//${window.location.hostname}:5174/village`;
function worldUrl(slug: string): string {
  const url = new URL(WORLD_CLIENT_URL.replace('{world}', encodeURIComponent(slug)), window.location.href);
  if (!WORLD_CLIENT_URL.includes('{world}')) url.searchParams.set('world', slug);
  return url.href;
}
export function App() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true),
    [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(linkToken);
  const [authMode, setAuthMode] = useState<AuthMode>(resetToken ? 'reset' : 'login');
  const [mailedTo, setMailedTo] = useState<string | null>(null);
  const [worlds, setWorlds] = useState<AvailableWorlds | null>(null),
    [chosen, setChosen] = useState<string | null>(null);
  function openAuth(mode: AuthMode) {
    setAuthMode(mode);
    setError(null);
    setMailedTo(null);
  }
  useEffect(() => {
    // The token leaves the address bar and the history; a link opened in this tab is read too.
    const read = () => {
      const token = linkToken();
      if (!token) return;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setResetToken(token);
      openAuth('reset');
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  useEffect(() => {
    void getSession()
      .then(setSession)
      .catch(() => setError('Le serveur est momentanément inaccessible.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!session) {
      setWorlds(null);
      setChosen(null);
      return;
    }
    let live = true;
    void getWorlds()
      .then((value) => {
        if (live) setWorlds(value);
      })
      .catch(() => {
        if (live) setError('Les mondes sont momentanément inaccessibles.');
      });
    return () => {
      live = false;
    };
  }, [session]);
  const newPassword = authMode === 'register' || authMode === 'reset',
    // A link opened while connected still changes the password.
    connected = authMode === 'reset' ? null : session;
  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const form = new FormData(event.currentTarget),
      email = String(form.get('email') ?? '').trim(),
      password = String(form.get('password') ?? '');
    if (newPassword && password !== form.get('confirmation')) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    setPending(true);
    try {
      if (authMode === 'forgot') {
        await requestPasswordReset(email);
        setMailedTo(email);
      } else if (authMode === 'reset') {
        setSession(await confirmPasswordReset({ token: resetToken ?? '', password }));
        setResetToken(null);
        setAuthMode('login');
      } else setSession(await (authMode === 'register' ? register : login)({ email, password }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Connexion impossible.');
    } finally {
      setPending(false);
    }
  }
  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !chosen) return;
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      if (worlds?.find((w) => w.slug === chosen)?.spawnMode === 'atlas') {
        const url = new URL(worldUrl(chosen));
        url.pathname = '/spawn-map';
        url.searchParams.set('playerName', String(form.get('playerName')).trim());
        url.searchParams.set('villageName', String(form.get('villageName')).trim());
        window.location.assign(url.href);
        return;
      }
      await joinWorld(chosen, {
        playerName: String(form.get('playerName')).trim(),
        villageName: String(form.get('villageName')).trim(),
      });
      window.location.assign(worldUrl(chosen));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible de créer le village.');
      setPending(false);
    }
  }
  async function handleLogout() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await logout();
      setSession(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Déconnexion impossible.');
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="lobby-shell">
      <section className="lobby-card" aria-busy={loading || pending}>
        <p className="eyebrow">Arbestra</p>
        <h1>{connected ? 'Votre aventure commence' : TITLES[authMode]}</h1>
        {loading && <p>Chargement de la session…</p>}
        {!loading && !connected && (
          <>
            {(authMode === 'login' || authMode === 'register') && (
              <div className="auth-tabs" role="group" aria-label="Accès au jeu">
                <button
                  type="button"
                  className={authMode === 'login' ? '' : 'quiet-button'}
                  aria-pressed={authMode === 'login'}
                  disabled={pending}
                  onClick={() => openAuth('login')}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  className={authMode === 'register' ? '' : 'quiet-button'}
                  aria-pressed={authMode === 'register'}
                  disabled={pending}
                  onClick={() => openAuth('register')}
                >
                  S’inscrire
                </button>
              </div>
            )}
            {mailedTo && (
              <p className="onboarding-intro" role="status">
                Si un compte existe avec l’adresse {mailedTo}, un lien vient de partir. Il est valable une heure. Pensez
                à regarder dans vos courriers indésirables.
              </p>
            )}
            {!mailedTo && (
              <form className="login-form" onSubmit={(event) => void handleAuth(event)} key={authMode}>
                {authMode === 'forgot' && (
                  <p className="onboarding-intro">
                    Indiquez l’adresse de votre compte : vous y recevrez un lien pour choisir un nouveau mot de passe.
                  </p>
                )}
                {authMode !== 'reset' && (
                  <label>
                    Adresse e-mail
                    <input
                      name="email"
                      type="email"
                      maxLength={320}
                      autoComplete="username"
                      required
                      disabled={pending}
                      defaultValue={authMode === 'login' && import.meta.env.DEV ? 'player@arbestra.local' : ''}
                    />
                  </label>
                )}
                {authMode !== 'forgot' && (
                  <label>
                    {authMode === 'reset' ? 'Nouveau mot de passe' : 'Mot de passe'}
                    <input
                      name="password"
                      type="password"
                      minLength={newPassword ? 8 : 1}
                      maxLength={newPassword ? 128 : 1024}
                      autoComplete={newPassword ? 'new-password' : 'current-password'}
                      required
                      disabled={pending}
                      defaultValue={authMode === 'login' && import.meta.env.DEV ? 'arbestra' : ''}
                    />
                  </label>
                )}
                {newPassword && (
                  <>
                    <small>Au moins 8 caractères.</small>
                    <label>
                      Confirmer le mot de passe
                      <input
                        name="confirmation"
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={128}
                        required
                        disabled={pending}
                      />
                    </label>
                  </>
                )}
                <button type="submit" disabled={pending}>
                  {pending ? 'Un instant…' : SUBMIT[authMode]}
                </button>
              </form>
            )}
            {authMode !== 'register' && (
              <button
                className="link-button"
                type="button"
                disabled={pending}
                onClick={() => openAuth(authMode === 'forgot' ? 'login' : 'forgot')}
              >
                {authMode === 'forgot'
                  ? 'Revenir à la connexion'
                  : authMode === 'reset'
                    ? 'Demander un nouveau lien'
                    : 'Mot de passe oublié ?'}
              </button>
            )}
          </>
        )}
        {connected && (
          <div className="world-list">
            {connected.worlds.length > 0 && (
              <>
                <h2>Retrouver votre village</h2>
                {connected.worlds.map((world) => (
                  <a className="world-card" href={worldUrl(world.slug)} key={world.id}>
                    <strong>{world.name}</strong>
                    <span>Jouer en tant que {world.playerName}</span>
                  </a>
                ))}
              </>
            )}
            <h2>Choisir un monde</h2>
            <p className="onboarding-intro">Un village vous attend. Choisissez votre monde et donnez-lui un nom.</p>
            {!worlds && <p>Chargement des mondes…</p>}
            {worlds
              ?.filter((w) => !w.joined)
              .map((world) => (
                <button
                  className="world-card"
                  type="button"
                  key={world.slug}
                  disabled={pending || !world.canJoin}
                  aria-pressed={chosen === world.slug}
                  onClick={() => {
                    setChosen(world.slug);
                    setError(null);
                  }}
                >
                  <strong>{world.name}</strong>
                  <span>{world.canJoin ? 'Fonder votre village' : 'Ce monde est complet'}</span>
                </button>
              ))}
            {worlds && worlds.every((w) => w.joined) && (
              <p>
                {connected.worlds.length
                  ? 'Vous avez déjà rejoint les mondes disponibles.'
                  : 'Aucun monde n’est ouvert pour le moment.'}
              </p>
            )}
            {chosen && (
              <form className="login-form join-form" onSubmit={(event) => void handleJoin(event)}>
                <label>
                  Nom du personnage
                  <input name="playerName" required maxLength={40} pattern={'.*\\S.*'} disabled={pending} />
                </label>
                <label>
                  Nom du village
                  <input name="villageName" required maxLength={60} pattern={'.*\\S.*'} disabled={pending} />
                </label>
                <button type="submit" disabled={pending}>
                  {pending ? 'Préparation de votre village…' : 'Commencer l’aventure'}
                </button>
                <small>Votre progression sera sauvegardée dans ce monde.</small>
              </form>
            )}
            <button className="quiet-button" type="button" disabled={pending} onClick={() => void handleLogout()}>
              Se déconnecter
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
