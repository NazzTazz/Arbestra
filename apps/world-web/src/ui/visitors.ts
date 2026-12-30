import {
  OFFERING_MAX_AMOUNT,
  PROVISIONS_MAX_AMOUNT,
  type Offering,
  type Rumour,
  type VillageState,
  type Visitor,
  type Voyage,
} from '@arbestra/contracts';

type Stock = Pick<VillageState['village']['resources'][number], 'code' | 'displayName' | 'amount'>;

/** Still there, and still waiting for the host. */
export const waits = (visitor: Visitor, now: number) => !visitor.answer && Date.parse(visitor.leavesAt) > now;

/** « 80 carottes et 120 bois »: names as the resources bar gives them. */
export function offeringText(offering: Offering, resources: readonly Pick<Stock, 'code' | 'displayName'>[]): string {
  const parts = offering.map(
    ({ resourceCode, amount }) =>
      `${amount} ${(resources.find((r) => r.code === resourceCode)?.displayName ?? resourceCode).toLowerCase()}`,
  );
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts.at(-1)}` : (parts[0] ?? '');
}

/** On the map, x to the east and y to the south. Never named to the player: the map turns, and this
 * world has no poles (Tristan, 29 December). The camera shows the way instead. */
export const HEADINGS: Record<Rumour['direction'], { x: number; y: number }> = {
  north: { x: 0, y: -1 },
  'north-east': { x: 1, y: -1 },
  east: { x: 1, y: 0 },
  'south-east': { x: 1, y: 1 },
  south: { x: 0, y: 1 },
  'south-west': { x: -1, y: 1 },
  west: { x: -1, y: 0 },
  'north-west': { x: -1, y: -1 },
};
/** Where to look from: the camp, towards what its visitor saw. */
export interface Lookout {
  camp: Visitor['camp'];
  towards: { x: number; y: number };
}
export const lookoutOf = (visitor: Visitor): Lookout | undefined =>
  visitor.answer === 'meal' && visitor.rumour
    ? { camp: visitor.camp, towards: HEADINGS[visitor.rumour.direction] }
    : undefined;
/** The Oracle on a meal, with what the visitor saw on its way. */
export function mealTale(rumour: Rumour | null): string {
  return rumour
    ? `Il a mangé pour trois. Entre deux bouchées, il a parlé d’un gros rocher gris, à environ ${rumour.distance} cases de son campement, « par là-bas ». Il avait l’air sérieux. Il avait surtout de la soupe dans la barbe.`
    : 'Il a mangé pour trois. Entre deux bouchées, il a parlé de la route : de l’herbe, puis encore de l’herbe. Il y a mis beaucoup de détails.';
}
export const LODGED_TALE = 'Il a plié sa tente en quatre secondes. Il a mis une heure à la faire rentrer dans son sac.';
export const OFFERING_TALE =
  'Il a posé un sac devant la porte, puis il a regardé ailleurs, très fort. Je crois que c’est pour vous.';
export const DISMISSED_TALE = 'Il a salué la mairie, l’arbre, puis la mairie encore. Et il est reparti.';
export const MISSED_VISIT = 'Un visiteur s’est présenté dans votre village, mais vous n’étiez pas là.';

/** What the Oracle says of a stop, once the cartographer is home. */
export function voyageTale(voyage: Voyage): string {
  const host = voyage.hostName ?? 'Un village qui n’existe plus';
  const welcome =
    voyage.answer === 'meal'
      ? `Votre cartographe est rentré. ${host} lui a offert à dîner${voyage.lodged ? ', et un vrai lit' : ''}. Il demande pourquoi, ici, on ne fait jamais ça.`
      : voyage.lodged
        ? `Votre cartographe est rentré. ${host} lui a prêté un lit. Depuis, il trouve le sien trop dur.`
        : voyage.answer === 'dismissed'
          ? `Votre cartographe est rentré. ${host} l’a salué de loin. De très loin.`
          : `Votre cartographe est rentré. Il a campé devant ${voyage.hostName ?? 'un village disparu'}, qui dormait. Il en a profité pour compter les étoiles. Il s’est trompé.`;
  if (voyage.offering === 'given') return `${welcome} Votre offrande a trouvé preneur.`;
  return voyage.offering === 'returned' ? `${welcome} Il rapporte votre offrande, intacte.` : welcome;
}

export const SMOKE_TALE =
  'On voit de la fumée au loin. Quelqu’un fait cuire quelque chose, ou brûle sa maison. Dans les deux cas, il faudrait aller voir.';
/** Said once when the player walks the view towards the smoke and it thins out. */
export const SMOKE_LOST = 'Oracle — On ne rattrape pas une fumée avec les yeux. Un cartographe, lui, a des jambes.';

export interface GrimoirePage {
  id: string;
  title: string;
  description: string;
  at: string;
  lookout?: Lookout | undefined;
  /** Where it happened, when the page alone would not tell. */
  place?: { cellX: number; cellY: number };
}
/** Visits received or missed and stops come home, as pages of the Grimoire. */
export function visitPages(
  visitors: readonly Visitor[],
  voyages: readonly Voyage[],
  villageId: string,
  now: number,
): GrimoirePage[] {
  const pages: GrimoirePage[] = [];
  for (const visitor of visitors) {
    if (waits(visitor, now)) continue;
    const at = Date.parse(visitor.leavesAt) > now ? visitor.arrivesAt : visitor.leavesAt;
    if (visitor.answer === 'meal')
      pages.push({
        id: visitor.id,
        title: 'Un visiteur à table',
        description: mealTale(visitor.rumour),
        at,
        lookout: lookoutOf(visitor),
      });
    else if (visitor.lodgedAt) pages.push({ id: visitor.id, title: 'Une nuit au chaud', description: LODGED_TALE, at });
    else if (visitor.answer === 'dismissed')
      pages.push({ id: visitor.id, title: 'Un visiteur de passage', description: DISMISSED_TALE, at });
    else
      pages.push({
        id: visitor.id,
        title: visitor.seenAt ? 'Un visiteur est reparti' : 'Un visiteur vous a manqué',
        description: visitor.seenAt ? 'Il a attendu deux jours, puis il a levé le camp. Sans rancune.' : MISSED_VISIT,
        at,
      });
  }
  for (const voyage of voyages)
    if (voyage.villageId === villageId)
      pages.push({
        id: voyage.activityId,
        title: 'Le retour du cartographe',
        description: voyageTale(voyage),
        at: voyage.returnedAt,
      });
  return pages;
}

/** What a cartographer takes along, as the player prepares it. */
export interface Luggage {
  stop: boolean;
  gifts: Readonly<Record<string, number>>;
  carrots: number;
}
export const NO_LUGGAGE: Luggage = { stop: true, gifts: {}, carrots: 0 };
const whole = (value: number, max: number) => Math.max(0, Math.min(max, Math.floor(value) || 0));

/** The same luggage, within what one cartographer carries and what the stock holds. */
export function fitLuggage(luggage: Luggage, resources: readonly Stock[]): Luggage {
  const stockOf = (code: string) => Math.floor(resources.find((r) => r.code === code)?.amount ?? 0),
    carrots = whole(luggage.carrots, Math.min(PROVISIONS_MAX_AMOUNT, stockOf('carrot'))),
    gifts: Record<string, number> = {};
  let room = OFFERING_MAX_AMOUNT;
  for (const [code, wanted] of Object.entries(luggage.gifts)) {
    const amount = whole(wanted, Math.min(room, stockOf(code) - (code === 'carrot' ? carrots : 0)));
    if (!amount) continue;
    gifts[code] = amount;
    room -= amount;
  }
  return { stop: luggage.stop, gifts, carrots };
}

/** The options of a departure. A tired cartographer sleeps on its way, always. */
export function departureOptions(luggage: Luggage) {
  const offering = Object.entries(luggage.gifts).map(([resourceCode, amount]) => ({ resourceCode, amount }));
  return {
    restOnTheWay: true,
    ...(luggage.carrots ? { provisions: luggage.carrots } : {}),
    ...(luggage.stop ? { stopAtNeighbours: true, ...(offering.length ? { offering } : {}) } : {}),
  };
}

type Activity = NonNullable<VillageState['science']>['activities'][number];
/** What the cartographer is doing now, when it is not walking. */
export function travelPause(activity: Pick<Activity, 'camp' | 'rests'>, now: number): string | null {
  const during = (from: string, to: string) => Date.parse(from) <= now && now < Date.parse(to);
  if (activity.camp && during(activity.camp.arrivesAt, activity.camp.leavesAt))
    return 'Il campe près d’un village inconnu. Un accueil peut avancer son retour.';
  if (activity.rests?.some((rest) => during(rest.startsAt, rest.endsAt)))
    return 'Fatigué, il a planté sa tente et il dort.';
  return null;
}
