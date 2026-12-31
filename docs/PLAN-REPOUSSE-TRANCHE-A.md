# Plan d'implémentation : tranche A de la repousse du bois

30 décembre 2026. Ticket [#119](https://github.com/NazzTazz/Arbestra/issues/119), [spec](SPEC-BOIS-REPOUSSE-2026-12-29.md). Statut : **réalisé** ([PR 176](https://github.com/NazzTazz/Arbestra/pull/176), fusionnée le 31 décembre) ; la passation ci-dessous est historique. Établi par lecture du code à `b82be81`, sans test ni mesure.

## Passation

- **Branche** : `feat/repousse-du-bois`, créée depuis `main` à `b82be81`. Elle ne contient que ce document. Pas encore de PR.
- **Périmètre** : la tranche A seule. « Détruire » et la fin de la bascule sont la tranche B.
- **Ordre** : lot 0 seul d'abord (contrats, migration 096, schéma), puis les lots A à D, puis E. Les lots ont des fichiers disjoints (§6 du plan).
- **Les corrections de la contre-lecture priment sur le plan.** Les corrections 1 et 2 sont à régler avant de commencer.
- **Agents** : Tristan autorise jusqu'à 20 agents Opus, effort high au maximum, et Fable pour conseil ou relecture.
- **Tests** : en local, des tests ciblés, un seul processus par base `*_test`. Les gardes n'acceptent que `arbestra_test` ou `arbestra_N_test`. Migrer la base avant le premier test : sur une base vide, les migrations peuvent dépasser le délai du hook. Suites complètes, lint et typecheck par la CI de la PR.
- **Avant la fusion** : relecture du code, vérification dans le navigateur, mesures avant/après d'AGENTS.md, `EXPLAIN` de la vue, puis recette et accord de Tristan.

### Points de jeu laissés à Tristan

Le plan applique ces choix par défaut ; aucun ne bloque le lot 0.

| Point | Par défaut |
|---|---|
| Retirer un tronc pourri | Permis, comme proposé dans la spec |
| Ordre « défricher » sur un arbre qui portait du bois, a été épuisé puis a repoussé avant son retrait | Il est recoupé, puis retiré (lecture littérale) |
| Mesure des 8 cases | Depuis la case du bosquet, pas depuis chaque arbre |
| Demandes tombées, dites par l'Oracle (pas au Grimoire, décision du 31 décembre) | une bulle par raison et par 24 h ; 30 jours, 64 lignes côté serveur |
| Aspect du tronc pourri | À valider en recette |
| Onglets restés ouverts à la livraison | Annoncer un rechargement |

Le plan et la contre-lecture sont en anglais, pour servir tels quels de consigne aux agents.

---

# Implementation plan, tranche A "la repousse"

Read at b82be81. All paths are relative to the repository root. `C/` = `packages/contracts/src/`, `S/` = `apps/api/src/`, `W/` = `apps/world-web/src/`, `BVS` = `W/scene/BabylonVillageScene.ts`. I only read code: no test, database command or measurement was run. Existing symbols are quoted from code; symbols marked NEW do not exist yet.

Out of scope: "Détruire", removal of the cut/clear toggle, the old `regrowth_*` columns, stone.

## 0. Findings that shape the design

1. **A date per share is not enough** (spec §5 "Coupe en file"). The first lot of a new generation overwrites `worked_at` and `felled_at`. After "exhausted, regrown, recut by another village", the row no longer says what stood there at the gesture. Each share therefore also stores a snapshot of the trees that were not in the default state ("crop 0, bears wood").
2. **Admission already holds the case locks.** `beginVillageEconomy` (`S/modules/villages/reconcile-economy.ts` 218-330) prelocks every pending target's case by UUID before H-dependent work. Dropping a request in `admitWorksites` is safe and needs no new lock.
3. `startStoneExtraction` inserts the extraction (`S/modules/deposits/stone-extractions.ts` 413) **before** calling `reserveWoodLot` (436). A "no removal in progress" check must exclude that row.
4. `reserveWoodLot` with amount 0 (`S/modules/deposits/woodland.ts` 231-255) writes nothing today. It must now write the rotten rest off.
5. In `prepareWorksiteSelection` (`S/modules/villages/service.ts` 2656), a case with 0 wood is refused as `depleted` (~2691) before its trees are looked at. The order must change, or no "is growing" reason is possible.
6. `groveHaloSlots` (`W/scene/tree-halos.ts` 49) returns nothing if `deposit.availableAmount <= 0`. That blocks the halo of a regrown tree until the server writes something.
7. The savepoint in `admitWorksites` (~757-785) absorbs only `HttpError` 409. A plain `Error` from `reserveWoodLot` would fail the whole read.
8. Case total: `initial_amount = 500 x trees` since 066, and `removeSpawnTrees` (`S/modules/onboarding/rc1-resources.ts` 151) resets it to the surviving capacity. So derived case wood = `initialAmount - sum over touched trees (500 - wood now)`.
9. No local or remote branch of this clone has a 096-099 migration. Renumber if one appears before the merge.

## 1. Shared contract (lot 0)

### `C/woodland-trees.ts`

```ts
const HOUR = 3_600_000;
/** Copied in hours in migration 096's view: changing one needs a view migration. */
export const TRUNK_ROT_MS = 72 * HOUR;         // trunk -> rotten
export const TRUNK_GONE_MS = 120 * HOUR;       // rotten -> stump (= exhaustion date)
export const SAPLING_AGE_MS = 48 * HOUR;
export const SHRUB_AGE_MS = 192 * HOUR;
export const ADULT_AGE_MS = 672 * HOUR;

export type TreeState =
  'standing' | 'felled' | 'rotten' | 'stump' | 'sapling' | 'shrub' | 'removed';

export interface TreeRecord {
  treeIndex: number;
  /** Raw trunk minus lots due and not yet debited. */
  remainingAmount: number;
  /** Lots under way, same folding. > 0 protects the trunk from rotting. */
  reservedAmount: number;
  stumpRemoved: boolean;
  /** ISO. Latest of worked_at (fallback updated_at) and the deadlines of the lots folded above. */
  workedAt: string;
  generation: number;
  /** 'removal': an undebited 0-lot, any village. 'debit': a due wood lot not debited yet.
   *  Either one forbids adulthood and removal. Absent when neither. */
  hold?: 'removal' | 'debit';
}

export interface TreeWood {
  state: TreeState;
  /** Harvestable wood now: 0 for rotten, stump, sapling, shrub, removed; 500 for an adult. */
  remaining: number;
  reserved: number;
  available: number;
  /** Raw wood on the ground: length of the lying trunk and of the puddle. */
  trunk: number;
  /** Adult again; the row still describes the previous generation. */
  regrown: boolean;
  /** generation, +1 from the sapling on. */
  shownGeneration: number;
  exhaustedAt: number | null;
  rotsAt: number | null;    // state 'felled' without a lot under way
  adultAt: number | null;   // rotten, stump, sapling, shrub, without hold
  /** Next instant this result changes without any write; null if none. */
  nextAt: number | null;
}
/** `at` is mandatory so that the compiler finds every caller. */
export function treeWood(record: TreeRecord | undefined, at: number): TreeWood;

/** Crop identity: shownGeneration if the tree bears wood, else the stored generation.
 *  Moves only when the tree becomes adult; the first lot does not move it. */
export function treeCrop(record: TreeRecord | undefined, at: number): number;

/** Derived wood of a case; 0 if cleared. */
export function caseWood(
  deposit: { initialAmount: number; cleared?: boolean; trees?: readonly TreeRecord[] }, at: number,
): { remaining: number; reserved: number; available: number };

/** Earliest nextAt over the touched trees. */
export function nextCaseDeadline(trees: readonly TreeRecord[] | undefined, at: number): number | null;
```

`treeWood` rules, with `w = Date.parse(workedAt)`, each deadline inclusive (`at >= deadline`):

- no record: standing 500, generation 0.
- `stumpRemoved`: removed.
- `remainingAmount > 0`:
  - `reservedAmount > 0`: felled, no deadline.
  - `at < w+72h`: felled, `rotsAt = w+72h`.
  - `at < w+120h`: rotten.
  - otherwise it ages from `w+120h`.
- `remainingAmount = 0`: ages from `w`.
- Age < 48 h stump, < 192 h sapling, < 672 h shrub, else standing 500 and `regrown`.
- With `hold`, it stays `shrub` with 0 wood and `nextAt` null instead of becoming adult.
- A negative age is a stump. A row folded with a later deadline must not throw.

Queue:

```ts
export type WoodMode = 'cut' | 'clear';
export interface SeenTree { treeIndex: number; crop: number; wood: boolean }
export interface QueueDesignation {
  commandId: string | null;
  mode: WoodMode;
  treeIndices: number[] | null;
  /** Gesture date, ISO. */
  at: string;
  /** Queued before the delivery of regrowth: keeps the old range. */
  legacy?: true;
  /** The gesture named no tree, even if a merge then listed them. */
  whole?: true;
  /** Trees that were not "crop 0 with wood" at the gesture. Absent: all were. */
  seen?: SeenTree[];
}
export type DropReason = 'grown' | 'rotted';
export interface QueuePlan {
  /** Shares without their dropped or outgrown trees; empty shares removed. */
  designations: QueueDesignation[];
  /** True if a tree left the shares: only then must the row be rewritten. */
  changed: boolean;
  dropped: Array<{ treeIndex: number; mode: WoodMode; commandId: string | null; reason: DropReason }>;
  /** Trees to fell now or later, in queue order. */
  cut: number[];
  /** Trees to remove once without wood, in queue order. */
  remove: number[];
  /** Trees of `remove` covered by a legacy clear share. */
  legacy: number[];
}
export function planQueue(
  shares: readonly QueueDesignation[], all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>, at: number,
): QueuePlan;
/** `seen` of a new share, from the records at the gesture date. */
export function seenTrees(
  treeIndices: readonly number[] | null, all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>, at: number,
): SeenTree[] | undefined;
/** Null designations (not migrated): the site's mode, legacy, dated epoch. */
export function targetDesignations(target: {
  designations?: readonly QueueDesignation[] | null;
  treeIndices: readonly number[] | null;
  clearTreeIndices?: readonly number[] | null;
}, siteMode?: 'cut' | 'clear' | 'extract'): QueueDesignation[];

export type TreeRefusal = 'tree-growing' | 'tree-rotten' | 'depleted';
export function designatedTrees(
  designation: readonly number[], all: readonly number[],
  records: ReadonlyMap<number, TreeRecord>, mode: WoodMode, at: number,
): { kept: number[]; unknown: number[];
     refused: Array<{ treeIndex: number; reason: TreeRefusal; adultAt?: string }> };
export function nextWoodLot(designated: readonly number[],
  records: ReadonlyMap<number, TreeRecord>, at: number): { treeIndex: number; amount: number } | null;
/** First tree in rotten/stump/sapling/shrub, reservedAmount 0, no hold. */
export function nextRemoval(designated: readonly number[],
  records: ReadonlyMap<number, TreeRecord>, at: number): number | null;   // replaces nextStump
```

`planQueue`, per share and tree, against its snapshot (`seen` entry, else crop 0 with wood):

| Share | Now | Result |
|---|---|---|
| cut, `wood:false` at the gesture | any | not part of the order, pruned |
| cut | same crop, wood | `cut` |
| cut | same crop, rotten or aged with a raw rest (`trunk > 0`) | dropped `rotted` |
| cut | same crop, exhausted | done, stays listed |
| cut | later crop | pruned silently (`rotted` if the old rest is still stored) |
| clear, had wood or `whole` | wood | `cut`, then `remove` |
| clear, had wood or `whole` | no wood | `remove` |
| clear, no wood at the gesture | same crop | `remove` |
| clear, no wood at the gesture | later crop | dropped `grown`, tree stays |
| any | removed | done |

A tree is cut if any live share says so. If the last share naming a tree is dropped, the tree leaves the target. Trees done at the same crop stay listed, so existing list assertions hold.

`queueContribution`, `designatedQueue`, `mergedTrees` and `withdrawGesture` keep their signatures. `convertCutGrove` keeps its behaviour; narrow its return type with `Pick<TreeRecord, 'treeIndex'|'remainingAmount'|'reservedAmount'|'stumpRemoved'>`.

### Wire

- `C/villages.ts`, `WoodlandTreeStateSchema` (149): add
  ```ts
  workedAt: Type.String({ format: 'date-time' }),
  generation: Type.Integer({ minimum: 0 }),
  hold: Type.Optional(Type.Union([Type.Literal('removal'), Type.Literal('debit')])),
  ```
  `felledAt` stays. "Lot under way" is `reservedAmount > 0`. A due, undebited removal is still shown as `stumpRemoved: true`.
- `ExtractionWorksiteSelectionSchema.excluded` items (524) and `RefusalSchema` (`C/exploitation.ts` 23): `adultAt: Type.Optional(Type.String({ format: 'date-time' }))`.
- `DepositDetailsSchema.eligibility` (557): `inBuildReach: Type.Optional(Type.Boolean())`.
- `VillageStateSchema.village`, next to `visitors`: `woodDroppedRequests: Type.Optional(Type.Array(WoodDroppedRequestSchema, { maxItems: 64 }))`.
- NEW `C/wood-dropped-requests.ts`, exported by `C/index.ts`:
  ```ts
  export const WoodDroppedRequestSchema = Type.Object({
    id: Type.String({ format: 'uuid' }),
    featureId: Type.String({ format: 'uuid' }),
    treeIndex: Type.Integer({ minimum: 0 }),
    gesture: Type.Union([Type.Literal('cut'), Type.Literal('clear')]),
    reason: Type.Union([Type.Literal('grown'), Type.Literal('rotted')]),
    droppedAt: Type.String({ format: 'date-time' }),
  }, { additionalProperties: false });
  export type WoodDroppedRequest = Static<typeof WoodDroppedRequestSchema>;
  export const WOOD_DROPPED_REQUESTS_MAX = 64;
  export const WOOD_DROPPED_REQUESTS_MS = 30 * 86_400_000;
  ```
- `C/sync-v2.ts`: `'woodDroppedRequests'` in `SYNC_V2_PRIVATE_COMPONENTS` (70-98), and a change branch copied from `visitors` (~352), both arrays `maxItems: 64`. `C/sync-v2-village-state.ts` (~173, ~207): same pattern as `visitors`.

Refusal reasons (strings, no enum exists):

| Reason | Case |
|---|---|
| `tree-growing` | stump, sapling or shrub when cutting; carries `treeIndex` and `adultAt` |
| `tree-rotten` | rotten trunk when cutting |
| `beyond-build-reach` | removal beyond 8 cells. Not `out-of-range`: alone, that one opens the cartographer (`W/ui/use-harvest-tool.ts`) |
| `depleted` | everything removed or cleared |

Departure code: `TREE_REMOVAL_OUT_OF_REACH` (409).

## 2. Migration `S/database/migrations/096_wood_regrowth.ts` (lot 0)

```sql
alter table woodland_trees
  add column worked_at timestamptz,
  add column generation integer not null default 0 check (generation >= 0);

-- Delivery date + 0..3 days, stable per tree.
update woodland_trees t set worked_at = date_trunc('milliseconds', transaction_timestamp())
  + ((hashtextextended(t.world_id::text || ':' || t.feature_id::text || ':' || t.tree_index::text, 96)
      & 9223372036854775807) % 259200000) * interval '1 millisecond';

-- Pending wood targets only: a finished target's shares are never read again.
update extraction_worksite_targets t set designations = coalesce((
  select jsonb_agg(
    s.share
      || jsonb_build_object('at', to_char(date_trunc('milliseconds', transaction_timestamp()) at time zone 'UTC',
           'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'legacy', true)
      || case when s.share->'treeIndices' = 'null'::jsonb then '{"whole":true}'::jsonb else '{}'::jsonb end
      || case when seen.list is null then '{}'::jsonb else jsonb_build_object('seen', seen.list) end
    order by s.ord)
  from jsonb_array_elements(coalesce(t.designations,
    case when site.mode = 'clear'
      then jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'clear',
             'treeIndices', to_jsonb(t.tree_indices)))
      else jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'cut',
             'treeIndices', to_jsonb(t.tree_indices)))
        || case when cardinality(t.clear_tree_indices) > 0
             then jsonb_build_array(jsonb_build_object('commandId', null, 'mode', 'clear',
                    'treeIndices', to_jsonb(t.clear_tree_indices)))
             else '[]'::jsonb end
    end)) with ordinality s(share, ord)
  left join lateral (
    select jsonb_agg(jsonb_build_object('treeIndex', w.tree_index, 'crop', 0, 'wood', false)
                     order by w.tree_index) as list
    from woodland_trees w
    where w.world_id = t.world_id and w.feature_id = t.feature_id
      and w.remaining_amount = 0 and w.stump_removed_at is null
      and (s.share->'treeIndices' = 'null'::jsonb or s.share->'treeIndices' @> to_jsonb(w.tree_index))
  ) seen on true
), '[]'::jsonb)
from extraction_worksites site
where site.id = t.worksite_id and site.world_id = t.world_id
  and t.status = 'pending' and site.resource_code = 'wood';

create table wood_dropped_requests (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null,
  village_id uuid not null,
  feature_id uuid not null,
  tree_index integer not null check (tree_index >= 0),
  gesture text not null check (gesture in ('cut', 'clear')),
  reason text not null check (reason in ('grown', 'rotted')),
  command_id uuid,
  dropped_at timestamptz not null,
  foreign key (world_id, village_id) references villages(world_id, id) on delete cascade
);
create index wood_dropped_requests_recent
  on wood_dropped_requests (world_id, village_id, dropped_at desc);
create trigger game_sync_private after insert or update or delete on wood_dropped_requests
  for each row execute function game_sync_private_change('woodDroppedRequests', 'id');
```

View: same columns, types and order as 067. Only the wood `remaining_amount` changes. `CLOCK` and `DUE` are the two expressions already in 067.

```sql
-- (floor(w.remaining_amount) - DUE + REGROWTH)::bigint, with REGROWTH =
case when w.cleared then 0 else coalesce((
  select sum(
    case when t.remaining_amount > l.due and t.reserved_amount = l.due
          and a.at + interval '72 hours' <= CLOCK
      then l.due - t.remaining_amount else 0 end
    + case when t.reserved_amount = 0 and not l.removal
          and a.at + case when t.remaining_amount > 0 then interval '792 hours'
                          else interval '672 hours' end <= CLOCK
      then 500 else 0 end)
  from woodland_trees t
  cross join lateral (
    select coalesce(sum(e.reserved_amount) filter (where e.reserved_amount > 0 and e.completes_at <= CLOCK), 0) as due,
      max(e.completes_at) filter (where e.reserved_amount > 0 and e.completes_at <= CLOCK) as last,
      coalesce(bool_or(e.reserved_amount = 0), false) as removal
    from deposit_extractions e
    where e.world_id = t.world_id and e.feature_id = t.feature_id and e.tree_index = t.tree_index
      and e.resource_code = 'wood' and e.wood_debited_at is null) l
  cross join lateral (select greatest(coalesce(t.worked_at, t.updated_at), l.last) as at) a
  where t.world_id = w.world_id and t.feature_id = w.feature_id and t.stump_removed_at is null
    and coalesce(t.worked_at, t.updated_at) <= CLOCK - interval '72 hours'
), 0) end
```

Notes:

- **Hours, never `days`**: `interval '3 days'` depends on the session time zone across a clock change; the TypeScript uses fixed milliseconds.
- `worked_at` stays nullable because `woodland_convert_to_trees` (066) lists its columns explicitly. The `updated_at` fallback covers it.
- No clamp to 0: a negative total is a broken invariant that tests must see.
- Sync triggers stay on. 070 publishes each tree row and sets `arbestra.sync_auto_publish`; the deferred trigger of 053 publishes at commit. Measure the migration time on the alpha copy.
- `down` throws, like 067.
- Also in lot 0: `S/database/migrate.ts` (import and map), `S/database/schema.ts` (`woodlandTrees` 911-922, target designations 390-398, new table), `S/database/reset-e2e.ts` (88-101), `scripts/command-scope-inventory.mjs` (`woodDroppedRequests` under `village`).

## 3. Server (lot A)

Lock order unchanged: village, spatial zones, H, stone by UUID, wood by UUID, transitions, tree rows under a held case. No new table is locked.

### Reading: `readWoodlandTrees(tx, worldId, featureId, designation, at: Date, exceptExtraction?)`

It returns `TreeRecord`s with lots due at `at` folded, using the same lateral as the view. `woodlandTreeStatesSql` (67) and `woodlandTreesField` (90) gain `workedAt`, `generation`, `hold`. `exceptExtraction` ignores the row just inserted by the caller (finding 3).

### Reservation: `reserveWoodLot(tx, worldId, featureId, lot, through, extractionId)`

Under the case lock: `SELECT ... FOR UPDATE` the tree row, fold, `treeWood(record, through)`. Every refusal here becomes `HttpError(409, 'DEPOSIT_FULLY_COMMITTED')`; the post-write row counts stay plain `Error`s.

- **No row**: insert as today, plus `worked_at = through`, `generation = 0`.
- **felled**, available >= amount: `reserved_amount += amount`, `worked_at = coalesce(worked_at, updated_at)` (the fallback must be fixed before `updated_at` moves), revision, `updated_at`.
- **standing and `regrown`** (raw `reserved_amount = 0`, no `hold`):
  - tree: remaining 500, reserved = amount, `generation + 1`, `felled_at = worked_at = through`;
  - case, in **one** UPDATE: `remaining_amount += 500 - stored rest`, `reserved_amount += amount`, guard `cleared = false`. `initial_amount` and `cut_amount` untouched.
- **amount 0** (state rotten, stump, sapling or shrub; raw reserved 0; no other `hold`):
  - if a rest is stored: tree remaining 0, `worked_at = least(worked_at + 120 h, through)`; case `remaining_amount -= rest`;
  - always bump both revisions, so other clients learn of the removal at once;
  - `cut_amount` untouched, nobody credited.

Two villages on the same regrown tree: the second waits on the case row, re-reads, sees a felled tree with 400 available and takes a normal lot. Generation rises once.

### Debit: `debitWoodLot` (281)

Add `worked_at = greatest(coalesce(worked_at, updated_at), through)` to the wood branch, where `through` is the lot's own deadline. Order-independent. Keep every existing guard. A removal debit leaves `worked_at` alone.

### Next work: `nextWoodWork(tx, ..., trees, plan, at, caseAvailable?, canRemove?)`

1. `nextWoodLot(plan.cut, ...)`: a lot, bounded by `caseAvailable` as today.
2. Any `plan.cut` tree with a lot under way: `wait`.
3. `nextRemoval(plan.remove, ...)`: `canRemove(treeIndex)` decides between a lot of 0 and NEW `{ kind: 'access' }`.
4. A `plan.remove` tree not removed yet (hold, reserved): `wait`.
5. Else `done`. A cut target with only growing trees is `done`: no 60 s wake loop for 28 days.

`stumpsInProgress` disappears into `hold`. `designatedWood` and `clearWhenBare` take the instant.

### Removal right

`access()` (237) adds `inBuildReach` via `withinBuildReach` (`C/building-footprint.ts` 48) over the same `readRangeFootprints` cells. Compare that set with the reach query of `S/modules/villages/construction.ts` 231-241; if they differ, construction's set wins.

A removal may leave if not protected and (`inBuildReach`, or the tree is in `plan.legacy` and the old `inRange` holds). Checked at:

- **selection**: `prepareWorksiteSelection` refuses the whole clear gesture on that case with `beyond-build-reach`;
- **admission**: `canRemove`, replacing the check at `worksites.ts` 550-562; `access` sets `waitingAccess`;
- **departure**: `startStoneExtraction` gets `worksite.legacyRemoval?: boolean`. Add `TREE_REMOVAL_OUT_OF_REACH` to the `'access'` list (~792).

Cutting keeps 16 cells and recognized deposits.

### Admission: `admitWorksites` (347)

Per wood target: read records at H; `plan = planQueue(targetDesignations(target, site.mode), trees.all, records, H)`. If `plan.changed`:

1. update the target row: `designations`, `tree_indices`, `clear_tree_indices` (through `designatedQueue`);
2. insert one `wood_dropped_requests` row per `plan.dropped`, `dropped_at = H`;
3. if no share is left, `completeTarget(..., 'completed', 'goal-reached')` and continue.

Then `nextWoodWork`. The takeover copy (647-693) must write the **pruned** shares. Pruning and insertion share the transaction, so a drop is recorded once.

NEW `S/modules/deposits/wood-queue.ts` holds `applyQueuePlan(tx, economy, target, plan, all)`, used by admission and `appendPoolTargets`. Previews and snapshot reads call `planQueue` but never `applyQueuePlan`. No write is allowed after terminal publication (`villageCommandResult`, service.ts 744).

### Completion: `completeStoneExtractionAt` (468)

Also select `designations` (537). Compute the plan at the lot's deadline `through`. `finished` only if the work is `done` **and** `plan.dropped` is empty; otherwise the next admission records the drop and completes.

### Commands

- `prepareWorksiteSelection` (2656): for wood, read the trees first; keep `cleared` as `depleted`. In cut mode with some trees kept, others are silently ignored. With none kept, return each tree's refusal. A whole-case cut with 0 wood: `tree-growing` with the earliest `adultAt`, else `depleted`. Contributions (2723-2760) are computed on the **pruned** shares, so a regrown tree can be ordered again in a case still queued.
- `appendPoolTargets` (`extraction-pools.ts` 187): gesture becomes `{ commandId, mode, at: Date }`. It builds `at`, `seen` and `whole`. Its "nothing changed" test (242-248) must compare pruned shares, not only lists.
- `acceptHarvestIntent` (`harvest-intents.ts` 50): optional `gestureAt`, passed by `processHarvestSubmission` (`harvest-submissions.ts` 70) from `row.createdAt`, clamped to H.
- `createWorksite` (`worksites.ts` 124, insert 184-208) and the second path `startVillageExploitation`/`prepareExploitation` (service.ts 2293, 2510): write dated shares with the request's mode.
- `harvest-cancellations.ts` `hasWork` (112): `treeWood(record, H)`; clear means any state but removed. Cancellation by `commandId` is unchanged.

## 4. Synchronization (lot B)

- `S/modules/villages/sync-v2-readers.ts`: `woodDroppedRequests` in `privateReaderComponents` (43-71), a reference query bounded to the newest 64 within 30 days (pattern: `sync-v2-receipt-readers.ts`), and a reader branch (~534). An out-of-window key returns `remove`.
- NEW `S/modules/deposits/dropped-requests.ts`: `readDroppedRequests(tx, worldId, villageId, ids?)`.
- `sync-v2-writers.integration.test.ts` (40-49): add NEW `droppedRequestSyncSource`, exported from the new module.
- Tree states need no new trigger; 070 already publishes them.

## 5. Client

### Scene (lot C)

- **Clock**: every pure function takes `at` explicitly. BVS passes `Date.now() - #serverOffsetMs` (as at 1967), made non-decreasing. Never read `Date.now()` in a pure module.
- `grove-trees.ts`: `groveSlots(feature, at)` uses `treeWood`. `GroveSlot` gains `shownGeneration`, `yaw`, `trunk`, `adultAt`, `rotsAt`. `GroveInput` gains `id`.
  - Generation 0: current formulas, bit-identical.
  - Generation >= 1: variant, stump piece and yaw from FNV-1a of `featureId:treeIndex:shownGeneration`. Position and per-slot scale never change.
  - `woodlandSignature(feature, at)` adds the non-zero shown generations and the flags "has rotten", "has young tree".
- `grove-instances.ts`: optional refs `mush`, `sapling`, `shrub`, allocated only when a flag asks. `rotten` shows puddle and stump; `sapling` and `shrub` hide the stump. `key` includes the state. `#groveWrites` must use the `instances.writes` delta, not `touched.length / 3` (BVS ~3629).
- **Puddle**: procedural piece `tronc-pourri` in `treePieceData`: a flat fan of 12 to 16 points with constant radii, along the trunk axis, half-width 0.3 to 0.4, just above ground, length from `trunk`. No halo, no collision.
- NEW `grove-stages.ts`: `id -> next deadline` map plus the minimum. Per frame: one comparison. When due, at most 4 groves per frame, first in first out. Compare absolute times; a `setTimeout` of 28 days overflows its 32-bit limit. Fed on grove build, update and disposal.
- `terrain-renderer.ts`: NEW `refreshWoodland(feature)` re-signs one unit through the existing path (~640-654) and rebuilds only if the signature changed, else `onWoodlandUnchanged`.
- After a transition: refresh the grove, reset `#resourceOverlayAt`, call NEW `onWoodStage(featureId)` if its sheet is open.
- `tree-halos.ts` and `resource-overlay.ts`: `at` in `WoodOffer`; remove the `availableAmount` gate; `state === 'standing' || 'felled'` with `available > 0` decides. Clear mode offers every state but `removed`. Beyond 8 cells the halo stays and the refusal explains.
- `grove-trunks.ts` and navigation: unchanged apart from the new argument.
- `GroveTreeRow` (BVS 186): new states, `available`, `adultAt`, `rotsAt`.

### UI (lot D)

- `PlayerPanels.tsx` (7-40, 231-365): labels for the new states, « Adulte le ... », « Pourrit le ... ». Stock from `caseWood(deposit, serverNow)`.
- `harvest-forecast.ts`: the three reasons and an optional date in `refusalText`. `ForecastLookup.tree` gains `state` and `adultAt`; `feature` uses derived wood; NEW `inBuildReach(cell)`. Forecast and receipt must produce **identical** text, since `reconcileReceipt` compares it: date without time.
- `use-harvest-tool.ts` and `App.tsx`: feed those lookups; re-render the open sheet on `onWoodStage`.
- `ExploitationPanel.tsx`: reasons (28); fix « Couper · repousse » (234) and « arrêtera la repousse » (~391, ~435).
- NEW `W/ui/dropped-requests.ts`: one sentence of the Oracle per reason, as a notification (decided on 31 December: nothing in the Grimoire).

## 6. Work lots (disjoint files)

**Lot 0, first and alone**: `C/woodland-trees.ts`, `C/woodland-trees.test.ts`, `C/villages.ts`, `C/exploitation.ts`, `C/wood-dropped-requests.ts`, `C/index.ts`, `C/sync-v2.ts`, `C/sync-v2.test.ts`, `C/sync-v2-village-state.ts` and its test if any, `S/database/migrations/096_wood_regrowth.ts`, `S/database/migrate.ts`, `S/database/schema.ts`, `S/database/reset-e2e.ts`, `scripts/command-scope-inventory.mjs`. Done when contracts build and their tests pass. API and web typecheck stay red until A to D are in: expected.

**Lot A, economy**: `S/modules/deposits/woodland.ts`, `stone-extractions.ts`, `worksites.ts`, `extraction-pools.ts`, NEW `wood-queue.ts`; `S/modules/villages/service.ts`, `harvest-intents.ts`, `harvest-submissions.ts`, `harvest-cancellations.ts`, the `legacy-commands` fixture; any other API caller of `treeWood`. Tests: `woodland.integration.test.ts`, `worksites.integration.test.ts`, NEW `S/modules/deposits/regrowth.integration.test.ts`, NEW `S/modules/deposits/regrowth-concurrency.integration.test.ts`.

**Lot B, sync, view, migration**: `S/modules/villages/sync-v2-readers.ts`, NEW `S/modules/deposits/dropped-requests.ts`. Tests: `sync-v2-writers.integration.test.ts`, NEW `S/modules/deposits/dropped-requests.integration.test.ts`, NEW `S/database/wood-regrowth-migration.integration.test.ts`, NEW `S/database/wood-regrowth-view.integration.test.ts`, `S/modules/worlds/natural-features.integration.test.ts` (flatness guard, 213-258).

**Lot C, scene**: `W/scene/grove-trees.ts`, `grove-instances.ts`, `grove-trunks.ts`, `tree-halos.ts`, `resource-overlay.ts`, `terrain-renderer.ts`, NEW `grove-stages.ts`, `BabylonVillageScene.ts`, `VillageScene.tsx`, and each one's `.test.ts`.

**Lot D, interface**: `W/ui/PlayerPanels.tsx`, `harvest-forecast.ts`, `use-harvest-tool.ts`, `ExploitationPanel.tsx`, `exploitation-navigation.ts`, `OracleJournal.tsx`, NEW `dropped-requests.ts`, `W/App.tsx`, the client's `sync-v2-session.test.ts` fixture, and their tests. It codes against `GroveTreeRow` and `onWoodStage` as named here.

**Lot E, docs and browser, after A to D**: `docs/GUIDE-DU-JOUEUR.md` (71-73, 175 say a cut tree does not regrow), `docs/architecture/economy.md` (~225-243), `docs/architecture/village-synchronization.md`, `docs/SPEC-BOIS-ARBRE-UNITE.md`, `docs/DECISIONS-MONDE.md`, `docs/DECISIONS-VILLAGE.md`, the spec's status, `tests/e2e/wood-gesture.spec.ts`. `docs/CHANGELOG-ALPHA.md` and `C/release-notes.ts` only at release: a release note's `id` must be the tag name.

Rules for all lots:

- One database test process at a time across the worktree; shared fixtures destroy each other. A, then B.
- Never use the dev database. Copy both `.env.e2e` files before any Playwright run from this worktree.
- B's view parity test runs after A, because it compares with A's folding.
- `corepack pnpm format` once, at the end.

## 7. Tests (spec §9)

| Spec test | Where |
|---|---|
| Stump, sapling, shrub, adult without writes; trunk at D+2, D+4, D+6, adult 28 d after the rot ends | `woodland-trees.test.ts`, view parity test |
| Cut refused on stump, sapling, shrub, rotten; accepted on a regrown adult; case wood reduced at D+3 | regrowth |
| Whole case exhausted and regrown over two generations: case = sum of trees | regrowth |
| Two villages on one regrown tree, barrier and observed PostgreSQL wait | regrowth-concurrency |
| Removal started before D+28, finished after, against another village's cut | regrowth-concurrency |
| Cut at the instant of rotting against a removal | regrowth-concurrency |
| Three lots debited out of order | regrowth |
| Recut at D+2; a lot leaving at D+2 and ending after D+3 is delivered whole | regrowth |
| Rotten removed; rotten, regrown, recut: totals right, nobody credited | regrowth |
| Removal waits for another village's due lot; rotten trunk with a due lot never negative | regrowth, view parity |
| View = shared function just before and after each deadline | view parity |
| Migration on an alpha copy: no adult stump, no rotten trunk | migration test on a fixture; the real copy is a release step |
| Removed place, built then demolished: no regrowth | regrowth |
| Removal refused beyond 8, cut allowed at 16 | regrowth |
| Clear queued before the migration ends, including beyond 8 cells | migration test, regrowth |
| Pointless queued removal; queued cut does not retake a regrown tree | `woodland-trees.test.ts` (`planQueue`), regrowth |
| Adult designated by the toggle: cut then removed, also if queued at delivery | regrowth |
| Client without new data: stage, halo, touch, sheet at D+28; rotten at D+3 | grove-trees, tree-halos, PlayerPanels, grove-stages tests; one Playwright pass |
| Same species from sapling to felling, and between clients | grove-trees test |
| Bounded groves redrawn per frame | grove-stages test |

Also add: `woodlandSignature` unchanged for generation 0 (before/after snapshot); a drop recorded once over two admissions; a preview writes nothing; the flatness guard still passes.

**Deferred to tranche B**: the four « Détruire » tests (circle and sweep; cancel before 10 s and independent refusals; shrub received as adult; 65 groves and nearly full queue) and « Nombre borné d'emplacements examinés par échantillon de balayage ».

For the PR: `EXPLAIN` of the view before/after, migration time on the alpha copy, and the browser measures of AGENTS.md on a dense forest with a simultaneous stage change.

## 8. Ambiguities and code contradictions

Recommended readings, technical:

1. **Snapshot beside the date**: extends the spec (finding 1).
2. **"Dans la portée de construction"** is measured from the case cell; the server has no per-tree cell to use.
3. **Legacy mark**: pending targets only; finished ones are never read.
4. **§2.4 (refusal says it grows) and §3 ("ignorés")**: a mixed cut gesture ignores them silently; a gesture with nothing else gets the explained refusal. The touch message without an order stays in tranche B.
5. **Rotten trunk removed by another village before our admission**: the queued cut ends without a Grimoire line, because the rest is no longer stored. Accepted loss.
6. **Held shrub**: a tree past D+28 under removal or awaiting a debit is shown as a shrub.
7. **Cancelled or paused pool**: a drop is recorded at the next admission, not at the exact deadline.
8. **View clock and completion**: during a completion the view reads at H, trees at the lot's deadline. Only the tree-level plan decides `finished`.

**Gameplay decisions for the product owner** (default applied if unanswered):

- **Removing a rotten trunk**: marked « proposé » in §2.6. Default: allowed.
- **Clear order on a wood-bearing tree that was exhausted, then regrew before its removal**: the literal text says cut again, then remove. Default: literal. The alternative is to drop it like a grown shrub.
- **Grimoire**: wording, and how long dropped requests stay (default 30 days, 64 lines).
- **Puddle look**: at the browser review, as the spec says.
- **Tabs left open across the delivery**: the old schema refuses the new tree fields (`additionalProperties: false`), so an old tab may stop updating or loop on resync. Default: announce a reload. A release signal would be a separate small change.

## 9. Not verified

- The view's plan and cost, the migration's duration, and that the SQL above runs.
- Real behaviour of an old tab; whether response serialization strips unlisted fields.
- That `withinBuildReach` over `readRangeFootprints` equals construction's own set (check in lot A).
- That case = sum of trees holds for every alpha row today (check on the copy before delivery).
- The exact names of a few test files not opened: the `sync-v2-village-state` test, `sync-v2-session.test.ts`, the `legacy-commands` fixture.
- The load test (`apps/load-test/src/actions.ts` ~200) picks groves by `deposit.availableAmount`; it still works but will not see client-derived regrowth.


---

# Adversarial review of the tranche A plan

Read-only, at b82be81. No test, database command or measurement was run. Paths are relative to the repository root; `S/` = `apps/api/src/`, `C/` = `packages/contracts/src/`, `W/` = `apps/world-web/src/`.

**Verdict:** the accounting, the view/function parity and the lock order hold as designed. Fourteen corrections follow; none is a blocker for the design, but two (1 and 2) must be fixed before any lot starts.

## Corrections

**1. Medium-high: the dropped-requests sync bounds are wrong.**
- Evidence:
  - The plan gives both change arrays `maxItems: 64`, but a delta carries every journal key since the client's cursor, not the snapshot window. `visitors` uses 1024 (`C/sync-v2.ts:350-356`).
  - The reader throws above its bound (`S/modules/villages/sync-v2-readers.ts:535`).
  - One admission can drop far more than 64 trees: up to 64 targets (`S/modules/deposits/worksites.ts:463`) times the trees of each case. A stopped pool restarted after 28 days with clear shares on stumps does exactly this.
  - A row that ages out of the window is never removed from the client, because nothing is written (same limit as receipts, `S/modules/villages/sync-v2-receipt-readers.ts:14-16`).
- Change:
  - Use `maxItems: 1024` for `upsert` and `remove`, with the same guard in the reader.
  - Keep 64 and 30 days only in the reference query and in `villageStateFromSyncV2` (filter on `observedAt`, sort by `droppedAt` descending, slice 64).
  - Better: one row per (case, gesture, reason) with `tree_indices integer[]`, which bounds a single admission to about 64 rows. The Grimoire is already one page per case.

**2. High (operational): the database tests would probably run on the neighbouring checkout's test database.**
- Evidence: the worktree has no `.env.test`, only `.env.test.example` at the root and `apps/api/.env.e2e`. The main checkout has `.env.test`. I listed names only, not contents.
- Change:
  - Give the worktree its own `*_test` database and its own `.env.test`.
  - Rewrite the rule as "one database test process at a time across both checkouts", not "across the worktree".
  - `apps/world-web/.env.e2e` is also missing here.

**3. Medium: six test files that the contract change breaks belong to no lot.**
- Evidence: these files use `felledAt`/`stumpRemoved` tree literals or the changed signatures:
  - `S/database/woodland-conversion.integration.test.ts`
  - `S/database/woodland-trees.integration.test.ts`
  - `S/modules/villages/construction.integration.test.ts`
  - `S/modules/villages/presentation-layers.integration.test.ts`
  - `S/modules/villages/hud-workforce.integration.test.ts`
  - `S/modules/worlds/rc1-trunk-navigation.integration.test.ts`
- Change: assign the two `S/database/` files to lot B and the other four to lot A.

**4. Medium: §8.2 states something false and hides a gameplay choice.**
- Evidence: the server does have per-tree positions for RC1 groves:
  - `S/database/migrations/069_woodland_stump_navigation.ts:32-36` reads `artifact->'forest'->'trees'->(tree_index)`;
  - `S/modules/villages/construction.ts:388-396` and `S/modules/onboarding/rc1-resources.ts:122-123` use `forest.trees[i]`.
- An RC1 case holds several occupancy cells (`rc1-resources.ts:208-221`), so a tree can be nearer or farther than its case cell. I did not measure by how much.
- Change:
  - Move "8 cells measured from the case cell" to the decisions for Tristan, as proposed.
  - Or measure per tree for RC1 groves.
  - Either way, the client's `inBuildReach(cell)` must use the same reference.

**5. Medium: `adultAt` is lost on the way to the receipt, which breaks "forecast text = receipt text".**
- Evidence: `S/modules/villages/harvest-intents.ts:158-164` and `S/modules/villages/service.ts:2389-2395` copy only `key`, `reason` and `treeIndex`.
- A tree under `hold` has no `adultAt` (plan §1), so its text is undefined.
- Change:
  - Copy `adultAt` in both mappings.
  - Define the wording of `tree-growing` without a date, identical in forecast and receipt.

**6. Low-medium: shares written by the old code after the migration lack `at` and `seen`.**
- Evidence: the migration rewrites only rows that exist when it runs; `S/modules/deposits/extraction-pools.ts:222-226` and `worksites.ts:184-208` write shares without them. The plan types `at` as mandatory.
- Change:
  - Make `planQueue` and `targetDesignations` accept a share without `at`.
  - State which right it gets; I recommend non-legacy with all trees treated as "crop 0 with wood".
  - Make the null-designations fallback non-legacy too: after 096 no pending wood target has null shares, so `legacy` there only widens the old 16-cell right to a future bug.
- Not verified: whether the alpha deploy stops the old API during the migration.

**7. Low-medium: every `UPDATE` of `woodland_trees` must fix `worked_at` first.**
- Evidence: the fallback is `updated_at`, and `updated_at` moves on reservation (`S/modules/deposits/woodland.ts:258`) and on debit (`:305`). The plan fixes it only on the "felled" path.
- Change: set `worked_at = coalesce(worked_at, updated_at)` in the removal-departure bump and the regrown path as well. Write the write-off as `least(coalesce(worked_at, updated_at) + interval '120 hours', through)`.

**8. Low: three other callers of `nextWoodWork` need a plan and must handle `access`.**
- Evidence:
  - the direct path in `S/modules/deposits/stone-extractions.ts:376-386` (used by `legacy-commands.fixture.ts:266`);
  - `S/modules/villages/service.ts:2417-2427`;
  - completion at `stone-extractions.ts:546-560`.
- Change:
  - Give them a synthetic plan `{ cut: designated, remove: [] }`.
  - Give `nextRemoval` a predicate, so that a first tree without removal right does not hide a removable legacy tree behind it and loop on the 60 s wake (`worksites.ts:594-595`).
- Optional simplification: call `reserveWoodLot` before the insert at `stone-extractions.ts:413`; `exceptExtraction` then disappears.

**9. Low: say what the server-side fold does with a due, undebited removal.**
- Evidence: `clearWhenBare` (`woodland.ts:347-351`) reads raw rows today. The plan folds on the server and says the wire shows such a tree as removed.
- Change: on the server the fold gives `hold: 'removal'` and keeps `stumpRemoved` as stored. Otherwise another village's transaction clears the case before the owner's debit.

**10. Low: `readWoodlandTrees(at)` must bind `at`, not read the `arbestra.economy_through` setting.**
- Evidence: completion runs at the lot's deadline while the setting holds H (`S/modules/villages/reconcile-economy.ts:271`, `:432-437`).
- Change: state it in the plan. Also compute `seen` at `gestureAt` only if the row was not written since; otherwise at H. A submission can wait through eight retries (`S/modules/villages/harvest-submissions.ts:13`, `:96-100`).

**11. Low: a regrown tree still listed as "done" in a pending target gets no halo.**
- Evidence: `W/scene/tree-halos.ts:51-53` needs `queued === null`; a stopped pool is never admitted (`worksites.ts:358`), so never pruned.
- Change: add it to §8 as a known limit of the "client without new data" test, or prune on every target rewrite.

**12. Low: AGENTS.md obligations missing from the plan.**
- The `grove-stages` map keeps data between frames. It needs a test that a disposed grove's entry is released, and a heap figure.
- `db:check-plans` should run on the alpha copy: the prepared statements `deposit` (`stone-extractions.ts:121`) and `worksite-targets` (`worksites.ts:417`) read the view.
- Removing the gate at `tree-halos.ts:49` makes exhausted groves run `groveSlots` every 700 ms (`W/scene/BabylonVillageScene.ts:2938-2951`), with one `Date.parse` per touched tree. Measure it, or carry numeric times.

**13. Low: spec §2.9 ("le refus désigne l'arbre en cause") is not addressed.**
- Evidence: construction answers a generic `TERRAIN_NOT_BUILDABLE` (`S/modules/villages/construction.ts:413-415`).
- Change: declare it out of tranche A explicitly. §3 does not list it.

**14. Low: the neighbouring branch touches files of lots 0, D and E.**
- Evidence: `git diff --stat b82be81 feat/depart-au-reveil` lists `C/sync-v2-village-state.ts`, `C/villages.ts`, `C/index.ts`, `W/ui/PlayerPanels.tsx`, `W/ui/visitors.ts` and `docs/GUIDE-DU-JOUEUR.md`.
- Change: expect small conflicts and shifted line numbers; rebase lot 0 first once that branch merges.

## Checked and found sound

- **Accounting.**
  - The stored invariant "case = sum of rows + 500 per untouched tree" survives the regrown reservation, the write-off and `removeSpawnTrees` (`rc1-resources.ts:184-236`).
  - The table constraints stay satisfied (`017_woodland_cutting.ts:18`, `064_woodland_trees.ts:16-25`).
  - No path releases a reservation without a debit: the only writers of extractions are `stone-extractions.ts:414`, `:624` and `woodland.ts:337`.
- **View versus function.**
  - The 72, 120, 672 and 792 hour bounds are inclusive on both sides.
  - The 72 h prefilter never excludes a qualifying tree.
  - Rotten plus due lot, held shrub and removed tree give the same figure on both sides.
  - The union branch keeps a single FROM item.
  - `woodland_pending_cuts` (`017:34`) serves the lateral.
- **Locks.**
  - Case locks are held at admission, completion and append (`reconcile-economy.ts:244-314`; `harvest-intents.ts:60-67`).
  - No new lock order appears.
  - A second village whose H is earlier than the first's write is handled by the "negative age is a stump" rule.
- **Plan findings 2 to 8** and the quoted line numbers match the code.
- **Removal right.** `readRangeFootprints` (`stone-extractions.ts:45-59`) has the same filter as construction's reach (`construction.ts:231-241`). The plan's open check is closed.
- **Migration.**
  - No 096-099 migration exists in any of the 129 local and remote refs.
  - `tree_indices` and `clear_tree_indices` are `integer[]` (064:28, 068:17), so the migration's `to_jsonb` and `cardinality` are valid.
  - The 069 trigger does not fire on the `worked_at` update.
- **Sync.** Tree rows publish through 070, and targets through 053 (`053_game_sync_private_writers.ts:29`).

## Not verified

- That the SQL runs, its plans and its duration.
- How the journal reader chunks keys above 1024.
- The contents of the `.env` files.
- The client files `harvest-forecast.ts` (`reconcileReceipt`), `PlayerPanels.tsx`, `visitors.ts` and `OracleJournal.tsx`.
- The flatness guard test.
- The geometry of RC1 groups.
- How an old tab behaves.
- Whether a grove rebuild fits the 100 ms frame budget.
