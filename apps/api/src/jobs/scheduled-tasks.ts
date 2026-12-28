import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';

import type { Database, ScheduledTasksTable } from '../database/schema.js';
import { isLockTimeout } from '../errors.js';
import type { WorkBell } from '../modules/villages/sync-v2-wakeups.js';
import { spatialSavepoint, withSpatialRetry } from '../modules/worlds/spatial-locks.js';
import { DevTimingTrace, withDevTiming } from '../modules/operations/dev-timing.js';
import { slowTaskLine, type SlowTaskOutcome, type SlowTaskSink } from '../modules/operations/scheduler-timing.js';

export type ScheduledTask = Selectable<ScheduledTasksTable>;
export type ScheduledTaskHandler = (transaction: Transaction<Database>, task: ScheduledTask) => Promise<void>;
export type ScheduledTaskHandlers = Readonly<Record<string, ScheduledTaskHandler>>;

/**
 * Lock wait bound of a task (R1, docs/VERROUS-2026-11-04.md §11.2): a task
 * that meets a village or a zone held by a command gives way instead of
 * holding its pass and its connection. A handler may set its own afterwards.
 */
export const TASK_LOCK_TIMEOUT_MS = 1_500;
/** Retry of a task that gave way: fixed and short, neither an attempt nor an
 * error. Its state decides what is due, and the command holding the village
 * reconciles that village meanwhile. */
export const TASK_BUSY_RETRY_MS = 1_000;
/** Concurrent passes of the worker; `SKIP LOCKED` gives each its own task. */
export const SCHEDULER_PASSES = 3;
/** Longest sleep of a pass with a bell: a lost ring delays a task by this much
 * at most. Well under the 30 s after which supervision reports the worker. */
export const SCHEDULER_SAFETY_MS = 5_000;

export interface ProcessScheduledTaskResult {
  taskId: string;
  outcome: 'completed' | 'retry-scheduled' | 'busy-rescheduled';
}

export type ScheduledWorkerObservation =
  | { kind: 'poll' | 'idle' | 'error' | 'stopped' }
  | { kind: 'processed'; outcome: ProcessScheduledTaskResult['outcome'] };
type Observer = (event: ScheduledWorkerObservation) => void;
function observe(observer: Observer | undefined, event: ScheduledWorkerObservation): void {
  try {
    observer?.(event);
  } catch {
    /* Monitoring must never change task handling. */
  }
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2_000);
}

export async function processNextScheduledTask(
  db: Kysely<Database>,
  handlers: ScheduledTaskHandlers,
  retryDelayMs = 1_000,
  onSlowTask?: SlowTaskSink,
  /** Tasks this process is handling: the one taken here stays in it until its transaction ends. */
  inProgress?: Set<string>,
): Promise<ProcessScheduledTaskResult | null> {
  let taken: string | undefined;
  const took = (task: ScheduledTask) => {
    taken = task.id;
    inProgress?.add(task.id);
  };
  try {
    return onSlowTask
      ? await processTimed(db, handlers, retryDelayMs, onSlowTask, took)
      : await processInTransaction(db, handlers, retryDelayMs, took);
  } catch (error) {
    // A lock wait can also time out at COMMIT: the deferred V2 publication
    // (game_sync_assert_published, 053) updates the stream rows there, after
    // the handler's savepoint. The whole transaction rolled back; a task was
    // taken, so it gives way like a handler that met a held village.
    if (!taken || !isLockTimeout(error)) throw error;
    await rescheduleBusy(db, taken);
    return { taskId: taken, outcome: 'busy-rescheduled' };
  } finally {
    if (taken) inProgress?.delete(taken);
  }
}

/** The same, timed with the request diagnostics' phases (dev-timing): a task
 * slower than SLOW_TASK_THRESHOLD_MS reports one line. Observation only: the
 * trace never reruns a read (`profiling` off) and nothing is written below
 * the threshold. */
async function processTimed(
  db: Kysely<Database>,
  handlers: ScheduledTaskHandlers,
  retryDelayMs: number,
  onSlowTask: SlowTaskSink,
  took: (task: ScheduledTask) => void,
): Promise<ProcessScheduledTaskResult | null> {
  const trace = new DevTimingTrace();
  trace.profiling = false;
  const started = trace.now();
  let taken: ScheduledTask | undefined,
    takenAt = 0,
    takenAtMs = 0;
  const report = (outcome: SlowTaskOutcome) => {
    const ended = trace.now();
    trace.closed = true;
    if (!taken) return;
    try {
      const line = slowTaskLine(taken, outcome, trace, { started, taken: takenAt, ended, takenAtMs });
      if (line) onSlowTask(line);
    } catch {
      /* Monitoring must never change task handling. */
    }
  };
  try {
    const result = await withDevTiming(trace, () =>
      processInTransaction(db, handlers, retryDelayMs, (task) => {
        took(task);
        taken = task;
        takenAt = trace.now();
        takenAtMs = Date.now();
      }),
    );
    if (result) report(result.outcome);
    return result;
  } catch (error) {
    // As above: a lock wait timed out at COMMIT gives way.
    if (!taken || !isLockTimeout(error)) {
      report('failed');
      throw error;
    }
    report('busy-rescheduled');
    await rescheduleBusy(db, taken.id);
    return { taskId: taken.id, outcome: 'busy-rescheduled' };
  }
}

/** Short and separate: the task row only, skipped if another pass took it
 * meanwhile or it was completed. Never an attempt nor an error. */
async function rescheduleBusy(db: Kysely<Database>, taskId: string): Promise<void> {
  await db.transaction().execute(async (tx) => {
    await sql`select set_config('lock_timeout', ${`${TASK_LOCK_TIMEOUT_MS}ms`}, true)`.execute(tx);
    await tx
      .updateTable('scheduledTasks')
      .set({ availableAt: sql`statement_timestamp() + (${TASK_BUSY_RETRY_MS} * interval '1 millisecond')` })
      .where('id', '=', (eb) =>
        eb
          .selectFrom('scheduledTasks')
          .select('id')
          .where('id', '=', taskId)
          .where('completedAt', 'is', null)
          .forUpdate()
          .skipLocked(),
      )
      .execute();
  });
}

function processInTransaction(
  db: Kysely<Database>,
  handlers: ScheduledTaskHandlers,
  retryDelayMs: number,
  took: (task: ScheduledTask) => void,
): Promise<ProcessScheduledTaskResult | null> {
  return db.transaction().execute(async (transaction) => {
    const task = await transaction
      .selectFrom('scheduledTasks')
      .selectAll()
      // Bounds the waits of the handler below; this statement itself never waits.
      .select(sql`set_config('lock_timeout', ${`${TASK_LOCK_TIMEOUT_MS}ms`}, true)`.as('lockTimeout'))
      .where('completedAt', 'is', null)
      .where('dueAt', '<=', sql<Date>`transaction_timestamp()`)
      .where('availableAt', '<=', sql<Date>`transaction_timestamp()`)
      .orderBy('availableAt')
      .orderBy('id')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();

    if (!task) return null;
    took(task);

    const handler = handlers[task.taskType];
    // A handler that finds a trip outside its zones is rolled back to the
    // savepoint and replayed once with them, still under the task row; a
    // second miss is an ordinary failure, rescheduled below.
    const restoreSpatial = spatialSavepoint(transaction);
    try {
      await withSpatialRetry(async () => {
        await sql`savepoint scheduled_task_handler`.execute(transaction);
        try {
          if (!handler) throw new Error(`No handler registered for scheduled task type: ${task.taskType}`);
          await handler(transaction, task);
          await sql`release savepoint scheduled_task_handler`.execute(transaction);
        } catch (error) {
          await sql`rollback to savepoint scheduled_task_handler`.execute(transaction);
          // PostgreSQL released the zones taken by the handler: so does the cache.
          restoreSpatial();
          await sql`release savepoint scheduled_task_handler`.execute(transaction);
          throw error;
        }
      });
    } catch (error) {
      // A held lock is not a failure: no attempt, no error, no backoff (the
      // savepoint released whatever the handler had taken).
      if (isLockTimeout(error)) {
        await transaction
          .updateTable('scheduledTasks')
          .set({ availableAt: sql`statement_timestamp() + (${TASK_BUSY_RETRY_MS} * interval '1 millisecond')` })
          .where('id', '=', task.id)
          .executeTakeFirstOrThrow();
        return { taskId: task.id, outcome: 'busy-rescheduled' };
      }
      // An expensive failure must leave a real cooldown after it finishes.
      // Persistent failures back off up to five minutes; their intentions and
      // original deadlines stay intact, and healthy tasks remain eligible.
      const delayMs = Math.min(300_000, retryDelayMs * 2 ** Math.min(task.attempts, 20));
      await transaction
        .updateTable('scheduledTasks')
        .set({
          attempts: sql`attempts + 1`,
          lastError: errorMessage(error),
          availableAt: sql`statement_timestamp() + (${delayMs} * interval '1 millisecond')`,
        })
        .where('id', '=', task.id)
        .executeTakeFirstOrThrow();
      return { taskId: task.id, outcome: 'retry-scheduled' };
    }

    await transaction
      .updateTable('scheduledTasks')
      .set({ completedAt: sql`transaction_timestamp()`, lastError: null })
      .where('id', '=', task.id)
      .where('completedAt', 'is', null)
      .executeTakeFirstOrThrow();

    return { taskId: task.id, outcome: 'completed' };
  });
}

/**
 * Milliseconds before the next open task may be taken (zero or less: now), or
 * `null` without any. A plain read: a row lock would write to the journal each
 * time. `inProgress` names the tasks of the other passes: each finalises or
 * reschedules its own, then reads the next deadline itself. A task that another
 * process holds looks due; taking it finds nothing, and the pass sleeps.
 */
export async function nextTaskDelay(
  db: Kysely<Database>,
  inProgress: ReadonlySet<string> = new Set(),
): Promise<number | null> {
  const row = await db
    .selectFrom('scheduledTasks')
    .select(
      sql<string>`extract(epoch from greatest(due_at, available_at) - statement_timestamp()) * 1000`.as('delayMs'),
    )
    .where('completedAt', 'is', null)
    .$if(inProgress.size > 0, (q) => q.where('id', 'not in', [...inProgress]))
    .orderBy('availableAt')
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  return row ? Number(row.delayMs) : null;
}

/**
 * Runs `passes` independent passes. Each takes its own task (`SKIP LOCKED`)
 * and finalises only that one; two tasks of one village meet on the village
 * row as two commands would. A pass that handled a task looks for the next one
 * at once; a pass that found nothing (or failed) sleeps `pollIntervalMs`,
 * whatever the others are doing: a task due while a pass is held by a long
 * one is taken by a free pass within one interval. Never more than `passes`
 * scheduler transactions at once; `db` should own at least `passes`
 * connections. The returned stop wakes sleeping passes, waits for the tasks in
 * progress and starts nothing more.
 *
 * With a connected `bell`, an idle pass sleeps until the earliest deadline, or
 * until the bell announces an earlier one, instead of asking at each interval.
 */
export function startScheduledTaskWorker(
  db: Kysely<Database>,
  handlers: ScheduledTaskHandlers,
  pollIntervalMs: number,
  onError: (error: unknown) => void,
  observer?: Observer,
  {
    passes = SCHEDULER_PASSES,
    onSlowTask,
    bell,
  }: { passes?: number; onSlowTask?: SlowTaskSink; bell?: WorkBell | undefined } = {},
): () => Promise<void> {
  let stopped = false,
    working = 0,
    rings = 0;
  const inProgress = new Set<string>();
  const sleepers = new Set<{ wake: () => void; wakeBy: (at: number) => void }>();
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      let deadline = Infinity,
        timer: ReturnType<typeof setTimeout> | undefined;
      const sleeper = {
        wake: () => {
          clearTimeout(timer);
          sleepers.delete(sleeper);
          resolve();
        },
        wakeBy: (at: number) => {
          if (at >= deadline) return;
          deadline = at;
          clearTimeout(timer);
          timer = setTimeout(sleeper.wake, Math.max(0, at - Date.now()));
          timer.unref();
        },
      };
      sleepers.add(sleeper);
      sleeper.wakeBy(Date.now() + ms);
    });
  const unlisten = bell?.listen((payload) => {
    rings++;
    // Without a readable instant (reconnection), look now.
    const at = payload === undefined || !/^-?\d+$/.test(payload) ? 0 : Number(payload);
    for (const sleeper of [...sleepers]) sleeper.wakeBy(at);
  });

  const pass = async () => {
    while (!stopped) {
      observe(observer, { kind: 'poll' });
      let failed = false,
        rest = pollIntervalMs,
        heard = rings;
      working++;
      try {
        while (!stopped) {
          if (bell?.connected) {
            heard = rings;
            const delay = await nextTaskDelay(db, inProgress);
            if (delay === null || delay > 0) {
              rest = Math.min(SCHEDULER_SAFETY_MS, Math.ceil(delay ?? SCHEDULER_SAFETY_MS));
              break;
            }
          }
          const result = await processNextScheduledTask(db, handlers, undefined, onSlowTask, inProgress);
          if (!result) break;
          // The transaction has committed before its outcome is observed.
          observe(observer, { kind: 'processed', outcome: result.outcome });
        }
      } catch (error) {
        // A failed pass sleeps and resumes: it never stops itself or another.
        failed = true;
        observe(observer, { kind: 'error' });
        try {
          onError(error);
        } catch {
          /* Reporting must never stop a pass. */
        }
      } finally {
        working--;
      }
      if (stopped) break;
      if (!failed && working === 0) observe(observer, { kind: 'idle' });
      // A ring since that look may announce an earlier task than the one it saw.
      if (heard === rings || failed) await sleep(rest);
    }
  };
  const running = Array.from({ length: passes }, pass);

  return async () => {
    stopped = true;
    unlisten?.();
    for (const sleeper of [...sleepers]) sleeper.wake();
    await Promise.allSettled(running);
    observe(observer, { kind: 'stopped' });
  };
}
