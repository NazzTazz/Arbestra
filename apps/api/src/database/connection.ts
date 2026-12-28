import { CamelCasePlugin, Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { instrumentDevDriver } from '../modules/operations/dev-timing.js';

import { PreparingClient } from './prepared.js';
import type { Database } from './schema.js';

const { Pool } = pg;
class ObservedPostgresDialect extends PostgresDialect {
  override createDriver() {
    return instrumentDevDriver(super.createDriver());
  }
}

export function createDatabase(
  databaseUrl: string,
  onConnectionError: (error: Error) => void = () =>
    console.error('POSTGRES_CONNECTION_INTERRUPTED: PostgreSQL connection interrupted'),
  options?: { observation?: boolean; max?: number },
): Kysely<Database> {
  // Reserve two of the previous ten application connections for observation;
  // the scheduler has its own pool (SCHEDULER_POOL_SIZE, server.ts).
  const pool = new Pool({
    Client: PreparingClient,
    connectionString: databaseUrl,
    max: options?.max ?? (options?.observation ? 2 : 8),
    // Game statements are short but composite: their estimated cost can cross
    // the JIT threshold, and compiling them (LLVM, production Linux builds) costs
    // far more than it saves. Seen on a staging placement: 1.7 s of work, 4.2 s.
    ...(options?.observation
      ? {
          connectionTimeoutMillis: 500,
          options:
            '-c jit=off -c default_transaction_read_only=on -c statement_timeout=2000 -c lock_timeout=250 -c transaction_timeout=4000',
        }
      : { options: '-c jit=off' }),
  });
  const reported = new WeakSet<Error>();
  const report = (error: Error) => {
    if (!reported.has(error)) {
      reported.add(error);
      onConnectionError(error);
    }
  };
  // PostgreSQL transaction_timeout may close a checked-out client between two
  // queries. Observe its background error; the next query rejects normally and
  // pg-pool discards the non-queryable client when Kysely releases it.
  pool.on('connect', (client) => client.on('error', report));
  pool.on('error', report);
  return new Kysely<Database>({
    dialect: new ObservedPostgresDialect({
      pool,
    }),
    plugins: [new CamelCasePlugin()],
  });
}
