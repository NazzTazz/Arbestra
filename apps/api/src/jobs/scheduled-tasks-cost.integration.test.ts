import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createDatabase } from '../database/connection.js';
import { migrateToLatest } from '../database/migrate.js';
import { resetE2eState } from '../database/reset-e2e.js';
import { DEVELOPMENT_CELLS, DEVELOPMENT_IDS } from '../database/seed.js';
import { testDatabaseUrl } from '../database/test-environment.js';
import { processNextScheduledTask } from './scheduled-tasks.js';
import { scheduledTaskHandlers } from './task-handlers.js';

// What one scheduled task costs PostgreSQL, statement by statement, transaction
// control included. A ceiling that has to rise is a question to ask, not a
// number to update: every task of every village pays it.

const url = testDatabaseUrl(),
  db = createDatabase(url),
  worldId = DEVELOPMENT_IDS.world,
  villageId = DEVELOPMENT_IDS.village;
beforeAll(async () => {
  await migrateToLatest(url);
});
beforeEach(async () => {
  await resetE2eState(url);
  await db.deleteFrom('scheduledTasks').execute();
});
afterAll(async () => {
  await resetE2eState(url);
  await db.destroy();
});

const past = () => new Date(Date.now() - 5_000);
/** Oldest task of the database, so that the next pass takes it. */
const notify = (taskType: string, subjectId: string) =>
  db
    .insertInto('scheduledTasks')
    .values({
      worldId,
      taskType,
      subjectId,
      payload: {},
      dueAt: new Date(0),
      availableAt: new Date(0),
      attempts: 0,
      lastError: null,
      completedAt: null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();

async function building(type: string, values: { status: 'completed' | 'under-construction'; due?: Date }) {
  const { id } = await db
    .insertInto('buildings')
    .values({
      worldId,
      villageId,
      buildingType: type,
      level: 1,
      targetLevel: null,
      status: values.status,
      constructionStartedAt: values.due ? new Date(values.due.getTime() - 1_000) : null,
      constructionCompletesAt: values.due ?? null,
      completedAt: values.status === 'completed' ? past() : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('worldCellOccupancies')
    .values({ ...DEVELOPMENT_CELLS.garden, worldId, buildingId: id, featureId: null, role: 'anchor' })
    .execute();
  return id;
}

/** Runs the next task and returns every statement it sent. */
async function statements(taskId: string) {
  const query = vi.spyOn(pg.Client.prototype, 'query');
  try {
    expect(await processNextScheduledTask(db, scheduledTaskHandlers)).toEqual({ taskId, outcome: 'completed' });
    return query.mock.calls.map(([text]) => (typeof text === 'string' ? text : (text as { text: string }).text));
  } finally {
    query.mockRestore();
  }
}

/** Runs `run` while another transaction holds the village row. */
async function withVillageHeld<T>(run: () => Promise<T>): Promise<T> {
  return db.transaction().execute(async (tx) => {
    await tx.selectFrom('villages').select('id').where('id', '=', villageId).forUpdate().executeTakeFirstOrThrow();
    return run();
  });
}

it('acknowledges a construction already settled in seven statements, without waiting for the village', async () => {
  const task = await notify('building.complete', await building('dwelling', { status: 'completed' }));
  const sent = await withVillageHeld(() => statements(task.id));
  expect(sent.length).toBeLessThanOrEqual(7);
  expect(sent.join('\n')).not.toMatch(/from "villages".*for (no key )?update/);
});

it('acknowledges the other notifications that nothing is due for in the same way', async () => {
  // No arrival is planned; no lot, exchange, expansion, offer nor delivery has this identity.
  await db.updateTable('villagePopulations').set({ nextArrivalAt: null }).where('villageId', '=', villageId).execute();
  for (const [type, subject] of [
    ['population.arrive', villageId],
    ['processing.complete', randomUUID()],
    ['market.deliver', randomUUID()],
    ['building-expansion.complete', randomUUID()],
    ['trade.wake', randomUUID()],
  ] as const) {
    if (!(type in scheduledTaskHandlers)) throw Error(`Unknown task type ${type}`);
    const task = await notify(type, subject);
    const sent = await withVillageHeld(() => statements(task.id));
    expect(sent.length, type).toBeLessThanOrEqual(8);
  }
});

it('completes a due construction within its ceiling', async () => {
  const id = await building('dwelling', { status: 'under-construction', due: past() });
  const task = await notify('building.complete', id);
  const sent = await statements(task.id);
  expect(await db.selectFrom('buildings').select('status').where('id', '=', id).executeTakeFirstOrThrow()).toEqual({
    status: 'completed',
  });
  expect(sent.length, sent.join('\n')).toBeLessThanOrEqual(28);
});

it('still runs the science admission for a university settled by another transaction', async () => {
  const task = await notify('building.complete', await building('university', { status: 'completed' }));
  await statements(task.id);
  const science = await db
    .selectFrom('playerScience')
    .select('observationsSince')
    .where('worldId', '=', worldId)
    .execute();
  expect(science.some((row) => row.observationsSince !== null)).toBe(true);
});

it('reads one instant for the economy: the setting and the returned date are the same', async () => {
  const { beginVillageEconomy } = await import('../modules/villages/reconcile-economy.js');
  await db.transaction().execute(async (tx) => {
    const economy = await beginVillageEconomy(tx, worldId, villageId);
    const { rows } = await sql<{ at: string }>`select current_setting('arbestra.economy_through') as at`.execute(tx);
    expect(rows[0]!.at).toBe(economy.through.toISOString());
  });
});

it('writes the cohorts once per instant, and keeps those named by a workshop team', async () => {
  const { materializeCohorts } = await import('../modules/population/work.js');
  await db.transaction().execute(async (tx) => {
    await tx.selectFrom('villages').select('id').where('id', '=', villageId).forUpdate().execute();
    const at = new Date(Date.now() + 60_000);
    const first = await materializeCohorts(tx, worldId, villageId, at);
    expect(first.length).toBeGreaterThan(0);
    const query = vi.spyOn(pg.Client.prototype, 'query');
    try {
      expect(await materializeCohorts(tx, worldId, villageId, at)).toEqual(first);
      // The locked rows and the named teams; no write, no home.
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      query.mockRestore();
    }
  });
});
