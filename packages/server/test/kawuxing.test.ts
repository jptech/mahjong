/** A hand laid open at an online table: the message is validated, and the others learn the open tiles and nothing more. */
import { expect, test } from 'bun:test';
import { decide, PERSONAS } from '@mahjong/ai';
import { HIDDEN, Rng } from '@mahjong/engine';
import { INSTANT_PACING } from '@mahjong/host';
import { parseClientMessage, UNTIMED } from '@mahjong/protocol';
import { Lobby } from '../src/index.ts';
import { FakeClock, TestConn } from './helpers.ts';

test('a reveal must be a plain yes or no', () => {
  const send = (reveal: unknown) => parseClientMessage({ t: 'action', decisionId: '1:0', action: { type: 'discard', tile: 40, reveal } });
  expect(send(true)).not.toBeNull();
  expect(send(undefined)).not.toBeNull();
  for (const junk of ['yes', 1, null, [40]]) expect(send(junk)).toBeNull();
});

test('three people play, one reveals, and an illegal reveal is refused', () => {
  const clock = new FakeClock();
  const lobby = new Lobby({ scheduler: clock, pacing: INSTANT_PACING, rate: { perSecond: 1e9, burst: 1e9 }, seed: () => 'open-table', log: () => {} });
  try {
    const people = ['East', 'South', 'West'].map((name) => new TestConn(lobby, clock).hello(name));
    const [host, ...guests] = people as [TestConn, TestConn, TestConn];
    host.send({ t: 'createRoom', config: { variant: 'kawuxing', opts: {} }, timing: UNTIMED });
    const { code, seats } = host.room!;
    expect(seats).toHaveLength(3);
    for (const [i, p] of guests.entries()) {
      p.send({ t: 'joinRoom', code });
      p.send({ t: 'takeSeat', seat: i + 1 });
      p.send({ t: 'ready', ready: true });
    }
    const watcher = new TestConn(lobby, clock).hello('Watcher');
    watcher.send({ t: 'joinRoom', code });
    host.send({ t: 'start' });

    const first = host.updates.at(-1)!;
    const turn = first.view.options;
    if (turn?.kind !== 'turn') throw new Error('expected the dealer to start');
    const notReady = turn.discard.find((t) => !turn.reveal!.includes(t))!;
    host.send({ t: 'action', decisionId: first.decisionId, action: { type: 'discard', tile: notReady, reveal: true } });
    expect(host.errors).toEqual(['rejected']);

    const rng = new Rng('people');
    const opened = (c: TestConn) => c.updates.flatMap((u) => u.events.flatMap((e) => (e.type === 'discard' && e.reveal ? [{ e, view: u.view }] : [])))[0];
    for (let guard = 0; guard < 4000 && !opened(watcher); guard++) {
      let acted = false;
      for (const [seat, p] of people.entries()) {
        const u = p.updates.at(-1)!;
        if (!u.decisionId || !u.view.options) continue;
        const before = p.updates.length;
        p.send({ t: 'action', decisionId: u.decisionId, action: decide(u.view, PERSONAS[seat]!, () => rng.next()) });
        acted ||= p.updates.length > before;
      }
      if (!acted) clock.step();
    }
    const { e } = opened(watcher)!;
    const owner = people[e.seat]!;
    const held = opened(owner)!.view.hand;
    expect(e.reveal).toEqual(held.slice().sort((a, b) => a - b));
    for (const p of [...people, watcher]) {
      const seen = opened(p)!;
      expect(seen.e).toEqual(e);
      expect(seen.view.players[e.seat]!.reveal!.tiles).toEqual(e.reveal!);
      expect(seen.view.players.filter((x) => x.reveal)).toHaveLength(1);
      if (p === owner) continue;
      // what its owner draws afterwards stays their own business
      const later = p.updates.slice(p.updates.findIndex((u) => u.events.includes(seen.e)) + 1);
      for (const x of later.flatMap((u) => u.events)) if (x.type === 'draw' && x.seat === e.seat) expect(x.tile).toBe(HIDDEN);
    }
  } finally {
    lobby.dispose();
  }
});
