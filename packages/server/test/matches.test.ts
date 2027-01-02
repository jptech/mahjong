/** Play each preset, and a few of the match formats, through separate connections. Check every seat and spectator against
 * a local game with the same seed, from the initial deal to the final settlement. */
import { expect, test } from 'bun:test';
import { decide, PERSONAS } from '@mahjong/ai';
import { Game, projectView, redactEvent, Rng, seatCount, VARIANT_LIST } from '@mahjong/engine';
import { UNTIMED } from '@mahjong/protocol';
import { createServer, Lobby } from '../src/index.ts';
import { FakeClock } from './helpers.ts';
import { join } from './socket.ts';

/** Formats that add something of their own to a whole match: a second time around the winds, stakes, going broke. */
const FORMATS = ['mcr/marathon', 'sichuan/knockout', 'hk/knockout'];

for (const v of VARIANT_LIST) for (const preset of [...v.presets, ...v.formats.filter((f) => FORMATS.includes(`${v.id}/${f.id}`))]) {
  test(`${v.name} / ${preset.name} matches local play for every player and spectator`, async () => {
    const config = { variant: v.id, opts: preset.opts };
    const seed = `socket-${v.id}-${preset.id}`;
    const rng = new Rng(seed);
    const lobby = new Lobby({
      scheduler: new FakeClock(), seed: () => seed, rate: { burst: 10000, perSecond: 1000 }, log: () => {},
    });
    const server = createServer({ lobby, hostname: '127.0.0.1', port: 0, production: true, log: () => {} });
    const url = 'ws://127.0.0.1:' + server.port + '/ws';
    try {
      const host = await join(url, 'Host');
      host.send({ t: 'createRoom', config, timing: UNTIMED });
      const { code, seats } = (await host.next('room')).room!;
      expect(seats).toHaveLength(seatCount(config));
      const peers = [host];
      for (let seat = 1; seat < seats.length; seat++) {
        const peer = await join(url, 'Player ' + seat);
        peers.push(peer);
        peer.send({ t: 'joinRoom', code });
        await peer.next('room');
        peer.send({ t: 'takeSeat', seat });
        await peer.next('room');
        peer.send({ t: 'ready', ready: true });
        expect((await peer.next('room')).room!.seats[seat]!.ready).toBeTrue();
      }
      const spectator = await join(url, 'Spectator');
      spectator.send({ t: 'joinRoom', code });
      await spectator.next('room');
      host.send({ t: 'start' });
      const local = Game.create(config, seed);
      let events = local.start();
      for (let step = 0; step < 10000; step++) {
        const updates = await Promise.all([...peers, spectator].map(async (p, i) => {
          const u = (await p.next('game')).update;
          const seat = p === spectator ? null : i;
          expect(u.view).toEqual(projectView(local, seat));
          expect(u.events).toEqual(events.map(e => redactEvent(e, seat)));
          if (seat === null) expect(u.decisionId).toBeNull();
          return u;
        }));
        if (updates[0]!.view.over) {
          expect(local.over).toBe(true);
          expect(local.state.standings).toHaveLength(seats.length);
          expect(Game.replay(config, seed, local.log).state).toStrictEqual(local.state);
          expect((await host.next('room')).room!.phase).toBe('finished');
          return;
        }
        const seat = updates.findIndex(u => u.decisionId !== null);
        if (seat < 0) throw new Error('no client can act');
        const { view, decisionId } = updates[seat]!;
        expect(view.seat).toBe(seat);
        const action = decide(view, PERSONAS[seat]!, () => rng.next());
        peers[seat]!.send({ t: 'action', decisionId: decisionId!, action });
        events = local.act(seat, action);
      }
      throw new Error('online game did not finish');
    } finally {
      lobby.dispose();
      await server.stop(true);
    }
  }, 20000);
}
