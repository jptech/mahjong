/**
 * Your own discard is shown before the table has confirmed it. In every ruleset the guess must be
 * what the engine then says, and when the table decides otherwise the truth has to win.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Game, projectView, redactEvent, VARIANT_LIST, type Action, type PlayerView } from '@mahjong/engine';
import { decide, persona } from '@mahjong/ai';
import type { ClientMessage, GameUpdate, ServerMessage } from '@mahjong/protocol';
import { ahead, catchUp } from '../src/net/ahead.ts';
import type { Channel } from '../src/net/channel.ts';
import type { Link } from '../src/net/links.ts';
import { OnlineClient } from '../src/net/online.ts';
import { pretendBrowser, until } from './net-helpers.ts';

const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('the guess', () => {
  for (const v of VARIANT_LIST) for (const preset of v.presets) {
    test(`is what the engine says: ${v.id}/${preset.id}`, () => {
      const random = rng(11);
      const game = Game.create({ variant: v.id, opts: preset.opts }, `ahead-${v.id}`);
      game.start();
      let seq = 0, plain = 0, whole = 0;
      for (let n = 0; n < 700 && !game.over; n++) {
        const { seat } = game.decisions()[0]!;
        const view = projectView(game, seat);
        const action = decide(view, persona('owl'), random);
        const before: GameUpdate = { seq: ++seq, events: [], view, decisionId: 'x', deadline: null };
        const guess = ahead(before, action);
        const events = game.act(seat, action).map((e) => redactEvent(e, seat));
        if (!guess || action.type !== 'discard') continue;
        plain++;
        const real = projectView(game, seat);
        expect(guess.events).toEqual(events.slice(0, 1));
        const rest = catchUp({ seq: seq + 1, events, view: real, decisionId: null, deadline: null }, action.tile);
        expect(rest).toMatchObject({ events: events.slice(1) });
        expect(rest.snapshot).toBeUndefined();
        if (real.phase === 'handEnd') continue;
        expect([guess.view.hand, guess.view.drawn]).toEqual([real.hand, real.drawn]);
        // while the others think about the tile, nothing else has happened yet
        if (real.phase !== 'claim' || events.length > 1) continue;
        whole++;
        const plainView = ({ furiten, furitenWhy, waitingOn, ...rest }: PlayerView) => rest;
        expect(plainView(guess.view)).toEqual(plainView(real));
      }
      expect(plain).toBeGreaterThan(40);
      expect(whole).toBeGreaterThan(0);
    });
  }

  test('a declaration, or a tile that may not go, waits for the table', () => {
    const game = Game.create({ variant: 'riichi', opts: {} }, 'wait');
    game.start();
    const { seat } = game.decisions()[0]!;
    const u: GameUpdate = { seq: 1, events: [], view: projectView(game, seat), decisionId: 'x', deadline: null };
    const tile = u.view.hand[0]!;
    expect(ahead(u, { type: 'discard', tile })).not.toBeNull();
    const elsewhere = Array.from({ length: 136 }, (_, i) => i).find((x) => !u.view.options || (u.view.options.kind === 'turn' && !u.view.options.discard.includes(x)))!;
    const waits: Action[] = [{ type: 'discard', tile, riichi: true }, { type: 'discard', tile, reveal: true }, { type: 'discard', tile: elsewhere }, { type: 'tsumo' }];
    for (const a of waits) expect(ahead(u, a)).toBeNull();
    expect(ahead({ ...u, view: { ...u.view, options: null } }, { type: 'discard', tile })).toBeNull();
  });
});

describe('on the line', () => {
  let undo: () => void;
  beforeAll(() => {
    undo = pretendBrowser();
  });
  afterAll(() => undo());

  /** A lobby that says only what the test tells it to, a while away. */
  const scene = async (rtt: number) => {
    const sent: ClientMessage[] = [];
    const channel: Channel = { path: 'direct', onMessage: () => {}, onClose: () => {}, close: () => {}, send: (text) => {
      const m = JSON.parse(text) as ClientMessage;
      sent.push(m);
      if (m.t === 'ping') say({ t: 'pong', at: m.at - rtt, serverTime: 0 });
    } };
    const say = (m: ServerMessage) => channel.onMessage(JSON.stringify(m));
    const link: Link = { kind: 'server', open: async () => channel, token: () => undefined, remember: () => {}, close: () => {} };
    const c = new OnlineClient({ name: 'Ada', avatar: 'fox' }, link);
    await until('hello', () => sent.length);
    say({ t: 'welcome', protocol: 5, token: 'x'.repeat(32), name: 'Ada', serverTime: 0 });
    const game = Game.create({ variant: 'riichi', opts: {} }, 'line');
    game.start();
    const { seat } = game.decisions()[0]!;
    const update = (events: GameUpdate['events'], decisionId: string | null, snapshot = false): GameUpdate => ({ seq: 1, events, view: projectView(game, seat), decisionId, deadline: null, ...(snapshot ? { snapshot } : {}) });
    const first = update([], '1:0');
    say({ t: 'game', update: first });
    const got: GameUpdate[] = [];
    const match = c.match();
    match.subscribe((u) => got.push(u));
    got.length = 0;
    const tile = first.view.drawn!;
    return { c, sent, say, game, seat, update, got, match, tile, first };
  };

  test('the tile goes at once, and only the rest follows', async () => {
    const s = await scene(250);
    s.match.submit('1:0', { type: 'discard', tile: s.tile });
    expect(s.got).toHaveLength(1);
    expect(s.got[0]!.events).toMatchObject([{ type: 'discard', tile: s.tile }]);
    // something the table sent before it heard of the discard
    s.say({ t: 'game', update: s.update([], '1:0') });
    expect(s.got).toHaveLength(1);
    const events = s.game.act(s.seat, { type: 'discard', tile: s.tile });
    s.say({ t: 'game', update: s.update(events.map((e) => redactEvent(e, s.seat)), null) });
    expect(s.got).toHaveLength(2);
    expect(s.got[1]!.events.filter((e) => e.type === 'discard' && e.seat === s.seat)).toEqual([]);
    expect(s.got[1]!.snapshot).toBeUndefined();
    s.c.close();
  });

  test('a move that came too late gives way to what was played', async () => {
    const s = await scene(250);
    s.match.submit('1:0', { type: 'discard', tile: s.tile });
    const other = s.first.view.hand[0]!;
    const events = s.game.act(s.seat, { type: 'discard', tile: other });
    s.say({ t: 'game', update: s.update(events.map((e) => redactEvent(e, s.seat)), null) });
    expect(s.got[1]).toMatchObject({ snapshot: true, events: [] });
    expect(s.got[1]!.view.hand).not.toContain(other);
    s.say({ t: 'error', code: 'late', message: 'stale decision' });
    expect(s.sent.at(-1)).toEqual({ t: 'resync' });
    expect(s.c.error.value).toBeNull();
    s.c.close();
  });

  test('a move the table refuses is taken back', async () => {
    const s = await scene(250);
    s.match.submit('1:0', { type: 'discard', tile: s.tile });
    s.say({ t: 'error', code: 'rejected', message: 'no' });
    s.say({ t: 'game', update: s.update([], '1:0', true) });
    expect(s.got[1]).toMatchObject({ snapshot: true, decisionId: '1:0' });
    expect(s.got[1]!.view.drawn).toBe(s.tile);
    s.c.close();
  });

  test('close to the table there is no need', async () => {
    const s = await scene(20);
    s.match.submit('1:0', { type: 'discard', tile: s.tile });
    expect(s.got).toHaveLength(0);
    s.c.close();
  });
});
