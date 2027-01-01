import { SyncV2Outdated } from '../api/sync-v2-session';
import { WorldLoading } from './WorldLoading';

/** The server was updated while this page was open (#189). */
const OUTDATED = new SyncV2Outdated().message;
const reload = () => location.reload();

/** Over a village still on screen: nothing is covered or reloaded by itself, the player finishes first. */
export function OutdatedBanner({ onReload = reload }: { onReload?: () => void }) {
  return (
    <div className="outdated-banner" role="status">
      <span>{OUTDATED}</span>
      <button type="button" onClick={onReload}>
        Recharger
      </button>
    </div>
  );
}

/** Nothing could be loaded: the whole screen says so. */
export function OutdatedScreen({ worldName, lobbyUrl }: { worldName?: string | undefined; lobbyUrl: string }) {
  return (
    <WorldLoading worldName={worldName} error={OUTDATED} onRetry={reload} retryLabel="Recharger" lobbyUrl={lobbyUrl} />
  );
}
