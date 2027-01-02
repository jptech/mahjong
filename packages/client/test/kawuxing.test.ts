/** A hand laid open during play: on the table, in the stage's moves, in the news and in the hints. */
import { describe, expect, test } from 'bun:test';
import { decide, PERSONAS } from '@mahjong/ai';
import { Game, kindOf, parseKinds, projectView, redactEvent, Rng, stackWall, type Action, type GameEvent, type PlayerView, type RulesetConfig } from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';
import { layout, type Placement } from '../src/scene/layout.ts';
import { Stage } from '../src/scene/stage.ts';
import { autoMove, NO_AUTOS } from '../src/state/auto.ts';
import { discardHint, handStatus, waysNote } from '../src/state/hints.ts';
import { GameSession } from '../src/state/session.ts';
import { FakeClock } from './drive.ts';

const config: RulesetConfig = { variant: 'kawuxing', opts: {} };
const READY = '45789p11234678s';
const IDLE = ['124689p13579s67z', '135678p35689s67z'];

function deal(hands: string[], draws: string, opts: RulesetConfig['opts'] = {}): Game {
  const c = { ...config, opts };
  const g = Game.create(c, 'table', { walls: [stackWall(c, { hands, draws })] });
  g.start();
  return g;
}
function throws(g: Game, k: string, reveal = false): GameEvent[] {
  const { seat } = g.decisions()[0]!;
  const { hand, drawn } = g.hand.players[seat]!;
  const mine = hand.filter((t) => kindOf(t) === parseKinds(k)[0]);
  const events = g.act(seat, { type: 'discard', tile: mine.find((t) => t === drawn) ?? mine[0]!, ...(reveal ? { reveal } : {}) });
  while (g.hand.phase.t === 'claim') events.push(...g.act(g.decisions()[0]!.seat, { type: 'pass' }));
  return events;
}

describe('on the table', () => {
  test('an open hand lies face up and the tile drawn since stands beside it, unknown to the others', () => {
    const g = deal([READY, ...IDLE], '5z7z7z9s');
    throws(g, '5z', true);
    throws(g, '7z');
    throws(g, '7z');
    for (const seat of [0, 1, 2, null]) {
      const view = projectView(g, seat);
      const tiles = layout({ view }).filter((t) => t.seat === 0);
      const open = tiles.filter((t) => t.region === 'reveal');
      expect(open.map((t) => t.id)).toEqual(view.players[0]!.reveal!.tiles);
      expect(open.every((t) => t.cell >= 0)).toBe(true);
      const drawn = tiles.filter((t) => t.region === 'drawn');
      expect(drawn.map((t) => [t.key, t.id])).toEqual(seat === 0 ? [[`id:${view.drawn}`, view.drawn]] : [['h:0:13', null]]);
      // the tile that opened the hand lies sideways, as a riichi discard does
      const pond = tiles.filter((t) => t.region === 'pond');
      const closed = { ...view, players: view.players.map(({ reveal: _, ...p }) => p) };
      const upright = layout({ view: closed }).find((t) => t.key === pond[0]!.key)!;
      expect(pond[0]!.quat.angleTo(upright.quat)).toBeCloseTo(Math.PI / 2);
    }
  });

  test('no tile jumps: every open tile and every tile drawn or thrown is followed by name', () => {
    let reveals = 0;
    let kongs = 0;
    for (let n = 0; n < 12; n++) {
      const g = Game.create({ variant: 'kawuxing', opts: { hands: 4 } }, `flow-${n}`);
      const rng = new Rng(`flow-${n}`);
      g.start();
      let before = [0, 1, 2].map((s) => projectView(g, s));
      while (!g.over) {
        const { seat } = g.decisions()[0]!;
        const view = before[seat]!;
        let a: Action = decide(view, PERSONAS[seat]!, () => rng.next());
        const o = view.options;
        // open every hand that may be, and kong from it whenever the rules allow
        if (o?.kind === 'turn' && view.players[seat]!.reveal && o.ankan.length && !o.tsumo) a = { type: 'ankan', kind: o.ankan[0]! };
        else if (o?.kind === 'claim' && o.minkan && view.players[seat]!.reveal && !o.ron) a = { type: 'minkan' };
        else if (a.type === 'discard' && o?.kind === 'turn' && o.reveal?.includes(a.tile)) a = { type: 'discard', tile: a.tile, reveal: true };
        const events = g.act(seat, a);
        const after = [0, 1, 2].map((s) => projectView(g, s));
        if (events.some((e) => e.type === 'handStart')) { before = after; continue; }
        if (a.type === 'discard' && a.reveal) reveals++;
        if ((a.type === 'ankan' || a.type === 'minkan') && view.players[seat]!.reveal) kongs++;
        for (const viewer of [0, 1, 2]) {
          const { renames } = Stage.plan(before[viewer]!, after[viewer]!, events.map((e) => redactEvent(e, viewer)), false);
          const was = new Set(layout({ view: before[viewer]! }).map((t) => renames.get(t.key) ?? t.key));
          expect(was.size).toBe(layout({ view: before[viewer]! }).length);
          const strangers = layout({ view: after[viewer]! }).filter((t: Placement) => !was.has(t.key));
          expect(strangers.map((t) => t.key)).toEqual([]);
        }
        before = after;
      }
    }
    expect(reveals).toBeGreaterThan(20);
    expect(kongs).toBeGreaterThan(0);
  });
});

/** A session whose stage takes no time. */
function table(names: string[]) {
  const submits: Action[] = [];
  let send = (_u: GameUpdate) => {};
  const session = new GameSession({
    kind: 'local',
    subscribe(fn) { send = fn; return () => {}; },
    submit(_id, action) { submits.push(action); },
    resync() {},
    close() {},
  }, names.map((name, i) => ({ name, avatar: 'cat', kind: 'bot', connected: true, you: i === 0 })), new FakeClock());
  session.attach({ update: (_v, events) => ({ duration: 0, cues: events.map((event) => ({ at: 0, event })) }), setInteraction() {} });
  return { session, submits, send: (u: GameUpdate) => send(u) };
}
let seq = 0;
const update = (view: PlayerView, events: GameEvent[] = [], snapshot = false): GameUpdate =>
  ({ seq: ++seq, view, events, decisionId: view.options ? `${seq}:0` : null, deadline: null, ...(snapshot ? { snapshot } : {}) });

describe('at the controls', () => {
  test('Reveal, then a tile: only the discards that leave the hand ready, sent as one move', () => {
    const g = deal([READY, ...IDLE], '5z');
    const { session, submits, send } = table(['You', 'Crane', 'Fox']);
    const view = projectView(g, 0);
    send(update(view, [], true));
    session.setRiichiMode(true);
    session.clickTile(view.hand.find((t) => kindOf(t) === parseKinds('1s')[0])!);
    expect(submits).toEqual([]);
    session.clickTile(view.drawn!);
    expect(submits).toEqual([{ type: 'discard', tile: view.drawn!, reveal: true }]);
    session.close();
  });
  test('the table says who revealed and what they wait on', () => {
    const g = deal([IDLE[0]!, READY, IDLE[1]!], '7z5z');
    const { session, send } = table(['You', 'Crane', 'Fox']);
    send(update(projectView(g, 0), [], true));
    throws(g, '7z');
    const events = throws(g, '5z', true).map((e) => redactEvent(e, 0));
    send(update(projectView(g, 0), events));
    expect(session.stamps.value.map((s) => [s.seat, s.glyph, s.label])).toEqual([[1, '亮倒', 'Reveal']]);
    expect(session.notices.value.map((n) => n.text)).toEqual(['Crane revealed a ready hand, waiting on [3p] [6p].']);
    session.close();
  });
  test('a locked hand throws its draw back by itself, but never a win or a possible kong', () => {
    const play = (hand: string, draw: string) => {
      const g = deal([hand, ...IDLE], `9p7z7z${draw}`);
      throws(g, '9p', true);
      throws(g, '7z');
      throws(g, '7z');
      const view = projectView(g, 0);
      const move = autoMove(view, NO_AUTOS);
      return move?.type === 'discard' && move.tile === view.drawn ? 'thrown back' : move;
    };
    expect(play('45p11234678s555z', '9s')).toBe('thrown back');
    expect(play('45p11234678s555z', '3p')).toBeNull();
    expect(play('45p11234678s555z', '5z')).toBeNull();
  });
});

test('where a discard needs ×2, the hints say that revealing is enough', () => {
  const g = deal([READY, ...IDLE], '5z', { discardMinimum: true });
  const view = projectView(g, 0);
  const closed = discardHint(view, view.drawn!)!;
  expect(closed).toMatchObject({ ways: 'selfDraw', needsReveal: true });
  expect(waysNote(closed)).toBe('This hand is too small to win on a discard. Draw the tile yourself, or reveal the hand and a discard wins too.');
  expect(discardHint(view, view.drawn!, { reveal: true })).toMatchObject({ ways: 'any' });
  throws(g, '5z', true);
  expect(handStatus(projectView(g, 0))).toMatchObject({ hint: { ways: 'any' }, note: null });
});

