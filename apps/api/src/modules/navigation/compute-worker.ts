import { parentPort } from 'node:worker_threads';
import {
  createSpawnTerrainField,
  buildTravelNetwork,
  planGridRoute,
  planVillageRoute,
  planVillageLeg,
  gardenTourLegKey,
  type TravelGround,
  type GeneratedLandscape,
  type RouteQuery,
} from '@arbestra/contracts';
import { artifactChecksum } from '../world-generator/artifact.js';
import type { NavigationData } from './context.js';
import type { GroundState } from './ground-state.js';
import { navigationField, type NavigationSource } from './navigation-field.js';
import { NAVIGATION_BUDGET, type NavigationGeography, type NetworkJob } from './network-job.js';
import { rc1NetworkGround } from './rc1-network-ground.js';
const sources = new Map<string, NavigationSource>();
const networkGrounds = new Map<string, TravelGround>();
function sourceFor(
  sourceId: string,
  artifact: string | undefined,
  width: number,
  height: number,
  stage: (name: string) => void,
) {
  let source = sources.get(sourceId);
  if (!source) {
    if (!artifact) throw Error('Source indisponible');
    if (Buffer.byteLength(artifact) > 256 * 1024 * 1024) throw Error('Source trop grande');
    stage('parse');
    const data = JSON.parse(artifact) as GeneratedLandscape;
    stage('checksum');
    if (
      !sourceId.startsWith(artifactChecksum(data) + ':' + data.seed + ':') ||
      data.width !== width ||
      data.height !== height
    )
      throw Error('Source invalide');
    stage('field');
    source = { data, field: createSpawnTerrainField(data) };
    sources.set(sourceId, source);
    while (sources.size > 2) sources.delete(sources.keys().next().value!);
  }
  if (source.data.width !== width || source.data.height !== height) throw Error('Dimensions invalides');
  return source;
}
const contexts = new Map<string, ReturnType<typeof navigationField>['forGoals']>();
/** Certified ground of the last state seen of each world. */
const grounds = new Map<string, GroundState>();
parentPort!.on(
  'message',
  (job: {
    id: string;
    query?: RouteQuery;
    data?: NavigationData;
    network?: NetworkJob;
    observation?: SharedArrayBuffer;
    geography?: NavigationGeography;
  }) => {
    try {
      const began = performance.now(),
        stage = (name: string) => parentPort!.postMessage({ id: job.id, stage: name });
      stage('inputs');
      if (job.geography) {
        const { sourceId, artifact, width, height } = job.geography;
        sourceFor(sourceId, artifact, width, height, stage);
        parentPort!.postMessage({
          id: job.id,
          network: [],
          contexts: [...contexts.keys()],
          sources: [...sources.keys()],
        });
        return;
      }
      if (job.network) {
        const beganSearch = performance.now(),
          cancel = job.observation ? new Int32Array(job.observation) : undefined;
        const checkpoint = () => {
          if (cancel && (Atomics.load(cancel, 0) !== 0 || performance.now() - beganSearch > 1000))
            throw Error('OBSERVATION_BUSY');
        };
        checkpoint();
        const { state, ground: input } = job.network;
        let ground: TravelGround | undefined;
        if (input) {
          // Never parse/build a cold geography for a low-priority diagnostic read.
          if (cancel && !sources.has(input.sourceId)) throw Error('OBSERVATION_BUSY');
          const edits = input.edits;
          if (
            edits.worldId !== state.world.id ||
            edits.width !== state.world.widthCells ||
            edits.height !== state.world.heightCells
          )
            throw Error('Contexte réseau incohérent');
          const source = sourceFor(input.sourceId, input.artifact, edits.width, edits.height, stage);
          const key = JSON.stringify([input.sourceId, edits]);
          ground = networkGrounds.get(key);
          if (!ground && cancel) throw Error('OBSERVATION_BUSY');
          if (!ground) {
            stage('network-ground');
            ground = rc1NetworkGround(source.data, source.field, edits);
            if (key.length <= 131072) {
              networkGrounds.set(key, ground);
              while (networkGrounds.size > 4) networkGrounds.delete(networkGrounds.keys().next().value!);
            }
          }
        }
        checkpoint();
        stage('network-search');
        const legs = job.network.legs;
        if (legs) {
          // A tour: k + 1 bounded searches, never the village network.
          const network = legs.map((leg) => ({
            id: gardenTourLegKey(leg),
            kind: 'garden' as const,
            destination: leg.to,
            version: 2 as const,
            cells:
              planVillageLeg(state, leg.from, leg.to, ground, checkpoint, () => {
                throw Error(NAVIGATION_BUDGET);
              }) ?? [],
          }));
          while (sources.size > 2) sources.delete(sources.keys().next().value!);
          parentPort!.postMessage({
            id: job.id,
            network,
            contexts: [...contexts.keys()],
            sources: [...sources.keys()],
          });
          return;
        }
        // A mission path (refineVillagePath): the village search, one route or none.
        const refinement = job.network.refinement;
        const outcome = refinement ? planVillageRoute(state, refinement, ground, { checkpoint }) : undefined;
        if (outcome?.kind === 'budget') throw Error(NAVIGATION_BUDGET);
        const network = refinement
          ? outcome?.kind === 'found'
            ? [{ ...refinement, version: 2 as const, cells: outcome.path }]
            : []
          : buildTravelNetwork(state, job.network.woodlandTargets ?? [], ground, checkpoint);
        while (sources.size > 2) sources.delete(sources.keys().next().value!);
        parentPort!.postMessage({ id: job.id, network, contexts: [...contexts.keys()], sources: [...sources.keys()] });
        return;
      }
      const { data, query } = job;
      if (data) {
        const source = data.legacy
          ? undefined
          : sourceFor(data.sourceId, data.artifact, data.width, data.height, stage);
        stage('ground');
        const { forGoals, ground } = navigationField(data, source, grounds.get(data.worldId));
        grounds.delete(data.worldId);
        grounds.set(data.worldId, ground);
        while (grounds.size > 4) grounds.delete(grounds.keys().next().value!);
        contexts.set(data.contextId, forGoals);
        while (contexts.size > 2) contexts.delete(contexts.keys().next().value!);
      }
      stage('search');
      if (!query) throw Error('Requête navigation manquante');
      const forGoals = contexts.get(query.contextId);
      const result = forGoals
        ? planGridRoute(forGoals(query.goals), {
            ...query,
            limits: { ...query.limits, maxDurationMs: query.limits.maxDurationMs - (performance.now() - began) },
          })
        : { kind: 'context-unavailable' as const, visited: 0 };
      while (sources.size > 2) sources.delete(sources.keys().next().value!);
      parentPort!.postMessage({ id: job.id, result, contexts: [...contexts.keys()], sources: [...sources.keys()] });
    } catch (error) {
      parentPort!.postMessage({
        id: job.id,
        error: error instanceof Error ? error.message : 'Navigation interrompue',
        contexts: [...contexts.keys()],
        sources: [...sources.keys()],
      });
    }
  },
);

parentPort!.postMessage({ ready: true });
