import { expect, it, vi } from 'vitest';
import {
  desirePathsFromSyncV2,
  SYNC_V2_PRIVATE_COMPONENTS,
  SYNC_V2_KNOWLEDGE_COMPONENTS,
  visibleSyncV2Scope,
  type HeldPresentation,
  type SyncV2Batch,
  type SyncV2ReadRequest,
  type SyncV2SnapshotPage,
  type SyncV2State,
  type VillagePresentationLayers,
} from '@arbestra/contracts';
import { SyncV2Transport } from './sync-v2-transport';
import { serverClock } from './server-clock';
import { readSyncV2VillageOnce, SYNC_V2_VILLAGE_INCLUDE } from './sync-v2-initial';
import { offerIndexRevision, offersOnlyBatch } from './processing-v2';
import { SYNC_V2_SILENCE_MS, SyncV2Outdated, SyncV2SessionExpired } from './sync-v2-session';
const worldId = '11111111-1111-4111-8111-111111111111',
  villageId = '22222222-2222-4222-8222-222222222222';
const epoch = '33333333-3333-4333-8333-333333333333',
  owner = '44444444-4444-4444-8444-444444444444';
function memory(): Storage {
  const rows = new Map<string, string>();
  return {
    get length() {
      return rows.size;
    },
    clear() {
      rows.clear();
    },
    key(index) {
      return [...rows.keys()][index] ?? null;
    },
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => {
      rows.set(key, value);
    },
    removeItem: (key) => {
      rows.delete(key);
    },
  };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'retry-after': '2' } });
function bootstrap(generation: number): SyncV2Batch {
  return {
    protocol: 2,
    worldId,
    villageId,
    generation,
    observedAt: '2026-10-22T00:00:00Z',
    coverage: 'scope-snapshot',
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch },
        fromRevision: '0',
        toRevision: '4',
        // Beyond 25 components TypeScript no longer checks the literal against each branch.
        changes: SYNC_V2_PRIVATE_COMPONENTS.map((component) => ({ component, upsert: [], remove: [] })) as never,
      },
      {
        stream: { kind: 'knowledge', key: owner, epoch },
        fromRevision: '0',
        toRevision: '1',
        changes: SYNC_V2_KNOWLEDGE_COMPONENTS.map((component) => ({ component, upsert: [], remove: [] })),
      },
    ],
  };
}
it('retains the identical UUID through catch-up and reload, persists no cursors and clears only an applied receipt', async () => {
  const storage = memory(),
    posts: unknown[] = [],
    reads: unknown[] = [],
    sockets: RequestInit[] = [],
    published: unknown[] = [];
  let fail = true;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream')) {
      sockets.push(init!);
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read')) {
      reads.push(JSON.parse(String(init?.body)));
      return json(bootstrap(generation));
    }
    const command = JSON.parse(String(init?.body));
    posts.push(command);
    if (fail) return json({ code: 'SCOPE_CATCHING_UP', message: 'Rattrapage en cours' }, 503);
    return json({
      protocol: 2,
      worldId,
      villageId,
      commandId: command.commandId,
      status: 'applied',
      commandTime: '2026-10-22T00:00:01Z',
      result: { orderId: epoch },
    });
  };
  const options = {
    storage,
    request,
    publish: (state: unknown) => published.push(state),
    expired: () => {
      throw Error('Unexpected expiration');
    },
  };
  const first = new SyncV2Transport('aube', worldId, villageId, options);
  const command = {
    commandId: '55555555-5555-4555-8555-555555555555',
    action: 'start' as const,
    buildingId: epoch,
    lots: 2,
    workerCount: 1,
  };
  await first.start(true);
  await expect(first.processing(command)).rejects.toMatchObject({ code: 'SCOPE_CATCHING_UP', retryAfterMs: 2000 });
  expect(first.pending()).toEqual([command]);
  expect(storage.length).toBe(1);
  expect(storage.getItem(storage.key(0)!)).not.toMatch(/revision|cursor|epoch/);
  first.close();
  const second = new SyncV2Transport('aube', worldId, villageId, options);
  try {
    await second.start(true);
    expect(second.pending()).toEqual([command]);
    fail = false;
    await second.processing(second.pending()[0]!);
    expect(posts).toEqual([command, command]);
    expect(second.pending()).toEqual([]);
    expect(storage.length).toBe(0);
    expect(reads).toMatchObject([{ cursors: [] }, { cursors: [] }]);
    expect(sockets.every((socket) => new Headers(socket.headers).get('x-arbestra-protocol') === '2')).toBe(true);
    expect(published).toHaveLength(2);
  } finally {
    second.close();
  }
});
it('recovers applied receipts after reload, keeps unknown ones and forgets a business refusal', async () => {
  const storage = memory(),
    receiptReads: unknown[] = [];
  const applied = { commandId: '66666666-6666-4666-8666-666666666666', action: 'pause' as const, orderId: epoch };
  const unknown = { commandId: '77777777-7777-4777-8777-777777777777', action: 'cancel' as const, orderId: epoch };
  const refused = {
    commandId: '88888888-8888-4888-8888-888888888888',
    action: 'resume' as const,
    orderId: epoch,
    workerCount: 1,
  };
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read')) return json(bootstrap(generation));
    if (String(url).endsWith('/commands/receipts/read')) {
      receiptReads.push(JSON.parse(String(init?.body)));
      return json({
        worldId,
        villageId,
        receipts: [
          {
            family: 'processing',
            commandId: applied.commandId,
            status: 'applied',
            commandTime: '2026-10-22T00:00:01Z',
            result: { orderId: epoch },
          },
        ],
      });
    }
    return json({ code: 'PROCESSING_ORDER_NOT_RUNNING', message: 'Commande non active.' }, 409);
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage,
    request,
    publish: () => undefined,
    expired: () => {
      throw Error('Unexpected expiration');
    },
  });
  try {
    await transport.start(true);
    const key = `arbestra:pending-processing:aube:${villageId}`;
    storage.setItem(key, JSON.stringify([applied, unknown]));
    expect(await transport.recover()).toEqual([unknown]);
    expect(receiptReads).toEqual([
      {
        commands: [
          { family: 'processing', commandId: applied.commandId },
          { family: 'processing', commandId: unknown.commandId },
        ],
      },
    ]);
    await expect(transport.processing(refused)).rejects.toMatchObject({
      status: 409,
      code: 'PROCESSING_ORDER_NOT_RUNNING',
    });
    expect(transport.pending()).toEqual([unknown]);
    transport.forget(unknown.commandId);
    expect(transport.pending()).toEqual([]);
    expect(storage.length).toBe(0);
    expect(await transport.recover()).toEqual([]);
    expect(receiptReads).toHaveLength(1);
  } finally {
    transport.close();
  }
});
it('calls the browser fetch without rebinding it to the transport', async () => {
  // Browsers reject fetch invoked as a method of another object.
  const calls: string[] = [];
  vi.stubGlobal('fetch', function (this: unknown, url: RequestInfo | URL, init?: RequestInit) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    calls.push(String(url));
    if (String(url).endsWith('/sync/stream'))
      return Promise.resolve(new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } }));
    return Promise.resolve(json(bootstrap(Number(new Headers(init?.headers).get('x-arbestra-generation')))));
  });
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    publish: () => undefined,
    expired: () => undefined,
  });
  try {
    await transport.start();
    await vi.waitFor(() => expect(calls.some((url) => url.endsWith('/sync/stream'))).toBe(true));
    expect(calls[0]).toMatch(/\/bootstrap\?generation=\d+$/);
  } finally {
    transport.close();
    vi.unstubAllGlobals();
  }
});
it('opens a world-level bootstrap with the village of the snapshot and hands the session to a new owner', async () => {
  const urls: string[] = [];
  const request: typeof fetch = async (url, init) => {
    urls.push(String(url));
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read'))
      return json({
        ...bootstrap(generation),
        coverage: 'delta',
        groups: [
          { stream: { kind: 'village', key: villageId, epoch }, fromRevision: '4', toRevision: '5', changes: [] },
        ],
      });
    return json(bootstrap(generation));
  };
  const first: unknown[] = [],
    second: unknown[] = [];
  const transport = await SyncV2Transport.bootstrapWorld('aube', {
    storage: memory(),
    request,
    include: ['knowledge'],
    publish: (state) => first.push(state),
    expired: () => undefined,
  });
  try {
    expect(urls[0]).toMatch(/^\/api\/worlds\/aube\/village\/bootstrap\?generation=\d+&include=knowledge$/);
    expect([transport.worldId, transport.villageId]).toEqual([worldId, villageId]);
    expect(first).toHaveLength(1);
    transport.rebind({ publish: (state) => second.push(state), expired: () => undefined });
    await transport.refresh();
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
  } finally {
    transport.close();
  }
});
it('reads the clock of the server as a message arrives, not when a slow read of the presentation ends', async () => {
  vi.useFakeTimers({ now: Date.parse('2030-01-01T00:00:00Z') });
  const observed = vi.spyOn(serverClock, 'observe'),
    presentation = vi.fn(async () => {
      vi.advanceTimersByTime(22_000);
      return json({}, 503);
    });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/presentation')) return presentation();
    const batch = bootstrap(Number(new Headers(init?.headers).get('x-arbestra-generation')));
    // This computer is 18 s slow.
    return json({ ...batch, observedAt: new Date(Date.now() + 18_000).toISOString() });
  });
  try {
    await expect(readSyncV2VillageOnce('aube')).rejects.toThrow();
    expect(presentation).toHaveBeenCalled();
    expect(observed).toHaveBeenCalledTimes(1);
    expect(serverClock.offsetMs).toBe(18_000);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    observed.mockRestore();
  }
});
it('names the layers it holds, takes the others, and asks for the one it no longer holds', async () => {
  const version = (letter: string) => letter.repeat(64);
  const full: VillagePresentationLayers = {
    protocol: 2,
    worldId,
    villageId,
    observedAt: '2026-12-25T12:00:00.000Z',
    ground: {
      version: version('a'),
      data: { originCellX: 0, originCellY: 0, width: 1, height: 1, terrainCodes: [1], elevations: [0] },
    },
    resources: { version: version('b'), data: [] },
    cells: {
      version: version('c'),
      data: [{ cellX: 0, cellY: 0, canBuild: true, footprint: null, displaysBuilding: false }],
    },
    market: { unlocked: false, deliveryMs: 1000, commissionPercent: 30, resources: [] },
  };
  const omit = <T>(layer: { version: string; data: T }) => ({ ...layer, data: null });
  const urls: string[] = [],
    answers: Array<() => unknown> = [];
  const request: typeof fetch = async (url) => {
    urls.push(String(url).split('/presentation/layers')[1]!);
    const answer = answers.shift()!();
    return answer instanceof Response ? answer : json(answer);
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  let held: HeldPresentation | null = null;
  const read = async (...replies: Array<() => unknown>) => {
    urls.length = 0;
    answers.push(...replies);
    held = await transport.presentation(() => held);
    expect(answers).toHaveLength(0);
    return held;
  };
  try {
    const first = await read(() => full);
    expect(urls).toEqual(['']);
    const named = `?ground=${version('a')}&resources=${version('b')}&cells=${version('c')}`;
    const cut = await read(() => ({
      ...full,
      ground: omit(full.ground),
      cells: omit(full.cells),
      resources: { version: version('d'), data: [] },
    }));
    expect(urls).toEqual([named]);
    expect(cut.presentation.cells).toBe(first.presentation.cells);
    expect(cut.versions.resources).toBe(version('d'));
    // A footprint shown while the read is on its way: the omitted cells are no longer the ones held.
    const placed = await read(
      () => {
        const versions = { ...held!.versions };
        delete versions.cells;
        held = { ...held!, versions };
        return {
          ...full,
          ground: omit(full.ground),
          resources: { version: version('d'), data: null },
          cells: omit(full.cells),
        };
      },
      () => ({ ...full, ground: omit(full.ground), resources: { version: version('d'), data: null } }),
    );
    expect(urls).toEqual([
      named.replace(version('b'), version('d')),
      `?ground=${version('a')}&resources=${version('d')}`,
    ]);
    expect(placed.versions).toEqual({ ground: version('a'), resources: version('d'), cells: version('c') });
    expect(placed.presentation.region).toBe(cut.presentation.region);
    // A server that keeps omitting what was never named is not asked for ever.
    const kept = held;
    held = null;
    const omitted = () => ({ ...full, cells: omit(full.cells) });
    await expect(read(omitted, omitted, omitted)).rejects.toThrow('Présentation incomplète.');
    expect(urls).toEqual(['', '', '']);
    held = kept;
    // The next read after a footprint of our own asks for the cells alone.
    held = { ...placed, versions: { ground: version('a'), resources: version('b') } };
    await read(() => ({ ...full, ground: omit(full.ground), resources: omit(full.resources) }));
    expect(urls).toEqual([`?ground=${version('a')}&resources=${version('b')}`]);
    // A refusal or an answer for another village changes nothing.
    const before = held;
    await expect(read(() => json({ code: 'NAVIGATION_BUSY' }, 503))).rejects.toMatchObject({ status: 503 });
    await expect(read(() => ({ ...full, villageId: owner }))).rejects.toThrow('Présentation invalide.');
    await expect(read(() => json({}, 401))).rejects.toBeInstanceOf(SyncV2SessionExpired);
    expect(held).toBe(before);
  } finally {
    transport.close();
  }
});
it('follows the shared offer index: bootstrap with offers, then a stream delta moves its revision alone', async () => {
  const offers = (from: string, to: string): SyncV2Batch['groups'][number] => ({
    stream: { kind: 'offers', key: 'all', epoch },
    fromRevision: from,
    toRevision: to,
    changes: [{ component: 'offerIndex', upsert: [{ id: '*', invalidate: 'offer-pages' }], remove: [] }],
  });
  const urls: string[] = [];
  const request: typeof fetch = async (url, init) => {
    urls.push(String(url));
    if (String(url).endsWith('/sync/stream')) {
      // The server's wake: an offers-only delta, no offer in it.
      const delta: SyncV2Batch = {
        protocol: 2,
        worldId,
        villageId,
        generation: (JSON.parse(String(init?.body)) as SyncV2ReadRequest).generation,
        observedAt: '2026-11-02T10:00:05Z',
        coverage: 'delta',
        // Like the server's: every subscribed stream is listed, the unchanged ones empty.
        groups: [
          { stream: { kind: 'village', key: villageId, epoch }, fromRevision: '4', toRevision: '4', changes: [] },
          offers('2', '3'),
        ],
      };
      return new Response(`event: batch\ndata: ${JSON.stringify(delta)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    const first = bootstrap(Number(new Headers(init?.headers).get('x-arbestra-generation')));
    return json({ ...first, groups: [...first.groups, offers('0', '2')] });
  };
  const published: Array<{ revision: string | null; offersOnly: boolean }> = [];
  const transport = await SyncV2Transport.bootstrapWorld('aube', {
    storage: memory(),
    request,
    include: ['knowledge', 'offers'],
    publish: (state, _at, batch) =>
      published.push({ revision: offerIndexRevision(state), offersOnly: offersOnlyBatch(batch) }),
    expired: () => undefined,
  });
  try {
    expect(urls[0]).toMatch(/\/village\/bootstrap\?generation=\d+&include=knowledge,offers$/);
    expect(published[0]).toEqual({ revision: `${epoch}:2`, offersOnly: false });
    await vi.waitFor(() => expect(published).toHaveLength(2));
    expect(published[1]).toEqual({ revision: `${epoch}:3`, offersOnly: true });
    // The session took the component as is: no snapshot reread was needed.
    expect(urls.filter((url) => url.endsWith('/sync/read'))).toHaveLength(0);
  } finally {
    transport.close();
  }
});
// The village no longer subscribes to `desire` (decision 26); the transport keeps the mechanics until
// slice C, asked for explicitly here.
const WITH_DESIRE = [...SYNC_V2_VILLAGE_INCLUDE, 'desire'] as const;
it('subscribes to the desire chunks the server resolves, keeps them on every reconnect and derives their cells', async () => {
  const cell = (cellX: number, cellY: number, east: boolean, south: boolean) => ({
    id: `${cellX},${cellY}`,
    cellX,
    cellY,
    east,
    south,
  });
  const desire = (
    key: string,
    from: string,
    to: string,
    upsert: Array<ReturnType<typeof cell> & { southEast?: true; southWest?: true }>,
    remove: string[] = [],
  ): SyncV2Batch['groups'][number] => ({
    stream: { kind: 'desire', key, epoch },
    fromRevision: from,
    toRevision: to,
    changes: [{ component: 'desirePaths', upsert, remove }],
  });
  const urls: string[] = [],
    reconnects: SyncV2ReadRequest[] = [];
  const request: typeof fetch = async (url, init) => {
    urls.push(String(url));
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/stream')) {
      const body = JSON.parse(String(init?.body)) as SyncV2ReadRequest;
      reconnects.push(body);
      // The server's delta: a second edge of a cell of the seam chunk, a diagonal one (R2a), and a cell that left the other.
      const delta: SyncV2Batch = {
        protocol: 2,
        worldId,
        villageId,
        generation: body.generation,
        observedAt: '2026-11-15T10:00:05Z',
        coverage: 'delta',
        groups: [
          { stream: { kind: 'village', key: villageId, epoch }, fromRevision: '4', toRevision: '4', changes: [] },
          desire('0,0', '2', '3', [], ['3,5']),
          desire('63,31', '1', '2', [
            cell(2047, 1023, true, true),
            { ...cell(2046, 1023, false, true), southWest: true },
          ]),
        ],
      };
      return new Response(`event: batch\ndata: ${JSON.stringify(delta)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    const first = bootstrap(generation);
    return json({
      ...first,
      groups: [
        ...first.groups,
        desire('0,0', '0', '2', [cell(3, 5, true, false)]),
        desire('63,31', '0', '1', [cell(2047, 1023, true, false)]),
        desire('1,0', '0', '0', []),
      ],
    });
  };
  const published: SyncV2State[] = [];
  expect(SYNC_V2_VILLAGE_INCLUDE).not.toContain('desire');
  const transport = await SyncV2Transport.bootstrapWorld('aube', {
    storage: memory(),
    request,
    include: WITH_DESIRE,
    publish: (state) => published.push(state),
    expired: () => undefined,
  });
  try {
    // One bootstrap carries the village stream, the shared ones and every desire chunk.
    expect(urls[0]).toMatch(/\/village\/bootstrap\?generation=\d+&include=knowledge,manifest,traffic,offers,desire$/);
    expect([...published[0]!.scopes.keys()].filter((key) => key.startsWith('desire:')).sort()).toEqual([
      'desire:0,0',
      'desire:1,0',
      'desire:63,31',
    ]);
    expect([...desirePathsFromSyncV2(published[0]!)]).toEqual([
      ['3,5', { cellX: 3, cellY: 5, east: true, south: false }],
      ['2047,1023', { cellX: 2047, cellY: 1023, east: true, south: false }],
    ]);
    // The stream reopens with every scope it holds, desire chunks and their cursors included.
    await vi.waitFor(() => expect(published).toHaveLength(2));
    const scopes = reconnects[0]!.scopes.filter((scope) => scope.kind === 'desire');
    expect(scopes).toEqual(
      expect.arrayContaining([
        { kind: 'desire', key: '0,0' },
        { kind: 'desire', key: '1,0' },
        { kind: 'desire', key: '63,31' },
      ]),
    );
    expect(reconnects[0]!.cursors.filter((cursor) => cursor.kind === 'desire')).toEqual(
      expect.arrayContaining([
        { kind: 'desire', key: '0,0', epoch, revision: '2' },
        { kind: 'desire', key: '63,31', epoch, revision: '1' },
      ]),
    );
    // And a delta of those chunks is applied to the derived cells.
    expect([...desirePathsFromSyncV2(published[1]!)]).toEqual([
      ['2047,1023', { cellX: 2047, cellY: 1023, east: true, south: true }],
      ['2046,1023', { cellX: 2046, cellY: 1023, east: false, south: true, southWest: true }],
    ]);
  } finally {
    transport.close();
  }
});
it('applies a placement ACK through the session and refuses a foreign confirmation', async () => {
  const commandId = '99999999-9999-4999-8999-999999999999',
    buildingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  let foreign = false;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read')) return json(bootstrap(generation));
    expect(new Headers(init?.headers).get('x-arbestra-protocol')).toBe('2');
    return json(
      {
        protocol: 2,
        worldId,
        villageId,
        commandId: foreign ? owner : commandId,
        status: 'applied',
        commandTime: '2026-10-22T00:00:01.000Z',
        result: { buildingId },
        effects: {
          protocol: 2,
          worldId,
          villageId,
          generation,
          observedAt: '2026-10-22T00:00:01.000Z',
          coverage: 'effects',
          groups: [
            {
              stream: { kind: 'village', key: villageId, epoch },
              fromRevision: '5',
              toRevision: '5',
              changes: [
                {
                  component: 'resources',
                  upsert: [
                    {
                      code: 'wood',
                      displayName: 'Bois',
                      iconKey: 'wood',
                      amount: 1900,
                      productionPerHour: 0,
                      productionUpdatedAt: null,
                    },
                  ],
                  remove: [],
                },
              ],
            },
          ],
        },
      },
      201,
    );
  };
  const published: Array<{ batch: SyncV2Batch }> = [];
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: (_state, _at, batch) => published.push({ batch }),
    expired: () => undefined,
  });
  const body = {
    commandId,
    buildingType: 'dwelling',
    anchorCellX: 1,
    anchorCellY: 1,
    cells: [{ cellX: 1, cellY: 1 }],
    expectedCosts: [],
    quarterTurns: 0,
    houseVariant: 'logs' as const,
  };
  try {
    await transport.start(true);
    expect(await transport.construct(body)).toMatchObject({ result: { buildingId } });
    expect(published.at(-1)!.batch.coverage).toBe('effects');
    foreign = true;
    await expect(transport.construct(body)).rejects.toThrow('Confirmation de construction invalide.');
  } finally {
    transport.close();
  }
});

it('reopens a new generation when a stream epoch was replaced, instead of rereading the same snapshot forever', async () => {
  const replaced = '66666666-6666-4666-8666-666666666666';
  const withEpoch = (batch: SyncV2Batch, value: string): SyncV2Batch => ({
    ...batch,
    groups: batch.groups.map((group) =>
      group.stream.kind === 'village' ? { ...group, stream: { ...group.stream, epoch: value } } : group,
    ),
  });
  const bootstraps: number[] = [],
    reads: number[] = [],
    published: Array<{ epoch: string | undefined; generation: number }> = [];
  let streams = 0,
    current = epoch;
  const request: typeof fetch = async (url, init) => {
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation') ?? 0);
    if (String(url).endsWith('/sync/stream')) {
      // The first stream reports that its scope was replaced (new epoch).
      if (streams++ === 0) {
        current = replaced;
        return new Response('event: reset\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } });
      }
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (String(url).endsWith('/sync/read')) {
      reads.push(body.generation);
      return json(withEpoch(bootstrap(body.generation), current));
    }
    const query = Number(new URL(String(url), 'http://x').searchParams.get('generation'));
    bootstraps.push(query || generation);
    return json(withEpoch(bootstrap(query || generation), current));
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: (state) =>
      published.push({
        epoch: state.scopes.get(`village:${villageId}`)?.epoch,
        generation: state.generation,
      }),
    expired: () => {
      throw Error('Unexpected expiration');
    },
  });
  try {
    await transport.start();
    await vi.waitFor(() => expect(published.at(-1)?.epoch).toBe(replaced), { timeout: 1000 });
    // One snapshot attempt in the old generation, then a full bootstrap in a new one.
    expect(bootstraps).toHaveLength(2);
    expect(bootstraps[1]).toBeGreaterThan(bootstraps[0]!);
    expect(reads).toHaveLength(1);
    expect(published.at(-1)?.generation).toBe(bootstraps[1]);
    expect(transport.generation).toBe(bootstraps[1]);
  } finally {
    transport.close();
  }
});

it('reopens a stream gone silent without an error, from the applied cursors, and keeps one that only beats', async () => {
  // An API restarted behind a proxy, a laptop back from sleep: the socket stays open and carries nothing more.
  vi.useFakeTimers();
  const streams: Array<{ cursors: string[]; send: (wire: string) => void; cancelled: boolean }> = [];
  const request: typeof fetch = async (url, init) => {
    if (!String(url).endsWith('/sync/stream')) return json(bootstrap(transport.generation));
    const read = JSON.parse(String(init?.body)) as SyncV2ReadRequest;
    const stream: (typeof streams)[number] = {
      cursors: read.cursors.map((cursor) => cursor.revision),
      send: () => undefined,
      cancelled: false,
    };
    streams.push(stream);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream.send = (wire) => controller.enqueue(new TextEncoder().encode(wire));
      },
      cancel() {
        stream.cancelled = true;
      },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  };
  const transport: SyncV2Transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => {
      throw Error('Unexpected expiration');
    },
  });
  try {
    await transport.start();
    await vi.advanceTimersByTimeAsync(0);
    // The server beats every 30 s when nothing is published: that stream is alive.
    for (let beat = 0; beat < 10; beat++) {
      await vi.advanceTimersByTimeAsync(30_000);
      streams[0]!.send('event: heartbeat\ndata: {}\n\n');
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(streams).toHaveLength(1);
    expect(streams[0]!.cancelled).toBe(false);
    // Then nothing more: two beats missed, and it is opened again where the state stands.
    await vi.advanceTimersByTimeAsync(SYNC_V2_SILENCE_MS + 2000);
    expect(streams[0]!.cancelled).toBe(true);
    expect(streams).toHaveLength(2);
    expect(streams[1]!.cursors).toEqual(streams[0]!.cursors);
    // A closed transport leaves no clock behind.
    transport.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    transport.close();
    vi.useRealTimers();
  }
});
it('resubscribes on demand with one new generation and one stream, however often it is asked meanwhile', async () => {
  // T3c: the desire chunks are the ones the server resolves at a bootstrap, so a window that grew
  // needs another. The old session's listener must not outlive it (it would fight the new one for
  // the stream every 2 s).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const bootstraps: Array<{ generation: number; include: string | null }> = [];
  let opened = 0,
    open = 0;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream')) {
      opened++;
      open++;
      return new Response(
        new ReadableStream({
          start(controller) {
            init!.signal!.addEventListener('abort', () => {
              open--;
              controller.close();
            });
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }
    const query = new URL(String(url), 'http://x').searchParams;
    bootstraps.push({ generation: Number(query.get('generation')), include: query.get('include') });
    return json(bootstrap(Number(query.get('generation'))));
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    include: WITH_DESIRE,
    publish: () => undefined,
    expired: () => {
      throw Error('Unexpected expiration');
    },
  });
  try {
    await transport.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toBe(1);
    const first = transport.generation;
    const asked = transport.resubscribe();
    // A second request while the first is in flight is the same one.
    expect(transport.resubscribe()).toBe(asked);
    await asked;
    expect(bootstraps).toHaveLength(2);
    expect(bootstraps[1]!.generation).toBeGreaterThan(first);
    expect(transport.generation).toBe(bootstraps[1]!.generation);
    expect(bootstraps[1]!.include?.split(',')).toContain('desire');
    // Minutes later still one stream per session, the old listener gone: no reconnection storm.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(opened).toBe(2);
    expect(open).toBe(1);
    // Asked again once it is over, it reopens again; closed, it asks for nothing.
    await transport.resubscribe();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bootstraps).toHaveLength(3);
    expect(opened).toBe(3);
    expect(open).toBe(1);
    transport.close();
    await transport.resubscribe();
    expect(bootstraps).toHaveLength(3);
  } finally {
    transport.close();
    vi.useRealTimers();
  }
});

it('sends upgrades and expansions on the V2 contract to their building routes', async () => {
  const paths: string[] = [];
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read')) return json(bootstrap(generation));
    paths.push(String(url).replace(/.*villages\/[^/]+/, ''));
    expect(new Headers(init?.headers).get('x-arbestra-protocol')).toBe('2');
    const body = JSON.parse(String(init?.body));
    return json({
      protocol: 2,
      worldId,
      villageId,
      commandId: body.commandId,
      status: 'applied',
      commandTime: '2026-10-23T00:00:00Z',
      result: { buildingId: epoch },
    });
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  try {
    await transport.start(true);
    const command = '77777777-7777-4777-8777-777777777777';
    await expect(
      transport.upgrade(epoch, { commandId: command, expectedCosts: [], expectedLevel: 2 }),
    ).resolves.toMatchObject({
      result: { buildingId: epoch },
    });
    await expect(
      transport.expand(epoch, { commandId: command, cells: [{ cellX: 1, cellY: 2 }], expectedCosts: [] }),
    ).resolves.toMatchObject({ commandId: command });
    expect(paths).toEqual([`/buildings/${epoch}/upgrade`, `/buildings/${epoch}/expansions`]);
  } finally {
    transport.close();
  }
});

it('sends bodyless gestures with their identity in a header and refuses a foreign confirmation', async () => {
  const sent: Array<{ path: string; command: string | null; body: unknown }> = [];
  let foreign = false;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const headers = new Headers(init?.headers);
    if (String(url).endsWith('/sync/read')) return json(bootstrap(Number(headers.get('x-arbestra-generation'))));
    const commandId = headers.get('x-arbestra-command');
    sent.push({
      path: String(url).replace(/.*villages\/[^/]+/, ''),
      command: commandId,
      body: JSON.parse(String(init?.body)),
    });
    return json({
      protocol: 2,
      worldId,
      villageId: foreign ? worldId : villageId,
      commandId,
      status: 'applied',
      commandTime: '2026-10-23T00:00:00Z',
    });
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  try {
    await transport.start(true);
    const command = '88888888-8888-4888-8888-888888888888';
    await expect(transport.discoverSupplies(epoch, command)).resolves.toMatchObject({ commandId: command });
    await expect(transport.discoverCatEyes(command)).resolves.toMatchObject({ status: 'applied' });
    await transport.science({ action: 'train', buildingId: epoch }, command);
    expect(sent).toEqual([
      { path: `/buildings/${epoch}/discover-supplies`, command, body: {} },
      { path: '/discover-cat-eyes', command, body: {} },
      { path: '/science', command, body: { action: 'train', buildingId: epoch } },
    ]);
    foreign = true;
    await expect(transport.discoverCatEyes(command)).rejects.toThrow('Confirmation de commande invalide.');
  } finally {
    transport.close();
  }
});

it('routes worksite changes', async () => {
  const paths: string[] = [];
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const headers = new Headers(init?.headers);
    if (String(url).endsWith('/sync/read')) return json(bootstrap(Number(headers.get('x-arbestra-generation'))));
    paths.push(String(url).replace(/.*villages\/[^/]+/, ''));
    return json({
      protocol: 2,
      worldId,
      villageId,
      commandId: headers.get('x-arbestra-command'),
      status: 'applied',
      commandTime: '2026-10-24T00:00:00Z',
    });
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  try {
    await transport.start(true);
    const commandId = '99999999-9999-4999-8999-999999999999';
    await transport.changeWorksite(epoch, { commandId, action: 'pause' });
    expect(paths).toEqual([`/worksites/${epoch}`]);
  } finally {
    transport.close();
  }
});

it('rereads the other streams right after a gesture confirmation (science lives in knowledge)', async () => {
  let reads = 0;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const headers = new Headers(init?.headers);
    if (String(url).endsWith('/sync/read')) {
      reads++;
      return json(bootstrap(Number(headers.get('x-arbestra-generation'))));
    }
    return json({
      protocol: 2,
      worldId,
      villageId,
      commandId: headers.get('x-arbestra-command'),
      status: 'applied',
      commandTime: '2026-10-24T00:00:00Z',
    });
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  try {
    await transport.start(true);
    const before = reads;
    await transport.science({ action: 'train', buildingId: epoch }, '12121212-1212-4212-8212-121212121212');
    await vi.waitFor(() => expect(reads).toBe(before + 1));
  } finally {
    transport.close();
  }
});

function tooLargeTransport(retryAfter: string | null) {
  const readTimes: number[] = [],
    notices: Array<number | null> = [];
  let large = true;
  const request: typeof fetch = async (url, init) => {
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation') ?? 0);
    if (String(url).endsWith('/sync/stream'))
      return new Response('event: reset\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    if (String(url).endsWith('/sync/read')) {
      readTimes.push(Date.now());
      if (large)
        return new Response(JSON.stringify({ code: 'SYNC_SCOPE_TOO_LARGE', message: 'Trop grand' }), {
          status: 503,
          headers: { 'content-type': 'application/json', ...(retryAfter ? { 'retry-after': retryAfter } : {}) },
        });
    }
    return json(bootstrap(generation));
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
    onScopeTooLarge: (retryInMs: number | null) => notices.push(retryInMs),
  } as ConstructorParameters<typeof SyncV2Transport>[3]);
  return { transport, readTimes, notices, recover: () => (large = false) };
}

it('spaces snapshot rereads by Retry-After when the village is too large, flags it and recovers', async () => {
  vi.useFakeTimers();
  const { transport, readTimes, notices, recover } = tooLargeTransport('60');
  try {
    await transport.start();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    // A 2 s loop would make about 150 reads; Retry-After 60 allows about 5.
    expect(readTimes.length).toBeGreaterThanOrEqual(2);
    expect(readTimes.length).toBeLessThanOrEqual(6);
    for (let index = 1; index < readTimes.length; index++)
      expect(readTimes[index]! - readTimes[index - 1]!).toBeGreaterThanOrEqual(60_000);
    expect(notices.length).toBeGreaterThan(0);
    expect(notices.every((value) => value === 60_000)).toBe(true);
    recover();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(notices.at(-1)).toBeNull();
    const settled = readTimes.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(readTimes.length).toBeLessThanOrEqual(settled + 5);
  } finally {
    transport.close();
    vi.useRealTimers();
  }
});

it('backs off with a growing bounded delay when Retry-After is missing on a too large village', async () => {
  vi.useFakeTimers();
  const { transport, readTimes, notices } = tooLargeTransport(null);
  try {
    await transport.start();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(readTimes.length).toBeLessThanOrEqual(10);
    const gaps = readTimes.slice(1).map((time, index) => time - readTimes[index]!);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(15_000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(60_000);
    expect(gaps.at(-1)).toBe(60_000);
    expect(notices.every((value) => value !== null && value >= 15_000 && value <= 60_000)).toBe(true);
  } finally {
    transport.close();
    vi.useRealTimers();
  }
});

it('spaces stream reopenings by Retry-After when the stream itself is refused as too large', async () => {
  vi.useFakeTimers();
  const opens: number[] = [],
    notices: Array<number | null> = [];
  const request: typeof fetch = async (url, init) => {
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation') ?? 0);
    if (String(url).endsWith('/sync/stream')) {
      opens.push(Date.now());
      return new Response(JSON.stringify({ code: 'SYNC_SCOPE_TOO_LARGE', message: 'Trop grand' }), {
        status: 503,
        headers: { 'content-type': 'application/json', 'retry-after': '60' },
      });
    }
    return json(bootstrap(generation));
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
    onScopeTooLarge: (retryInMs: number | null) => notices.push(retryInMs),
  } as ConstructorParameters<typeof SyncV2Transport>[3]);
  try {
    await transport.start();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    // Opening the stream every 2 s would make about 150 attempts.
    expect(opens.length).toBeLessThanOrEqual(6);
    for (let index = 1; index < opens.length; index++)
      expect(opens[index]! - opens[index - 1]!).toBeGreaterThanOrEqual(60_000);
    expect(notices).toContain(60_000);
  } finally {
    transport.close();
    vi.useRealTimers();
  }
});

const epochB = '99999999-9999-4999-8999-999999999999';
const plot = (x: number) => ({
  id: `${x},0`,
  buildingId: epoch,
  cellX: x,
  cellY: 0,
  amount: x,
  capacity: 600,
  productionPerHour: 60,
  productionUpdatedAt: '2026-10-22T00:00:00.000Z',
});
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => plot(from + index));
/** One page of a paged private snapshot; the first one also lists the
 * whole registry and the complete knowledge scope. */
function snapshotPage(
  generation: number,
  options: { epoch?: string; revision?: string; first?: boolean; plots: ReturnType<typeof range>; next: string | null },
): SyncV2SnapshotPage {
  const village = {
    stream: { kind: 'village' as const, key: villageId, epoch: options.epoch ?? epoch },
    fromRevision: '0',
    toRevision: options.revision ?? '4',
    changes: options.first
      ? SYNC_V2_PRIVATE_COMPONENTS.map((component) => ({
          component,
          upsert: component === 'gardenPlots' ? options.plots : [],
          remove: [],
        }))
      : [{ component: 'gardenPlots' as const, upsert: options.plots, remove: [] }],
  } as SyncV2SnapshotPage['groups'][number];
  return {
    protocol: 2,
    worldId,
    villageId,
    generation,
    observedAt: '2026-10-22T00:00:00Z',
    coverage: 'scope-snapshot-page',
    next: options.next,
    groups: options.first ? [village, bootstrap(generation).groups[1]!] : [village],
  };
}
function catchUp(generation: number, from: string, to: string, epochValue = epoch): SyncV2Batch {
  return {
    protocol: 2,
    worldId,
    villageId,
    generation,
    observedAt: '2026-10-22T00:00:05Z',
    coverage: 'delta',
    groups: [
      {
        stream: { kind: 'village', key: villageId, epoch: epochValue },
        fromRevision: from,
        toRevision: to,
        changes:
          from === to
            ? []
            : [
                {
                  component: 'identity',
                  upsert: [{ id: villageId, name: 'Après les pages', anchorCellX: 1, anchorCellY: 2 }],
                  remove: [],
                },
                { component: 'gardenPlots', upsert: [], remove: ['0,0'] },
              ],
      },
      { stream: { kind: 'knowledge', key: owner, epoch }, fromRevision: '1', toRevision: '1', changes: [] },
    ],
  };
}
type Read = { url: string; body: SyncV2ReadRequest | null; pages: boolean };
/** Serves the bootstrap, sync reads and an idle stream from `answer`. */
function pagingTransport(answer: (read: Read, generation: number) => Promise<Response> | Response) {
  const reads: Read[] = [],
    published: Array<{ state: SyncV2State; batch: SyncV2Batch }> = [];
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const headers = new Headers(init?.headers);
    const read = {
      url: String(url),
      body: init?.body ? (JSON.parse(String(init.body)) as SyncV2ReadRequest) : null,
      pages: headers.get('x-arbestra-sync-pages') === '1',
    };
    reads.push(read);
    return answer(read, Number(headers.get('x-arbestra-generation')));
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: (state, _observedAt, batch) => published.push({ state, batch }),
    expired: () => undefined,
  });
  return { transport, reads, published };
}
const plotsOf = (state: SyncV2State) =>
  [...visibleSyncV2Scope(state.scopes.get(`village:${villageId}`)!).keys()]
    .filter((key) => key.startsWith('gardenPlots:'))
    .map((key) => key.slice('gardenPlots:'.length))
    .sort((a, b) => Number(a.split(',')[0]) - Number(b.split(',')[0]));

it('publishes a paged snapshot once, after its last page and catch-up delta, retrying a failed page', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let failures = 0,
    caughtUp = false;
  const { transport, reads, published } = pagingTransport(async (read, generation) => {
    if (read.url.includes('/bootstrap'))
      return json(snapshotPage(generation, { first: true, plots: range(0, 2), next: 'cursor-1' }));
    const after = read.body?.page?.after;
    if (after === 'cursor-1') return json(snapshotPage(generation, { plots: range(3, 5), next: 'cursor-2' }));
    if (after === 'cursor-2') {
      // The third page fails once, then succeeds with the same cursor.
      if (failures++ === 0) return json({ code: 'SYNC_BUSY', message: 'Occupé' }, 503);
      return json(snapshotPage(generation, { revision: '5', plots: range(6, 8), next: null }));
    }
    // The catch-up delta, held until the test has checked nothing was published.
    caughtUp = true;
    await gate;
    return json(catchUp(generation, '4', '6'));
  });
  try {
    const starting = transport.start();
    await vi.waitFor(() => expect(caughtUp).toBe(true), { timeout: 3000 });
    // Every page is read, and nothing is published yet.
    expect(published).toHaveLength(0);
    expect(transport.snapshot?.scopes.size ?? 0).toBe(0);
    release();
    await starting;
    expect(published).toHaveLength(1);
    const [{ state, batch }] = published as [(typeof published)[number]];
    // All pages, then the delta: a plot of page 1 removed, the name changed.
    expect(plotsOf(state)).toEqual(range(1, 8).map((row) => row.id));
    expect(visibleSyncV2Scope(state.scopes.get(`village:${villageId}`)!).get(`identity:${villageId}`)).toMatchObject({
      name: 'Après les pages',
    });
    expect(state.scopes.get(`village:${villageId}`)?.revision).toBe('6');
    expect(batch.coverage).toBe('scope-snapshot');
    expect(reads.map((read) => read.body?.page?.after ?? (read.body ? 'delta' : 'bootstrap'))).toEqual([
      'bootstrap',
      'cursor-1',
      'cursor-2',
      'cursor-2',
      'delta',
    ]);
    expect(reads.every((read) => read.pages)).toBe(true);
    // Later pages read the private scope only; the delta starts at page 1's cursors.
    expect(reads[1]!.body).toMatchObject({ scopes: [{ kind: 'village', key: villageId }], cursors: [] });
    expect(reads[4]!.body?.cursors).toEqual([
      { kind: 'village', key: villageId, epoch, revision: '4' },
      { kind: 'knowledge', key: owner, epoch, revision: '1' },
    ]);
  } finally {
    transport.close();
  }
});

it('starts over from the first page when the epoch changes mid-way, publishing only the coherent state', async () => {
  let restarts = 0,
    expired = false;
  const { transport, reads, published } = pagingTransport((read, generation) => {
    if (read.url.includes('/bootstrap'))
      return json(snapshotPage(generation, { first: true, plots: range(0, 2), next: 'old-1' }));
    const after = read.body?.page?.after;
    // The second page was read after the epoch was replaced.
    if (after === 'old-1') return json(snapshotPage(generation, { epoch: epochB, plots: range(3, 5), next: null }));
    if (after === 'new-1') {
      // The server notices it too, once: start over again.
      if (!expired) {
        expired = true;
        return json({ code: 'SYNC_SNAPSHOT_PAGE_EXPIRED', message: 'À relire' }, 409);
      }
      return json(snapshotPage(generation, { epoch: epochB, revision: '9', plots: range(13, 15), next: null }));
    }
    if (read.body?.cursors.length === 0) {
      restarts++;
      return json(
        snapshotPage(generation, { epoch: epochB, revision: '9', first: true, plots: range(10, 12), next: 'new-1' }),
      );
    }
    const village = read.body?.cursors.find((cursor) => cursor.kind === 'village');
    return json(catchUp(generation, village!.revision, village!.revision, village!.epoch));
  });
  try {
    await transport.start();
    expect(restarts).toBe(2);
    expect(published).toHaveLength(1);
    const [{ state }] = published as [(typeof published)[number]];
    expect(state.scopes.get(`village:${villageId}`)).toMatchObject({ epoch: epochB, revision: '9' });
    // No plot of the first epoch survives in the published state.
    expect(plotsOf(state)).toEqual(range(10, 15).map((row) => row.id));
    expect(reads.filter((read) => read.body?.page?.after === 'new-1')).toHaveLength(2);
  } finally {
    transport.close();
  }
});

it('publishes nothing when the session expires in the middle of a paged snapshot', async () => {
  const { transport, published } = pagingTransport((read, generation) => {
    if (read.url.includes('/bootstrap'))
      return json(snapshotPage(generation, { first: true, plots: range(0, 2), next: 'cursor-1' }));
    return json({ code: 'UNAUTHENTICATED', message: 'Session expirée' }, 401);
  });
  try {
    await expect(transport.start()).rejects.toBeInstanceOf(SyncV2SessionExpired);
    expect(published).toHaveLength(0);
    expect(transport.snapshot).toBeUndefined();
  } finally {
    transport.close();
  }
});

it('keeps a village within one page on a single complete snapshot, asking for pages without reading any', async () => {
  const { transport, reads, published } = pagingTransport((_read, generation) => json(bootstrap(generation)));
  try {
    await transport.start();
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ pages: true, body: null });
    expect(reads[0]!.url).toMatch(/\/bootstrap\?generation=\d+$/);
    expect(published).toHaveLength(1);
    expect(published[0]!.batch.coverage).toBe('scope-snapshot');
  } finally {
    transport.close();
  }
});

it('sends workforce HUD gestures on the V2 contract, applies their effects and refuses a foreign or refused one', async () => {
  const pool = {
      commandId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      resource: 'wood' as const,
      action: 'sites-up' as const,
    },
    meal = {
      commandId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      action: 'feed' as const,
      group: 'idle' as const,
    };
  const sent: Array<{ path: string; protocol: string | null; generation: string | null; body: unknown }> = [];
  const signals: AbortSignal[] = [];
  let mode: 'effects' | 'replay' | 'foreign' | 'refused' = 'effects';
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/sync/stream'))
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const headers = new Headers(init?.headers);
    const generation = Number(headers.get('x-arbestra-generation'));
    if (String(url).endsWith('/sync/read')) return json(bootstrap(generation));
    const body = JSON.parse(String(init?.body)) as { commandId: string };
    sent.push({
      path: String(url).replace(/.*villages\/[^/]+/, ''),
      protocol: headers.get('x-arbestra-protocol'),
      generation: headers.get('x-arbestra-generation'),
      body,
    });
    signals.push(init!.signal!);
    if (mode === 'refused') return json({ code: 'CARROTS_INSUFFICIENT', message: '25 carottes nécessaires.' }, 409);
    return json({
      protocol: 2,
      worldId,
      villageId: mode === 'foreign' ? worldId : villageId,
      commandId: body.commandId,
      status: 'applied',
      commandTime: '2026-11-01T00:00:01.000Z',
      result: { affected: 25, carrots: 25 },
      ...(mode === 'replay'
        ? {}
        : {
            effects: {
              protocol: 2,
              worldId,
              villageId,
              generation,
              observedAt: '2026-11-01T00:00:01.000Z',
              coverage: 'effects',
              groups: [
                {
                  stream: { kind: 'village', key: villageId, epoch },
                  fromRevision: '5',
                  toRevision: '5',
                  changes: [
                    {
                      component: 'extractionPools',
                      upsert: [
                        {
                          resource: 'wood',
                          siteCount: 2,
                          workerCap: 5,
                          mobilized: 0,
                          activeSites: 0,
                          pendingTargets: 0,
                        },
                      ],
                      remove: [],
                    },
                  ],
                },
              ],
            },
          }),
    });
  };
  const published: Array<{ batch: SyncV2Batch }> = [];
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: (_state, _at, batch) => published.push({ batch }),
    expired: () => undefined,
  });
  const poolsOf = (state: SyncV2State) =>
    [...visibleSyncV2Scope(state.scopes.get(`village:${villageId}`)!)]
      .filter(([key]) => key.startsWith('extractionPools:'))
      .map(([, value]) => value);
  try {
    await transport.start(true);
    expect(poolsOf(transport.snapshot!)).toEqual([]);
    // The command's own UUID travels in its body; the protocol and the generation in the headers.
    const confirmation = await transport.hudWorkforce({ kind: 'pool', command: pool });
    expect(confirmation).toMatchObject({ commandId: pool.commandId, status: 'applied', result: { carrots: 25 } });
    expect(sent.at(-1)).toEqual({
      path: '/extraction-pools',
      protocol: '2',
      generation: String(transport.generation),
      body: pool,
    });
    // The effects are in the session when the promise settles, with no second read.
    expect(published.at(-1)!.batch.coverage).toBe('effects');
    expect(poolsOf(transport.snapshot!)).toMatchObject([{ resource: 'wood', siteCount: 2 }]);
    // A population gesture takes the other route; a replay carries no effects and applies nothing.
    mode = 'replay';
    const published0 = published.length;
    await expect(transport.hudWorkforce({ kind: 'population', command: meal })).resolves.toMatchObject({
      commandId: meal.commandId,
      result: { affected: 25, carrots: 25 },
    });
    expect(sent.at(-1)).toMatchObject({ path: '/population/gestures', body: meal });
    expect(published).toHaveLength(published0);
    // The request is bounded and ends with the transport.
    expect(signals.at(-1)!.aborted).toBe(false);
    // A confirmation of another village, and a refusal, are never taken for the gesture.
    mode = 'foreign';
    await expect(transport.hudWorkforce({ kind: 'population', command: meal })).rejects.toThrow(
      'Confirmation de geste invalide.',
    );
    mode = 'refused';
    await expect(transport.hudWorkforce({ kind: 'population', command: meal })).rejects.toMatchObject({
      status: 409,
      code: 'CARROTS_INSUFFICIENT',
    });
  } finally {
    transport.close();
  }
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  await expect(transport.hudWorkforce({ kind: 'pool', command: pool })).rejects.toThrow(
    'Synchronisation indisponible.',
  );
});

// A tab left open across a deployment (#189): the server now speaks a contract this page was not built with.
const newerServers = {
  'a component it does not know': (batch: SyncV2Batch) => {
    (batch.groups[0]!.changes as unknown[]).push({ component: 'addedByALaterDeployment', upsert: [], remove: [] });
    return batch;
  },
  'a field it does not know': (batch: SyncV2Batch) => {
    const identity = batch.groups[0]!.changes.find((change) => change.component === 'identity')!;
    (identity.upsert as unknown[]).push({ id: villageId, name: 'Aube', anchorCellX: 1, anchorCellY: 1, later: true });
    return batch;
  },
  'a component withdrawn since': (batch: SyncV2Batch) => {
    batch.groups[0]!.changes.pop();
    return batch;
  },
};
it.each(Object.entries(newerServers))(
  'says once that the page is outdated and stops asking when a snapshot carries %s',
  async (_, deploy) => {
    vi.useFakeTimers();
    let deployed = false,
      cut = () => undefined as void,
      reads = 0;
    const commands: string[] = [];
    const request: typeof fetch = async (url, init) => {
      const path = String(url),
        generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
      if (path.endsWith('/visitors')) {
        const commandId = new Headers(init?.headers).get('x-arbestra-command')!;
        commands.push(commandId);
        return json({
          protocol: 2,
          worldId,
          villageId,
          commandId,
          status: 'applied',
          commandTime: '2026-10-22T00:00:01Z',
        });
      }
      reads++;
      if (path.endsWith('/sync/stream')) {
        const body = deployed
          ? 'event: reset\ndata: {}\n\n'
          : new ReadableStream({
              start: (controller) => {
                cut = () => controller.close();
              },
            });
        return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
      }
      return json(deployed ? deploy(bootstrap(generation)) : bootstrap(generation));
    };
    const outdated = vi.fn();
    const transport = new SyncV2Transport('aube', worldId, villageId, {
      storage: memory(),
      request,
      publish: () => undefined,
      expired: () => {
        throw Error('Unexpected expiration');
      },
      outdated,
    });
    try {
      await transport.start();
      const before = reads;
      deployed = true;
      cut();
      await vi.advanceTimersByTimeAsync(120_000);
      // The stream reopened, then one snapshot: nothing in two minutes after that.
      expect(reads - before).toBe(2);
      expect(outdated).toHaveBeenCalledOnce();
      // A gesture under way still reaches the server, and asks for no state either.
      await transport.visitor({ visitId: owner, action: 'greet' } as never, epoch);
      transport.reconnect();
      await transport.resubscribe();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(commands).toEqual([epoch]);
      expect(reads - before).toBe(2);
      expect(outdated).toHaveBeenCalledOnce();
    } finally {
      transport.close();
      vi.useRealTimers();
    }
  },
);

it('refuses a first load it cannot read as an outdated page, and tells an owner that takes over too late', async () => {
  const deploy = newerServers['a component it does not know'];
  const options = { storage: memory(), publish: () => undefined, expired: () => undefined, listen: false };
  await expect(
    SyncV2Transport.bootstrapWorld('aube', {
      ...options,
      request: async (_url, init) =>
        json(deploy(bootstrap(Number(new Headers(init?.headers).get('x-arbestra-generation'))))),
    }),
  ).rejects.toBeInstanceOf(SyncV2Outdated);
  let deployed = false;
  const transport = await SyncV2Transport.bootstrapWorld('aube', {
    ...options,
    request: async (_url, init) => {
      const batch = bootstrap(Number(new Headers(init?.headers).get('x-arbestra-generation')));
      return json(deployed ? deploy(batch) : batch);
    },
  });
  deployed = true;
  await expect(transport.refresh(true)).rejects.toBeInstanceOf(SyncV2Outdated);
  const outdated = vi.fn();
  transport.rebind({ publish: () => undefined, expired: () => undefined, outdated });
  expect(outdated).toHaveBeenCalledOnce();
  transport.close();
});

it('recognizes an outdated page on any page of a paged snapshot, without starting it over', async () => {
  let reads = 0;
  const request: typeof fetch = async (url, init) => {
    reads++;
    const generation = Number(new Headers(init?.headers).get('x-arbestra-generation'));
    const first = { ...bootstrap(generation), coverage: 'scope-snapshot-page', next: 'bmV4dA' };
    if (!String(url).endsWith('/sync/read')) return json(first);
    return json({
      ...first,
      next: null,
      groups: [
        {
          ...first.groups[0]!,
          changes: [{ component: 'addedByALaterDeployment', upsert: [], remove: [] }],
        },
      ],
    });
  };
  const transport = new SyncV2Transport('aube', worldId, villageId, {
    storage: memory(),
    request,
    publish: () => undefined,
    expired: () => undefined,
  });
  await expect(transport.start()).rejects.toBeInstanceOf(SyncV2Outdated);
  expect(reads).toBe(2);
  transport.close();
});
