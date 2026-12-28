import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type KyselyPlugin } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../database/connection.js';
import { migrateToLatest } from '../database/migrate.js';
import type { Database } from '../database/schema.js';
import { testDatabaseUrl } from '../database/test-environment.js';
import { SCHEDULED_TASKS_CHANNEL, SyncV2Wakeups, type WorkBell } from '../modules/villages/sync-v2-wakeups.js';
import { nextTaskDelay, startScheduledTaskWorker } from './scheduled-tasks.js';

// The scheduler sleeps until rung or until the next deadline. Private schema,
// as in the pass tests, with the real functions of migration 089 as triggers.

const url = testDatabaseUrl(),
  target = new URL(url);
if (target.hostname !== '127.0.0.1' || !/^\/arbestra(_\d+)?_test$/.test(target.pathname))
  throw Error('Unexpected scheduler test database');
const root = createDatabase(url),
  schema = 'scheduler_bell_' + randomUUID().replaceAll('-', ''),
  hub = new SyncV2Wakeups(url);
let db: Kysely<Database>,
  statements = 0;
const counter: KyselyPlugin = {
  transformQuery: ({ node }) => {
    statements++;
    return node;
  },
  transformResult: async ({ result }) => result,
};
beforeAll(async () => {
  await migrateToLatest(url);
  const table = sql.id(schema, 'scheduled_tasks');
  await sql`create schema ${sql.id(schema)}`.execute(root);
  await sql`create table ${table} (like public.scheduled_tasks including all)`.execute(root);
  await sql`create trigger ring_insert after insert on ${table} referencing new table as inserted
    for each statement execute function public.ring_inserted_tasks()`.execute(root);
  await sql`create trigger ring_moved after update of due_at on ${table} for each row
    when (new.completed_at is null and new.due_at is distinct from old.due_at)
    execute function public.ring_moved_task()`.execute(root);
  db = root.withSchema(schema);
  await hub.start();
  expect(hub.observation.connected).toBe(true);
}, 120_000);
beforeEach(async () => {
  await db.deleteFrom('scheduledTasks').execute();
});
afterAll(async () => {
  await hub.close();
  await sql`drop schema ${sql.id(schema)} cascade`.execute(root);
  await root.destroy();
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms: number) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw Error('condition timeout');
    await pause(5);
  }
}
const add = (at: Date, on: Kysely<Database> = db) =>
  on
    .insertInto('scheduledTasks')
    .values({
      worldId: randomUUID(),
      taskType: 'bell',
      subjectId: randomUUID(),
      payload: {},
      dueAt: at,
      availableAt: at,
      attempts: 0,
      lastError: null,
      completedAt: null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
/** A bell rung by hand; `connected` may be cut. */
function handBell() {
  const rings = new Set<(payload: string | undefined) => void>();
  return {
    connected: true,
    listen(ring: (payload: string | undefined) => void) {
      rings.add(ring);
      return () => void rings.delete(ring);
    },
    ring: (payload?: string) => rings.forEach((ring) => ring(payload)),
    listeners: () => rings.size,
  };
}
function worker(bell: WorkBell, pollMs: number, on: Kysely<Database> = db) {
  const taken: number[] = [],
    errors: unknown[] = [];
  const stop = startScheduledTaskWorker(
    on.withPlugin(counter),
    { bell: async () => void taken.push(Date.now()) },
    pollMs,
    (error) => errors.push(error),
    undefined,
    { bell },
  );
  return { taken, errors, stop };
}

it('asks nothing while it waits for a known deadline, then takes the task on time', async () => {
  const due = Date.now() + 1_500;
  await add(new Date(due));
  statements = 0;
  // Polling at 20 ms, three passes would send several hundred statements.
  const { taken, errors, stop } = worker(handBell(), 20);
  try {
    await pause(1_000);
    expect(statements).toBe(3);
    expect(taken).toHaveLength(0);
    await until(() => taken.length === 1, 3_000);
    expect(taken[0]! - due).toBeGreaterThanOrEqual(-50);
    expect(taken[0]! - due).toBeLessThan(400);
    expect(errors).toEqual([]);
  } finally {
    await stop();
  }
});

it('reads the next deadline without writing, leaving out the tasks of the other passes', async () => {
  const first = await add(new Date(0));
  await db.transaction().execute(async (tx) => {
    expect(await nextTaskDelay(tx)).toBeLessThan(0);
    // A row lock would have given this transaction an identifier, hence a write to the journal.
    const { rows } = await sql<{ xid: string | null }>`select pg_current_xact_id_if_assigned()::text as xid`.execute(
      tx,
    );
    expect(rows[0]!.xid).toBeNull();
  });
  expect(await nextTaskDelay(db, new Set([first.id]))).toBeNull();
  await add(new Date(Date.now() + 60_000));
  expect(await nextTaskDelay(db, new Set([first.id]))).toBeGreaterThan(50_000);
});

it('keeps two passes quiet while the third handles a long task', async () => {
  await add(new Date(0));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let entered = false;
  const stop = startScheduledTaskWorker(
    db.withPlugin(counter),
    {
      bell: async () => {
        entered = true;
        await gate;
      },
    },
    20,
    () => undefined,
    undefined,
    { bell: handBell() },
  );
  try {
    await until(() => entered, 2_000);
    // The other passes may have met the task before it was known as taken: one short sleep.
    await pause(200);
    statements = 0;
    await pause(600);
    expect(statements).toBe(0);
  } finally {
    release();
    await stop();
  }
});

it('sleeps one interval, without looping, when another process holds the due task', async () => {
  const { id } = await add(new Date(0));
  await db.transaction().execute(async (tx) => {
    await tx.selectFrom('scheduledTasks').select('id').where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
    statements = 0;
    const { taken, stop } = worker(handBell(), 200);
    try {
      await pause(1_000);
      expect(taken).toHaveLength(0);
      // Three passes, five looks at most each, of two or three statements.
      expect(statements).toBeLessThan(60);
      expect(statements).toBeGreaterThan(0);
    } finally {
      await stop();
    }
  });
});

it('takes a task as soon as its transaction commits, on the real signal; a rollback stays silent', async () => {
  const { taken, stop } = worker(hub.bell(SCHEDULED_TASKS_CHANNEL), 60_000);
  try {
    await pause(200);
    const before = hub.observation.notifications;
    statements = 0;
    await expect(
      db.transaction().execute(async (tx) => {
        await add(new Date(0), tx);
        throw Error('undone');
      }),
    ).rejects.toThrow('undone');
    await pause(200);
    expect(statements).toBe(0);
    const at = Date.now();
    await add(new Date(0));
    await until(() => taken.length === 1, 2_000);
    expect(taken[0]! - at).toBeLessThan(1_000);
    expect(hub.observation.notifications).toBe(before);
  } finally {
    await stop();
  }
});

it('rings with the earliest instant of an insertion and for a moved deadline, not for a reschedule', async () => {
  const heard: Array<string | undefined> = [],
    off = hub.bell(SCHEDULED_TASKS_CHANNEL).listen((payload) => heard.push(payload));
  try {
    const at = Date.now() + 3_600_000,
      { id } = await add(new Date(at));
    await until(() => heard.length === 1, 2_000);
    await db
      .updateTable('scheduledTasks')
      .set({ availableAt: new Date(at + 5) })
      .where('id', '=', id)
      .execute();
    await db
      .updateTable('scheduledTasks')
      .set({ dueAt: new Date(at + 9) })
      .where('id', '=', id)
      .execute();
    await until(() => heard.length === 2, 2_000);
    await db
      .updateTable('scheduledTasks')
      .set({ dueAt: new Date(at), completedAt: new Date() })
      .where('id', '=', id)
      .execute();
    await pause(150);
    expect(heard).toEqual([String(at), String(at + 9)]);
  } finally {
    off();
  }
});

it('never loses a ring that arrives during a look', async () => {
  const bell = handBell();
  let first = true;
  const during: KyselyPlugin = {
    transformQuery: ({ node }) => node,
    // The look has read "nothing"; the task commits and rings before the pass sleeps.
    transformResult: async ({ result }) => {
      if (first) {
        first = false;
        await add(new Date(0));
        bell.ring('0');
      }
      return result;
    },
  };
  const taken: number[] = [];
  const started = Date.now();
  const stop = startScheduledTaskWorker(
    db.withPlugin(during),
    { bell: async () => void taken.push(Date.now()) },
    60_000,
    () => undefined,
    undefined,
    { passes: 1, bell },
  );
  try {
    await until(() => taken.length === 1, 3_000);
    expect(taken[0]! - started).toBeLessThan(2_000);
  } finally {
    await stop();
  }
  expect(bell.listeners()).toBe(0);
});

it('looks at its short interval while nobody can ring', async () => {
  const bell = handBell();
  bell.connected = false;
  const { taken, stop } = worker(bell, 50);
  try {
    await pause(150);
    await add(new Date(0));
    await until(() => taken.length === 1, 1_500);
  } finally {
    await stop();
  }
});

it('finds a task whose ring was lost at the safety look', async () => {
  const { taken, stop } = worker(handBell(), 60_000);
  try {
    await pause(200);
    await add(new Date(0));
    await until(() => taken.length === 1, 7_000);
  } finally {
    await stop();
  }
}, 15_000);
