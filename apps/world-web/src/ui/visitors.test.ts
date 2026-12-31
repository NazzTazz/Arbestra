import { describe, expect, it } from 'vitest';
import type { Visitor, Voyage } from '@arbestra/contracts';
import {
  canOffer,
  departureOptions,
  lookoutOf,
  mealTale,
  MISSED_VISIT,
  NO_LUGGAGE,
  offeringText,
  travelPause,
  visitPages,
  voyageTale,
  waits,
} from './visitors';

const stock = [
  { code: 'wood', displayName: 'Bois', amount: 500 },
  { code: 'carrot', displayName: 'Carottes', amount: 60.7 },
];
const visitor: Visitor = {
  id: 'v',
  camp: { cellX: 1, cellY: 1 },
  arrivesAt: '2026-12-29T10:00:00.000Z',
  leavesAt: '2026-12-31T10:00:00.000Z',
  lodgedAt: null,
  lodgedBuildingId: null,
  answer: null,
  offering: [],
  offeringReceived: false,
  rumour: null,
  seenAt: null,
};
const during = Date.parse('2026-12-30T10:00:00Z'),
  after = Date.parse('2027-01-01T10:00:00Z');

describe('the bag of a cartographer', () => {
  it('offers a resource whole or not at all, the carrots of the way first', () => {
    const of = (code: string, amount: number) => canOffer(code, [{ code, displayName: code, amount }]);
    expect([of('wood', 199.9), of('wood', 200)]).toEqual([false, true]);
    expect([of('carrot', 219), of('carrot', 220)]).toEqual([false, true]);
    expect(canOffer('stone', stock)).toBe(false);
  });
  it('packs 20 carrots, and an offering only with the stop', () => {
    const packed = { restOnTheWay: true, provisions: 20 };
    expect(departureOptions(NO_LUGGAGE)).toEqual({ ...packed, stopAtNeighbours: true });
    expect(departureOptions({ stop: true, gift: 'wood' })).toEqual({
      ...packed,
      stopAtNeighbours: true,
      offering: [{ resourceCode: 'wood', amount: 200 }],
    });
    expect(departureOptions({ stop: false, gift: 'wood' })).toEqual(packed);
  });
});

describe('the Grimoire', () => {
  it('says nothing of a visitor still waiting, then what became of it', () => {
    expect(waits(visitor, during)).toBe(true);
    expect(visitPages([visitor], [], 'home', during)).toEqual([]);
    expect(visitPages([visitor], [], 'home', after)[0]!.description).toBe(MISSED_VISIT);
    expect(visitPages([{ ...visitor, seenAt: visitor.arrivesAt }], [], 'home', after)[0]!.description).not.toBe(
      MISSED_VISIT,
    );
  });
  it('tells the return in the village it left, and what became of the offering', () => {
    const voyage: Voyage = {
      activityId: 'a',
      villageId: 'home',
      returnedAt: '2026-12-31T10:00:00.000Z',
      hostName: 'Valbois',
      lodged: false,
      answer: 'meal',
      offering: 'given',
    };
    expect(visitPages([], [voyage], 'elsewhere', after)).toEqual([]);
    expect(visitPages([], [voyage], 'home', after)[0]!.description).toContain('Valbois lui a offert à dîner');
    expect(voyageTale(voyage)).toContain('a trouvé preneur');
    expect(voyageTale({ ...voyage, answer: null, offering: 'returned' })).toContain('Il rapporte votre offrande');
  });
});

it('names the rock and its distance, and shows the way instead of naming it', () => {
  expect(mealTale({ resourceCode: 'stone', direction: 'north-east', distance: 120 })).toContain(
    'à environ 120 cases de son campement, « par là-bas »',
  );
  expect(mealTale(null)).not.toContain('rocher');
  const fed = {
    ...visitor,
    answer: 'meal' as const,
    rumour: { resourceCode: 'stone' as const, direction: 'north-east' as const, distance: 120 },
  };
  expect(lookoutOf(fed)).toEqual({ camp: visitor.camp, towards: { x: 1, y: -1 } });
  expect(visitPages([fed], [], 'home', after)[0]!.lookout).toEqual(lookoutOf(fed));
  expect(lookoutOf({ ...fed, rumour: null })).toBeUndefined();
});
it('lists an offering as the resources bar names it', () => {
  expect(
    offeringText(
      [
        { resourceCode: 'carrot', amount: 80 },
        { resourceCode: 'wood', amount: 120 },
      ],
      stock,
    ),
  ).toBe('80 carottes et 120 bois');
});
it('says when the cartographer camps or sleeps, and nothing while it walks', () => {
  const camp = { arrivesAt: visitor.arrivesAt, leavesAt: visitor.leavesAt };
  expect(travelPause({ camp }, during)).toContain('campe');
  expect(travelPause({ camp }, after)).toBeNull();
  expect(travelPause({ rests: [{ startsAt: camp.arrivesAt, endsAt: camp.leavesAt }] }, during)).toContain('dort');
});
