import { sql, type Kysely } from 'kysely';

/** SCHEDULED_TASKS_CHANNEL of sync-v2-wakeups.ts, frozen here. */
const channel = 'arbestra_scheduled_tasks';

/** A committed task rings the scheduler, which sleeps until the earliest known
 * deadline instead of asking several times per second. Payload: the instant
 * from which the task may be taken, in epoch milliseconds; no identifier. The
 * task row stays the only authority: a lost ring costs one safety pass.
 *
 * One ring per inserting statement (its earliest task). A deadline moved on an
 * open task rings too; the worker's own reschedules only touch `available_at`
 * and stay silent, since the pass that wrote them reads the next deadline. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `
    create function ring_inserted_tasks() returns trigger language plpgsql as $$
    declare earliest timestamptz;
    begin
      select min(greatest(due_at, available_at)) into earliest from inserted where completed_at is null;
      if earliest is not null then
        perform pg_notify('${channel}', floor(extract(epoch from earliest) * 1000)::bigint::text);
      end if;
      return null;
    end $$;
    create trigger scheduled_tasks_ring_insert after insert on scheduled_tasks
      referencing new table as inserted for each statement execute function ring_inserted_tasks();
    create function ring_moved_task() returns trigger language plpgsql as $$
    begin
      perform pg_notify('${channel}',
        floor(extract(epoch from greatest(new.due_at, new.available_at)) * 1000)::bigint::text);
      return null;
    end $$;
    create trigger scheduled_tasks_ring_moved after update of due_at on scheduled_tasks for each row
      when (new.completed_at is null and new.due_at is distinct from old.due_at)
      execute function ring_moved_task();
  `,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `
    drop trigger scheduled_tasks_ring_moved on scheduled_tasks;
    drop trigger scheduled_tasks_ring_insert on scheduled_tasks;
    drop function ring_moved_task();
    drop function ring_inserted_tasks();
  `,
    )
    .execute(db);
}
