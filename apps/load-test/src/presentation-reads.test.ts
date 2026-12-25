import { describe, expect, it } from 'vitest';
import type { SyncV2Batch } from '@arbestra/contracts';
import * as client from '../../world-web/src/api/processing-v2.js';
import {
  changesOnly,
  EXTRACTION_READ_DELAY_MS,
  footprintsKnown,
  presentationReadNeeded,
} from './presentation-reads.js';

type Change = { component: string; upsert: unknown[]; remove: string[] };
const change = (component: string, removed = false): Change => ({
  component,
  upsert: removed ? [] : [{ id: 'x' }],
  remove: removed ? ['x'] : [],
});
const batch = (coverage: string, ...groups: Array<[kind: string, revision: number, ...changes: Change[]]>) =>
  ({
    coverage,
    groups: groups.map(([kind, revision, ...changes]) => ({
      stream: { kind, key: 'k', epoch: 'e' },
      fromRevision: String(revision),
      toRevision: String(revision),
      changes,
    })),
  }) as unknown as SyncV2Batch;

/** The bots read the presentation as the game does: same answers, batch by batch. */
describe('presentation reads of a bot', () => {
  const batches: Record<string, SyncV2Batch> = {
    snapshot: batch('scope-snapshot', ['village', 3, change('buildings')]),
    'stock only': batch('delta', ['village', 9, change('resources')]),
    extraction: batch('delta', ['village', 9, change('extractions')]),
    'known building': batch('effects', ['village', 9, change('buildings')]),
    'removed building': batch('delta', ['village', 9, change('buildings', true)]),
    'extraction and building': batch('delta', ['village', 9, change('extractions'), change('buildings')]),
    terrain: batch('delta', ['spatial', 9, change('terrain'), change('features')]),
    'two streams': batch('delta', ['village', 6, change('extractions')], ['spatial', 11, change('features')]),
    'offers beside an unchanged village': batch('delta', ['offers', 9, change('offers')], ['village', 9]),
    desire: batch('delta', ['desire', 9, change('desirePaths')]),
    empty: batch('delta', ['village', 9]),
  };
  it.each(Object.entries(batches))('decides as the game client: %s', (_, value) => {
    for (const covered of [null, 7n, 9n, 20n])
      expect(presentationReadNeeded(value, covered)).toEqual(client.presentationReadNeeded(value, covered));
    expect(changesOnly(value, 'offers')).toBe(client.offersOnlyBatch(value));
    expect(changesOnly(value, 'desire')).toBe(client.desireOnlyBatch(value));
  });

  it('groups the reads of extractions over the same delay, and knows the same footprints', () => {
    expect(EXTRACTION_READ_DELAY_MS).toBe(client.PRESENTATION_EXTRACTION_DELAY_MS);
    const scope = (id: string) => ({
      scopes: new Map([['village:v', { base: new Map([[`buildings:${id}`, {}]]), effects: new Map() }]]),
    });
    const presentation = { cells: [{ footprint: { buildingId: 'b1' } }, { footprint: null }] };
    for (const [state, village] of [
      [scope('b1'), 'v'],
      [scope('b2'), 'v'],
      [scope('b1'), 'other'],
    ] as const) {
      const args = [state, village, presentation] as unknown as Parameters<typeof footprintsKnown>;
      expect(footprintsKnown(...args)).toBe(client.footprintsKnown(...args));
    }
  });
});
