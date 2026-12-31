import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ADULT_AGE_MS, type DepositDetails } from '@arbestra/contracts';
import type { GroveTreeRow } from '../scene/BabylonVillageScene';
import { DepositPanel, groveTreeLine, groveTreeSummary } from './PlayerPanels';

const row = (over: Partial<GroveTreeRow> = {}): GroveTreeRow => ({
  slot: 1,
  treeIndex: 1,
  state: 'standing',
  remaining: 500,
  available: 500,
  adultAt: null,
  rotsAt: null,
  queued: null,
  ...over,
});
const rotsAt = Date.parse('2027-01-03T12:00:00.000Z'),
  adultAt = Date.parse('2027-01-27T12:00:00.000Z');

it('names the stage of each tree, and the day it changes for the player', () => {
  expect(groveTreeLine(row())).toBe('Arbre 2 · debout');
  expect(groveTreeLine(row({ state: 'felled', remaining: 300, rotsAt, queued: 'cut' }))).toBe(
    'Arbre 2 · abattu, 300 bois · pourrit le 3 janvier · en file pour la coupe',
  );
  // A lot under way protects the trunk.
  expect(groveTreeLine(row({ state: 'felled', remaining: 300 }))).toBe('Arbre 2 · abattu, 300 bois');
  const bare = { remaining: 0, available: 0, adultAt };
  expect(groveTreeLine(row({ ...bare, state: 'rotten' }))).toBe('Arbre 2 · tronc pourri · adulte le 27 janvier');
  expect(groveTreeLine(row({ ...bare, state: 'stump' }))).toBe('Arbre 2 · souche · adulte le 27 janvier');
  expect(groveTreeLine(row({ ...bare, state: 'sapling' }))).toBe('Arbre 2 · jeune plant · adulte le 27 janvier');
  expect(groveTreeLine(row({ ...bare, state: 'shrub', adultAt: null, queued: 'clear' }))).toBe(
    'Arbre 2 · arbuste · en file pour le défrichage',
  );
  expect(groveTreeLine(row({ ...bare, state: 'removed', adultAt: null }))).toBe('Arbre 2 · retiré');
});

it('counts the trees of a grove by stage', () => {
  const states = ['shrub', 'standing', 'stump', 'stump', 'rotten', 'sapling', 'sapling', 'felled', 'removed'] as const;
  expect(groveTreeSummary(states.map((state) => row({ state })))).toBe(
    '1 debout · 1 abattu · 1 tronc pourri · 2 souches · 2 jeunes plants · 1 arbuste · 1 retiré',
  );
});

const workedAt = '2026-12-30T12:00:00.000Z';
const details = (eligibility: object = {}) =>
  ({
    deposit: {
      resourceCode: 'wood',
      initialAmount: 1000,
      remainingAmount: 500,
      availableAmount: 500,
      cutAmount: 500,
      cleared: false,
      state: 'available',
      trees: [{ treeIndex: 0, remainingAmount: 0, reservedAmount: 0, stumpRemoved: false, workedAt, generation: 0 }],
    },
    eligibility: { inRange: true, inBuildReach: true, onBoundary: true, protected: false, ...eligibility },
  }) as unknown as DepositDetails;
const sheet = (serverNow: number, shown = details()) =>
  renderToStaticMarkup(
    createElement(DepositPanel, { details: shown, serverNow, loading: false, pending: false, onPrepare: () => {} }),
  );

it('shows the wood of a grove at this hour, whenever the server last spoke', () => {
  const adult = Date.parse(workedAt) + ADULT_AGE_MS;
  expect(sheet(adult - 1)).toContain('Bois disponible : 500 · Bois coupé : 500');
  expect(sheet(adult).replace(/\s/g, ' ')).toContain('Bois disponible : 1 000 · Bois coupé : 500');
});

it('explains why a grove within the cutting range cannot be cleared', () => {
  const near = sheet(0),
    far = sheet(0, details({ inBuildReach: false }));
  expect(near).not.toContain('Trop loin pour défricher');
  expect(near).toContain('<button type="button">Préparer un défrichage</button>');
  expect(far).toContain('Trop loin pour défricher : il faut un de vos bâtiments à 8 cases ou moins.');
  expect(far).toContain('<button type="button">Préparer une coupe</button>');
  expect(far).toContain('<button type="button" disabled="">Préparer un défrichage</button>');
  // Out of any range, the sheet already says so.
  expect(sheet(0, details({ inRange: false, inBuildReach: false }))).not.toContain('Trop loin pour défricher');
});
