import { expect, it } from 'vitest';
import { InitialVillageLoad, LOADING_BAR, type InitialLoadEvidence, villagersAnimated } from './initial-village-load';

const complete = (): InitialLoadEvidence => ({
  ground: { completed: 4, total: 4 },
  detailsPending: 0,
  terrainFailed: false,
  buildingsLeft: 0,
  buildingsFailed: false,
  routesPrepared: true,
  roadSectorsLeft: 0,
  meshesReady: 1,
  rendered: true,
});
it('keeps the village covered until real terrain, buildings, roads and a frame are available', () => {
  const load = new InitialVillageLoad();
  for (const evidence of [
    { ...complete(), ground: { completed: 0, total: 0 } },
    { ...complete(), ground: { completed: 3, total: 4 } },
    { ...complete(), detailsPending: 1 },
    { ...complete(), buildingsLeft: 2 },
    { ...complete(), routesPrepared: false },
    { ...complete(), roadSectorsLeft: 1 },
    { ...complete(), rendered: false },
    { ...complete(), terrainFailed: true },
    { ...complete(), buildingsFailed: true },
  ]) {
    expect(load.observe(evidence).phase).not.toBe('ready');
    expect(load.ready).toBe(false);
  }
  expect(load.observe(complete()).phase).toBe('ready');
  expect(load.ready).toBe(true);
  // Later streaming or a network interruption must not cover an already playable village again.
  expect(load.observe({ ...complete(), ground: { completed: 0, total: 20 }, terrainFailed: true }).phase).toBe('ready');
});
it('moves the bar with the work done only, never back, and full at the reveal', () => {
  const load = new InitialVillageLoad(),
    at = (change: Partial<InitialLoadEvidence>) => load.observe({ ...complete(), rendered: false, ...change }).fraction,
    waiting = { routesPrepared: false, meshesReady: null };
  const steps = [
    at({ ...waiting, ground: { completed: 0, total: 0 }, buildingsLeft: 10 }),
    at({ ...waiting, ground: { completed: 0, total: 40 }, buildingsLeft: 10 }),
    at({ ...waiting, ground: { completed: 20, total: 40 }, buildingsLeft: 10 }),
    at({ ...waiting, ground: { completed: 20, total: 40 }, buildingsLeft: 2 }),
    // More ground asked for, or a building added: the bar waits instead of going back.
    at({ ...waiting, ground: { completed: 20, total: 80 }, buildingsLeft: 12 }),
    at({ ...waiting, ground: { completed: 80, total: 80 } }),
    at({ roadSectorsLeft: 10, meshesReady: null }),
    at({ roadSectorsLeft: 10, meshesReady: 0 }),
    at({ roadSectorsLeft: 5, meshesReady: 0.2 }),
    at({ roadSectorsLeft: 0, meshesReady: 0.9 }),
  ];
  expect(steps[0]).toBe(LOADING_BAR.ground);
  expect(steps[4]).toBe(steps[3]);
  expect(steps[5]).toBe(LOADING_BAR.routes);
  expect(steps[6]).toBe(LOADING_BAR.render);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  // Everything is drawn but the last frame: not yet 99 %, where a bar is usually stuck.
  expect(at({})).toBeLessThan(0.99);
  expect(load.observe(complete()).fraction).toBe(1);
});
it('recovers after a failed load and starts closed for a new scene', () => {
  const load = new InitialVillageLoad();
  expect(load.observe({ ...complete(), terrainFailed: true }).error).toBeTruthy();
  expect(load.observe(complete()).error).toBeNull();
  expect(load.ready).toBe(true);
  expect(new InitialVillageLoad().ready).toBe(false);
});
it('walks no villager behind the loading cover', () => {
  expect(villagersAnimated(false, 'village', 60)).toBe(false);
  expect(villagersAnimated(true, 'village', 60)).toBe(true);
  expect(villagersAnimated(true, 'village', 170)).toBe(false);
  expect(villagersAnimated(true, 'region', 60)).toBe(false);
});
