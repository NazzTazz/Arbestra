import { NavigationCompute } from './modules/navigation/compute.js';
import { bindTransactionRefiner } from './modules/navigation/transaction-refinement.js';
import { ObservationHub } from './modules/admin/observation-hub.js';
import { registerObservationRoutes } from './modules/admin/observation-routes.js';
import { instrumentObservationActions } from './modules/admin/observation-actions.js';
import { attachJourneyJournal, JourneyJournal } from './modules/admin/journey-journal.js';
import { randomUUID } from 'node:crypto';
import { ExpeditionCoordinator } from './modules/science/expeditions.js';
import { registerWorldGeneratorRoutes } from './modules/world-generator/routes.js';
import { registerOnboardingRoutes } from './modules/onboarding/routes.js';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import buildSerializer from 'fast-json-stringify';
import { devTimeSync, instrumentDevTimings } from './modules/operations/dev-timing.js';
import type { Kysely } from 'kysely';

import type { AppConfig } from './config.js';
import type { Database } from './database/schema.js';
import { ECONOMY_BUSY_RETRY_AFTER_S, HttpError, httpErrorBody } from './errors.js';
import { CLIENT_UPGRADE_PROTOCOL } from './modules/villages/client-protocol.js';
import { mailSender, type SendMail } from './modules/auth/password-reset.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerVillageRoutes } from './modules/villages/routes.js';
import { registerTerrainRoutes } from './modules/worlds/terrain-routes.js';
import { registerFactorySettings } from './modules/villages/factory-settings.js';
import { VillagePresentationReader } from './modules/villages/presentation.js';
import { registerSyncV2Routes } from './modules/villages/sync-v2-routes.js';
import {
  EXPEDITIONS_CHANNEL,
  SCHEDULED_TASKS_CHANNEL,
  SyncV2Wakeups,
  type WorkBell,
} from './modules/villages/sync-v2-wakeups.js';
import { registerAdminAuthRoutes } from './modules/admin/auth.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { OperationsTelemetry, instrumentHttp, annotateHttpRequest } from './modules/operations/telemetry.js';
import { DatabaseProbe } from './modules/operations/database-probe.js';
import { createHttpLogging } from './modules/operations/http-logging.js';

export { journeyJournalFor } from './modules/admin/journey-journal.js';

const navigationLanes = new WeakMap<FastifyInstance, NavigationCompute[]>();
/** The route workers of an API, to prepare before it listens. */
export const navigationLanesOf = (app: FastifyInstance) => navigationLanes.get(app) ?? [];
const taskBells = new WeakMap<FastifyInstance, WorkBell>();
/** The scheduler's bell: its tasks ring on the application's LISTEN connection. */
export const taskBellFor = (app: FastifyInstance): WorkBell | undefined => taskBells.get(app);

export async function buildApp(
  config: AppConfig,
  db: Kysely<Database>,
  /** The scheduler's pool: its transactions route on the same command lane. */
  { schedulerDb, sendMail = mailSender(config) }: { schedulerDb?: Kysely<Database>; sendMail?: SendMail | null } = {},
): Promise<FastifyInstance> {
  const httpLogging = createHttpLogging(config.nocHttpLogMode);
  const app = Fastify({
    logger: httpLogging.loggerOptions,
    disableRequestLogging: true,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    trustProxy: config.trustedProxyCidrs?.length ? [...config.trustedProxyCidrs] : false,
    schemaController: {
      compilersFactory: {
        buildSerializer: (externalSchemas, options) => {
          // GET and commands return the same village schema. Share its compiled
          // serializer instead of recompiling lazy union validators on each endpoint.
          // The cache belongs to this schema scope and contains only registered shapes.
          const serializers = new Map<string, ReturnType<typeof buildSerializer>>();
          return ({ schema }) => {
            const shape = schema as buildSerializer.Schema,
              key = JSON.stringify(shape);
            let serialize = serializers.get(key);
            if (!serialize) {
              const references = { ...(externalSchemas as Record<string, buildSerializer.Schema>) };
              if ('$id' in shape && shape.$id) delete references[shape.$id];
              const compiled = buildSerializer(shape, { ...options, schema: references });
              serialize = (value) => devTimeSync('serialize', () => compiled(value));
              serializers.set(key, serialize);
            }
            return serialize;
          };
        },
      },
    },
  });
  await app.register(cookie);
  instrumentDevTimings(app);
  const operations = new OperationsTelemetry(Date.now, true, {
    slowThresholdMs: config.nocHttpSlowMs ?? 2000,
    httpLogger: httpLogging.diagnostics(app.log),
  });
  instrumentHttp(app, operations);
  app.addHook('onClose', async () => httpLogging.close());
  operations.observeWorker('scheduler', () => ({
    id: 'scheduler',
    label: 'Échéances économiques',
    status: 'unknown',
    active: null,
    lastObservedAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    note: 'Aucune boucle scheduler observée dans ce point d’entrée API.',
  }));
  const databaseProbe = new DatabaseProbe(config.databaseUrl, operations);
  app.addHook('onClose', () => databaseProbe.close());

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      annotateHttpRequest(request, error.code);
      if (error.statusCode === 429) reply.header('Retry-After', '2');
      if (error.code === 'SCOPE_CATCHING_UP') reply.header('Retry-After', '1');
      if (error.code === 'ECONOMY_BUSY') reply.header('Retry-After', String(ECONOMY_BUSY_RETRY_AFTER_S));
      // RFC 9110 §15.5.22: a 426 must name the protocol to move to.
      if (error.statusCode === 426) reply.header('Upgrade', CLIENT_UPGRADE_PROTOCOL);
      return reply.status(error.statusCode).send(httpErrorBody(error));
    }
    if (typeof error === 'object' && error !== null && 'validation' in error && error.validation) {
      annotateHttpRequest(request, 'VALIDATION_ERROR');
      return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Requête invalide.' });
    }
    annotateHttpRequest(request, 'INTERNAL_ERROR');
    return reply.status(500).send({ code: 'INTERNAL_ERROR', message: 'Erreur interne.' });
  });

  app.get('/api/health', async () => ({ status: 'ok' }));
  // A big village's first network takes ~36 s on alpha (Pinkystan, 27
  // October). A 30 s bound killed the worker and its caches, so every retry
  // started cold and failed again.
  const navigation = new NavigationCompute(config.expeditionWorkerCount, {
    waiting: 4,
    waitMs: 45000,
    computeMs: 90000,
  });
  try {
    await navigation.start();
  } catch (error) {
    await navigation.close();
    throw error;
  }
  // Commands holding a village lock route on their own lane: they queue behind
  // other commands only, never behind a read whose loader still needs SQL, and
  // the API thread keeps answering during a large village's network.
  // Same cold-start trap as the read pool: Catmark's network needs more than
  // 30 s once a deploy has emptied the worker's caches, and a timeout empties
  // them again. Harvest intents failed in a loop and held every command.
  const commandNavigation = new NavigationCompute(1, { waiting: 16, waitMs: 30000, computeMs: 90000 });
  try {
    await commandNavigation.start();
  } catch (error) {
    await commandNavigation.close();
    await navigation.close();
    throw error;
  }
  navigationLanes.set(app, [navigation, commandNavigation]);
  const refiner = {
    refine: (load: Parameters<typeof commandNavigation.network>[0]) => commandNavigation.network(load),
    network: (load: Parameters<typeof commandNavigation.network>[0]) => commandNavigation.network(load),
  };
  const unbindRefiner = bindTransactionRefiner(db, refiner),
    unbindSchedulerRefiner = schedulerDb ? bindTransactionRefiner(schedulerDb, refiner) : () => undefined;
  app.addHook('onClose', async () => {
    unbindRefiner();
    unbindSchedulerRefiner();
    await commandNavigation.close();
  });
  // One LISTEN connection for this process: V2 streams (migration 080),
  // expeditions (042) and scheduled tasks (089). Started below.
  const syncWakeups = new SyncV2Wakeups(config.databaseUrl, () => {
    operations.event(
      'SYNC_V2_LISTENER_INTERRUPTED',
      'Le canal de réveil de la synchronisation V2 est interrompu.',
      'warning',
    );
    app.log.warn({ code: 'SYNC_V2_LISTENER_INTERRUPTED' }, 'Synchronization listener interrupted');
  });
  taskBells.set(app, syncWakeups.bell(SCHEDULED_TASKS_CHANNEL));
  let expeditionErrorAt: string | null = null;
  const coordinator = new ExpeditionCoordinator(
    db,
    navigation,
    () => {
      expeditionErrorAt = new Date().toISOString();
      operations.event(
        'EXPEDITION_PREPARATION_INTERRUPTED',
        'Une préparation d’expédition a été interrompue.',
        'error',
      );
      app.log.warn({ code: 'EXPEDITION_PREPARATION_INTERRUPTED' }, 'Expedition preparation interrupted');
    },
    syncWakeups.bell(EXPEDITIONS_CHANNEL),
  );
  const stopExpeditions = config.expeditionWorkerEnabled === false ? () => coordinator.close() : coordinator.start();
  operations.observeWorker('navigation', () => {
    const state = navigation.observation;
    return {
      id: 'navigation',
      label: 'Calcul de navigation',
      active: state.active,
      status: state.closed
        ? 'unavailable'
        : state.ready !== state.total ||
            (state.lastErrorAt !== null && Date.now() - Date.parse(state.lastErrorAt) < 60_000)
          ? 'degraded'
          : 'available',
      lastObservedAt: new Date().toISOString(),
      lastSuccessAt: state.lastSuccessAt,
      lastErrorAt: state.lastErrorAt,
      note: `${state.ready}/${state.total} workers démarrés ; ${state.waiting} projections en attente ; capacité partagée avec les expéditions.`,
    };
  });
  operations.observeWorker('expeditions', () => {
    const state = coordinator.observation;
    return {
      id: 'expeditions',
      label: 'Préparation des expéditions',
      active: state.active,
      status:
        config.expeditionWorkerEnabled === false
          ? 'unknown'
          : state.stopped
            ? 'unavailable'
            : !state.lastTickAt
              ? 'unknown'
              : Date.now() - Date.parse(state.lastTickAt) > 30_000 ||
                  (expeditionErrorAt !== null && Date.now() - Date.parse(expeditionErrorAt) < 60_000)
                ? 'degraded'
                : 'available',
      lastObservedAt: state.lastTickAt,
      lastSuccessAt: state.lastTickAt,
      lastErrorAt: expeditionErrorAt ?? state.lastErrorAt,
      note: 'Cycle local de préparation ; les refus métier sont distincts des échecs de calcul.',
    };
  });
  await syncWakeups.start();
  app.addHook('onClose', () => syncWakeups.close());
  operations.observeWorker('sync-v2-listener', () => {
    const state = syncWakeups.observation;
    return {
      id: 'sync-v2-listener',
      label: 'Réveil PostgreSQL / flux V2',
      active: state.watched + state.pending,
      status: state.closed ? 'unavailable' : state.connected ? 'available' : 'degraded',
      lastObservedAt: new Date().toISOString(),
      lastSuccessAt: state.lastSuccessAt,
      lastErrorAt: state.lastErrorAt,
      note: `Connexion LISTEN locale, ${state.notifications} notifications reçues ; ne prouve pas la livraison au navigateur. Sans elle, contrôle des flux toutes les 30 s et recherche du travail à intervalle court.`,
    };
  });
  const observations = new ObservationHub();
  const presentations = new VillagePresentationReader(db);
  await registerObservationRoutes(app, db, config, observations, presentations);
  // Player journey journal: buffered, flushed every 5 s and at close, never
  // inside a business transaction. Disabled unless JOURNEY_ENABLED=1.
  const journey = new JourneyJournal(db, config.journeyEnabled === true);
  attachJourneyJournal(app, journey);
  journey.start(5000);
  app.addHook('onClose', () => journey.stop());
  instrumentObservationActions(app, observations, journey);
  // Close SSE owners before rejecting their outstanding CPU work at shutdown.
  app.addHook('preClose', stopExpeditions);
  await registerAuthRoutes(app, db, config, sendMail);
  await registerAdminAuthRoutes(app, db, config);
  await registerAdminRoutes(app, db, config, async () => operations.snapshot(await databaseProbe.read()));
  await registerOnboardingRoutes(app, db, config);
  await registerWorldGeneratorRoutes(app, db, config);
  await registerVillageRoutes(app, db, config, navigation);
  await registerSyncV2Routes(app, db, config, { presentations, wakeups: syncWakeups });
  await registerTerrainRoutes(app, db, config);
  await registerFactorySettings(app, db, config);
  return app;
}
