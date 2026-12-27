/** A complete network match with four independent racks, a spectator and a reconnect. */
import { expect, test } from 'bun:test';
import { americanMove } from '@mahjong/ai';
import { Game, HIDDEN, isJoker, projectView, type Action, type LoggedAction, type PlayerView } from '@mahjong/engine';
import { join } from './socket.ts';
import { UNTIMED, type GameUpdate } from '@mahjong/protocol';
import { createServer, Lobby } from '../src/index.ts';
import { FakeClock } from './helpers.ts';

const rack = (view: PlayerView) => view.drawn === null ? view.hand : [...view.hand, view.drawn];

function play(view: PlayerView): Action {
  const o = view.options;
  if (o?.kind !== 'exchange' || !o.charleston) return americanMove(view);
  const { stage, blind } = o.charleston;
  // Force both vote outcomes, four blind quantities and unequal courtesy offers.
  if (stage === 'vote') return { type: 'exchange', tiles: [], count: Number(view.handsPlayed === 0 || view.seat !== 1) };
  if (stage === 'offer') return { type: 'exchange', tiles: [], count: view.seat! };
  if (blind) return { type: 'exchange', tiles: rack(view).filter((t) => !isJoker(t)).slice(0, view.seat!) };
  return americanMove(view);
}

function checkPrivate(updates: GameUpdate[], prior?: GameUpdate[]) {
  const spectator = updates[4]!;
  expect(spectator.view).toMatchObject({ seat: null, hand: [], drawn: null, options: null });
  expect(spectator.decisionId).toBeNull();
  for (const [index, { view, seq, events }] of updates.entries()) {
    expect(seq).toBe(spectator.seq);
    expect(view.seat).toBe(index === 4 ? null : index);
    if (view.phase === 'claim') expect(view.waitingOn).toEqual(view.options ? [index] : []);
    for (const p of view.players) {
      expect(p).not.toHaveProperty('hand');
      if (index === p.seat) expect(rack(view)).toHaveLength(p.handCount);
    }
    expect(view.wall).not.toHaveProperty('tiles');
    for (const e of events) {
      if (e.type === 'draw' && e.seat !== index) expect(e.tile).toBe(HIDDEN);
      if (e.type === 'handStart') for (const [s, tiles] of e.hands.entries())
        if (s !== index) expect(tiles).toEqual(new Array(13).fill(HIDDEN));
      if (e.type === 'exchangeDone') {
        for (const [s, given] of e.given.entries()) {
          const received = e.received[s]!;
          expect(given.length).toBe(received.length);
          if (s !== index) {
            expect(given.every((t) => t === HIDDEN)).toBeTrue();
            expect(received.every((t) => t === HIDDEN)).toBeTrue();
          } else {
            expect([...given, ...received].every((t) => t >= 0 && !isJoker(t))).toBeTrue();
            expect(rack(prior![s]!.view).filter((t) => !given.includes(t)).concat(received).sort()).toEqual(rack(view).sort());
          }
        }
      }
      if (e.type === 'redeem') {
        expect(prior![index]!.view.players[e.owner]!.melds.some((m) => m.tiles.includes(e.joker))).toBeTrue();
        const tiles = view.players[e.owner]!.melds.flatMap((m) => m.tiles);
        expect(tiles).toContain(e.tile);
        expect(tiles).not.toContain(e.joker);
        if (index === e.seat) expect(view.drawn).toBe(e.joker);
      }
    }
  }
}

test('Garden card online through four deals with private passes, reconnect, claims and joker trades', async () => {
  const seed = 'garden-match';
  const config = { variant: 'american' as const, opts: {} };
  const lobby = new Lobby({
    scheduler: new FakeClock(), seed: () => seed, rate: { burst: 5000, perSecond: 1000 }, log: () => {},
  });
  const server = createServer({ lobby, hostname: '127.0.0.1', port: 0, production: true, log: () => {} });
  const url = 'ws://127.0.0.1:' + server.port + '/ws';
  try {
    const host = await join(url, 'East');
    host.send({ t: 'createRoom', config, timing: UNTIMED });
    const { code } = (await host.next('room')).room!;
    const clients = [host];
    for (let seat = 1; seat <= 4; seat++) {
      const c = await join(url, 'Client ' + seat);
      clients.push(c);
      c.send({ t: 'joinRoom', code });
      await c.next('room');
      if (seat === 4) break;
      c.send({ t: 'takeSeat', seat });
      await c.next('room');
      c.send({ t: 'ready', ready: true });
      expect((await c.next('room')).room!.seats[seat]!.ready).toBeTrue();
    }
    host.send({ t: 'start' });
    const log: LoggedAction[] = [];
    const passes: number[][] = [];
    let previous: GameUpdate[] | undefined, reconnected = false, staleId = '', redemptions = 0;
    for (let guard = 0; guard < 2500; guard++) {
      const updates = await Promise.all(clients.map(async (c) => (await c.next('game')).update));
      checkPrivate(updates, previous);
      const { view: publicView, events } = updates[4]!;
      if (publicView.over) {
        expect(publicView.handsPlayed).toBe(4);
        expect(publicView.players.reduce((sum, p) => sum + p.points, 0)).toBe(4000);
        const replay = Game.replay(config, seed, log);
        expect(projectView(replay, null)).toEqual(publicView);
        break;
      }
      const exchange = events.find((e) => e.type === 'exchangeDone');
      if (exchange) passes.push([exchange.direction, ...exchange.given.map((a) => a.length)]);
      redemptions += events.filter((e) => e.type === 'redeem').length;
      const seat = updates.findIndex((u) => u.decisionId !== null);
      const { view, decisionId } = updates[seat]!;
      const action = play(view);
      if (guard === 0) staleId = decisionId!;
      if (seat === 0 && passes.length === 1) {
        // An old exchange id is invalid even when the next pass uses exactly the same action type.
        expect(decisionId).not.toBe(staleId);
        host.send({ t: 'action', decisionId: staleId, action });
        expect((await host.next('error')).code).toBe('rejected');
      }
      if (!reconnected && seat === 1 && passes.length === 1) {
        const c = clients[seat]!;
        const closed = new Promise<void>((resolve) => c.socket.addEventListener('close', () => resolve()));
        c.socket.close();
        await closed;
        const resumed = await join(url, 'Client 1', c.token);
        expect(resumed.room?.code).toBe(code);
        const snapshot = (await resumed.next('game')).update;
        expect(snapshot.snapshot).toBeTrue();
        expect(snapshot.events).toEqual([]);
        expect(snapshot.view).toEqual(view);
        expect(snapshot.decisionId).toBe(decisionId);
        clients[seat] = resumed;
        reconnected = true;
      }
      clients[seat]!.send({ t: 'action', decisionId: decisionId!, action });
      log.push({ seat, action });
      previous = updates;
    }
    expect(reconnected).toBeTrue();
    expect(log.some((e) => e.action.type === 'expose')).toBeTrue();
    expect(redemptions).toBeGreaterThan(0);
    const round = [[1, 3, 3, 3, 3], [2, 3, 3, 3, 3], [3, 0, 1, 2, 3]];
    const second = [[3, 3, 3, 3, 3], [2, 3, 3, 3, 3], [1, 0, 1, 2, 3]];
    const courtesy = [2, 0, 1, 0, 1];
    expect(passes).toEqual([...round, ...second, courtesy, ...Array(3).fill([...round, courtesy]).flat()]);
    expect((await host.next('room')).room?.phase).toBe('finished');
  } finally {
    lobby.dispose();
    await server.stop(true);
  }
}, 15000);
