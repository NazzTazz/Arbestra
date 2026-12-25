/** When an open village rereads its presentation (pure): the rule of the game
 * client (apps/world-web/src/api/processing-v2.ts), whose module needs React
 * and cannot be loaded here. presentation-reads.test.ts holds the two together. */
import {
  VILLAGE_PRESENTATION_COMPONENTS,
  visibleSyncV2Scope,
  type ResolvedVillagePresentation,
  type SyncV2Batch,
  type SyncV2State,
} from '@arbestra/contracts';

/** Extractions and known buildings may wait: their reads are grouped. */
export const EXTRACTION_READ_DELAY_MS = 30_000;

/** A delta of one kind of stream only (market offers, desire paths): the village reads nothing for it. */
export function changesOnly(batch: SyncV2Batch, kind: SyncV2Batch['groups'][number]['stream']['kind']): boolean {
  if (batch.coverage === 'scope-snapshot') return false;
  const changed = batch.groups.filter((group) =>
    group.changes.some((change) => change.upsert.length > 0 || change.remove.length > 0),
  );
  return changed.length > 0 && changed.every((group) => group.stream.kind === kind);
}

export function presentationReadNeeded(batch: SyncV2Batch, covered: bigint | null) {
  if (batch.coverage === 'scope-snapshot') return { needed: true, through: null, urgent: true, buildings: false };
  let through: bigint | null = null,
    urgent = false,
    buildings = false;
  for (const group of batch.groups) {
    const structural = group.changes.filter(
      (change) =>
        (VILLAGE_PRESENTATION_COMPONENTS as readonly string[]).includes(change.component) &&
        (change.upsert.length > 0 || change.remove.length > 0),
    );
    const revision = BigInt(group.toRevision);
    if (!structural.length || (covered !== null && revision <= covered)) continue;
    through = through === null || revision > through ? revision : through;
    urgent ||= structural.some(
      (change) => change.component !== 'extractions' && (change.component !== 'buildings' || change.remove.length > 0),
    );
    buildings ||= structural.some((change) => change.component === 'buildings');
  }
  return { needed: through !== null, through, urgent, buildings };
}

export function footprintsKnown(state: SyncV2State, villageId: string, presentation: ResolvedVillagePresentation) {
  const scope = state.scopes.get(`village:${villageId}`);
  if (!scope) return false;
  const placed = new Set(presentation.cells.flatMap((cell) => (cell.footprint ? [cell.footprint.buildingId] : [])));
  return [...visibleSyncV2Scope(scope)].every(([key]) => !key.startsWith('buildings:') || placed.has(key.slice(10)));
}
