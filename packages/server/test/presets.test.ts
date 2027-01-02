/** Every selectable table must survive the online protocol, deal and first human move. */
import { describe, expect, test } from 'bun:test';
import { defaultsOf, HIDDEN, seatCount, VARIANT_LIST } from '@mahjong/engine';
import { INSTANT_PACING } from '@mahjong/host';
import { UNTIMED } from '@mahjong/protocol';
import { Lobby } from '../src/index.ts';
import { FakeClock, play, TestConn } from './helpers.ts';

for (const variant of VARIANT_LIST) {
  describe(`online ${variant.name}`, () => {
    const formats = variant.formats.map((f) => ({ ...f, name: `${f.name} match` }));
    for (const preset of [...variant.presets, ...formats]) {
      test(preset.name, () => {
        const clock = new FakeClock();
        const lobby = new Lobby({ scheduler: clock, pacing: INSTANT_PACING, seed: () => `${variant.id}-${preset.id}`, log: () => {} });
        try {
          const host = new TestConn(lobby, clock).hello('Host');
          const guest = new TestConn(lobby, clock).hello('Guest');
          const spectator = new TestConn(lobby, clock).hello('Spectator');
          host.send({ t: 'createRoom', config: { variant: variant.id, opts: {} }, timing: UNTIMED });
          expect(host.errors).toEqual([]);
          const code = host.room!.code;
          host.send({ t: 'takeSeat', seat: 2 });
          guest.send({ t: 'joinRoom', code });
          guest.send({ t: 'takeSeat', seat: 0 });
          spectator.send({ t: 'joinRoom', code });
          host.send({ t: 'setSeat', seat: 1, kind: 'bot', persona: 'fox' });
          host.send({ t: 'setConfig', config: { variant: variant.id, opts: { ...preset.opts, ignoredOption: true } } });
          const config = { variant: variant.id, opts: { ...defaultsOf(variant), ...preset.opts } };
          expect(guest.room!.config).toEqual(config);
          guest.send({ t: 'ready', ready: true });
          host.send({ t: 'start' });
          expect(host.room).toMatchObject({ hostSeat: 2, phase: 'playing' });
          expect(host.room!.seats.map((s) => s.kind)).toEqual((['human', 'bot', 'human', 'bot'] as const).slice(0, seatCount(config)));
          expect(host.room!.seats[1]!.persona).toBe('fox');

          const rules = variant.coreRules(config.opts);
          const size = 3 * (rules.forms.sets ?? 4) + 1;
          for (const [client, seat] of [[host, 2], [guest, 0], [spectator, null]] as const) {
            const { events, view } = client.updates[0]!;
            expect(view.config).toEqual(config);
            expect(view.seat).toBe(seat);
            expect(view.hand).toHaveLength(seat === null ? 0 : size);
            const start = events.find((e) => e.type === 'handStart')!;
            for (const [s, tiles] of start.hands.entries()) {
              expect(tiles).toHaveLength(size);
              expect(tiles.every((t) => s === seat ? t >= 0 : t === HIDDEN)).toBe(true);
            }
          }

          // Exchange and missing suit, if enabled, need responses from all four seats.
          play(clock, [guest, host], () => guest.last('game')?.update.view.options?.kind === 'turn', 120);
          const { decisionId, view } = guest.last('game')!.update;
          expect(view.options?.kind).toBe('turn');
          if (view.options?.kind !== 'turn') throw new Error('dealer did not get a turn');
          const tile = view.options.discard[0]!;
          guest.send({ t: 'action', decisionId, action: { type: 'discard', tile } });
          for (const client of [guest, host, spectator]) {
            expect(client.errors).toEqual([]);
            expect(client.last('game')!.update.events).toContainEqual(expect.objectContaining({ type: 'discard', seat: 0, tile }));
          }
          spectator.send({ t: 'resync' });
          expect(spectator.last('game')!.update).toMatchObject({
            snapshot: true, decisionId: null, view: { config, seat: null, hand: [], drawn: null, options: null },
          });
        } finally {
          lobby.dispose();
        }
      });
    }
  });
}
