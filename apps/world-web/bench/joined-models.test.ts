import { PLAZA_JOINED_SHAPES, type PlazaJoinedFamily, type PlazaJoinedShape } from '@arbestra/contracts';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { joinedModel } from './joined-models';

const FAMILIES: PlazaJoinedFamily[] = ['hedge', 'planter-low', 'planter-high'],
  SHAPES = Object.keys(PLAZA_JOINED_SHAPES) as PlazaJoinedShape[];
/** The names of the nodes of a file of the bench, as `loadShapes` keeps them: a copy numbered by Blender is the
 * same shape. */
function nodesOf(file: string): string[] {
  const glb = readFileSync(new URL(`./assets/accessoires/${file}.glb`, import.meta.url)),
    json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { nodes: { name: string }[] };
  return json.nodes.map(({ name }) => name.replace(/\.\d+$/, ''));
}

it('draws every shape a hedge or a planter can take with a model the bench has', () => {
  // The files `loadShapes` reads for the hedges and the planters.
  const known = new Set(['essai-haies', 'buisson-cube-pres', 'buisson-quart-pres', 'bacs'].flatMap(nodesOf));
  expect(SHAPES).toHaveLength(10);
  for (const family of FAMILIES)
    for (const shape of SHAPES) expect(known, `${family} ${shape}`).toContain(joinedModel(family, shape).node);
});

it('mirrors the round end the files lack, and nothing else', () => {
  const mirrored = FAMILIES.flatMap((family) =>
    SHAPES.filter((shape) => joinedModel(family, shape).mirrored).map((shape) => `${family} ${shape}`),
  );
  // Ticket 209: a round piece that ended a hedge by its other side was drawn hollow, and such a planter not at all.
  expect(mirrored).toEqual(['hedge quart-bout-b', 'planter-low quart-bout-a', 'planter-high quart-bout-a']);
  expect(joinedModel('hedge', 'quart-bout-b')).toEqual({ node: 'buisson-quart-bout-a-pres', mirrored: true });
  expect(joinedModel('hedge', 'quart-bout-a')).toEqual({ node: 'buisson-quart-bout-a-pres', mirrored: false });
  expect(joinedModel('planter-low', 'quart-bout-a')).toEqual({ node: 'bac-bas-quart-bout-b-pres', mirrored: true });
  expect(joinedModel('planter-high', 'cube-t')).toEqual({ node: 'bac-haut-cube-t-pres', mirrored: false });
});
