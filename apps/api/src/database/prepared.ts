import { createHash } from 'node:crypto';
import { sql, type RawBuilder } from 'kysely';
import pg from 'pg';

// PostgreSQL plans an anonymous statement again at every call. At 40 bots that
// was 30 s of planning for 65 to 73 s of execution (docs/TEST-DE-CHARGE.md §22),
// half of it on a dozen short, frequent reads. Those carry a mark, and are sent
// as named statements: each connection parses them once, then PostgreSQL keeps
// planning for the values it receives until a shared plan is estimated no worse.
//
// The choice rests on estimated costs, not on measured times: it is no proof for
// a village unlike the others. Mark a statement only if:
// - it is frequent, and costs more to plan than to run;
// - it lists its columns. With `*`, a migration that adds one breaks it on every
//   connection already open ("cached plan must not change result type");
// - the states it looks for are literals: a shared plan cannot match a parameter
//   with a partial index;
// - `pnpm --filter @arbestra/api db:check-plans` shows no loss on a copy of real
//   data, largest village included. Run it again when the data change shape.

const MARK = /\/\* prepared:([a-z0-9-]{1,40}) \*\//;
/** Texts that differ by the length of a list each keep one plan per connection. */
const MAX_TEXTS = 100;
const names = new Map<string, string>();

/** For `modifyFront`, or right after `select` in raw SQL. `name` is a constant of the code. */
export function prepared(name: string): RawBuilder<unknown> {
  if (!/^[a-z0-9-]{1,40}$/.test(name)) throw new RangeError('Invalid prepared statement name');
  return sql.raw(`/* prepared:${name} */`);
}

/** Name of a marked text; undefined for every other one. A different text never shares a name. */
export function preparedName(text: string): string | undefined {
  // The mark follows the first keyword: ordinary statements cost one short search.
  const mark = MARK.exec(text.slice(0, 80))?.[1];
  if (!mark) return undefined;
  const known = names.get(text);
  if (known) return known;
  if (names.size >= MAX_TEXTS) return undefined;
  const name = `${mark}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
  names.set(text, name);
  return name;
}

/** Client of the application pools: sends the marked statements by name. */
export class PreparingClient extends pg.Client {
  // The overloads of pg cannot be restated here; every form is passed through unchanged.
  override query = ((...args: unknown[]) => {
    const [text, values, ...rest] = args;
    const name = typeof text === 'string' && Array.isArray(values) ? preparedName(text) : undefined;
    const send = pg.Client.prototype.query as (...args: unknown[]) => unknown;
    return send.apply(this, name ? [{ name, text, values }, ...rest] : args);
  }) as pg.Client['query'];
}
