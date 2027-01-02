/** Run stage timelines against a virtual clock so an early or stale prompt is observable. */
import { expect, test } from 'bun:test';
import { Game, projectView, redactEvent, stackWall, VARIANT_LIST, type Action, type GameEvent, type PlayerView, type RulesetConfig } from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';
import { layout } from '../src/scene/layout.ts';
import { Stage } from '../src/scene/stage.ts';
import { GameSession } from '../src/state/session.ts';
import { settings, updateSettings } from '../src/state/settings.ts';
import { FakeClock } from './drive.ts';

function opening(config: RulesetConfig = { variant: 'riichi', opts: {} }): GameUpdate {
  const game = Game.create(config, 'timing');
  const events = game.start().map(e => redactEvent(e, 0));
  return { seq: 1, view: projectView(game, 0), events, decisionId: '1:0', deadline: null };
}

function fixture() {
  const clock = new FakeClock();
  const submits: Action[] = [];
  const draws: { view: PlayerView; snapshot: boolean }[] = [];
  let send = (_u: GameUpdate) => {};
  const session = new GameSession({
    kind: 'local',
    subscribe(fn) { send = fn; return () => {}; },
    submit(_id, action) { submits.push(action); },
    resync() {},
    close() {},
  }, [], clock);
  const stage = {
    update(view: PlayerView, events: GameEvent[], snapshot: boolean) {
      draws.push({ view, snapshot });
      return { duration: events.length ? 2300 : 0, cues: events.map((event, i) => ({ at: i * 300, event })) };
    },
    setInteraction() {},
  };
  return { clock, session, stage, send, draws, submits };
}

test('the first deal has a wall origin and flight for every dealt tile, including flowers and replacements', () => {
  for (const { id: variant } of VARIANT_LIST) {
    const { view, events } = opening({ variant, opts: {} });
    const plan = Stage.plan(null, view, events, false);
    expect(plan.dealing).toBe(true);
    expect(plan.cues.map(c => c.event)).toEqual(events);
    const dealt = layout({ view }).filter(t => t.region !== 'wall');
    expect(dealt.every(t => plan.origins.has(t.key) && plan.delays.has(t.key))).toBe(true);
    expect(plan.origins.size).toBe(dealt.length);
    const next = Stage.plan(view, view, events, false);
    expect(next.origins).toEqual(plan.origins);
    expect(Stage.plan(view, view, events, true).delays.size).toBe(0);
  }
});

test('a deal delivered before mounting waits for its last landing, then remounts as a snapshot', () => {
  const { session, stage, clock, draws, send } = fixture();
  const u = opening();
  send({ ...u, snapshot: true, events: [] });
  send(u);
  session.attach(stage);
  expect(draws.map(d => d.snapshot)).toEqual([false]);
  expect(session.options.value).toBeNull();
  // everybody is at the table already, and nothing of the hand is given away
  const waiting = session.view.value!;
  expect([session.dealing.value, waiting.hand.length, waiting.drawn, waiting.turn]).toEqual([true, 0, null, null]);
  expect(waiting.players.map((p) => p.points)).toEqual(u.view.players.map((p) => p.points));
  expect(waiting.players.every((p) => p.handCount === 0 && p.flowers.length === 0)).toBe(true);
  while (clock.step() && clock.now() < 2300) expect(session.options.value).toBeNull();
  expect(clock.now()).toBe(2300);
  expect(session.dealing.value).toBe(false);
  expect(session.options.value?.kind).toBe('turn');
  session.detach();
  session.attach(stage);
  expect(draws.map(d => d.snapshot)).toEqual([false, true]);
  expect(session.decisionId.value).toBe(u.decisionId);
  session.close();
});

test('a snapshot cancels pending HUD changes, queued updates, delayed call stamps and old input', () => {
  const { session, stage, clock, send, draws, submits } = fixture();
  const u = opening();
  session.attach(stage);
  const resumed = { ...u, snapshot: true, events: [] };
  send(resumed);
  session.setAuto('discard', true);
  session.setRiichiMode(true);
  send({ ...u, seq: 2, decisionId: null, events: [
    { type: 'flower', seat: 1, tile: 136 },
    { type: 'discard', seat: 2, tile: 4, riichi: true, tsumogiri: true },
  ] });
  expect(session.stamps.value).toHaveLength(1);
  expect(session.decisionId.value).toBeNull();
  send({ ...u, seq: 3 });
  send({ ...resumed, seq: 4, decisionId: '4:0', view: { ...u.view, handsPlayed: 1 } });
  send({ ...u, seq: 3 });
  expect(draws.map(d => d.snapshot)).toEqual([true, false, true]);
  expect(session.decisionId.value).toBe('4:0');
  expect(session.riichiMode.value).toBe(false);
  expect(session.autos.value.discard).toBe(false);
  expect(session.stamps.value).toHaveLength(0);
  expect(clock.step()).toBe(false);
  expect(submits).toHaveLength(0);
  session.close();
});

test('replacement stamps identify seasons and never cover one another at a seat', () => {
  const { session, stage, clock, send } = fixture();
  session.attach(stage);
  send({ ...opening({ variant: 'hk', opts: {} }), events: [
    { type: 'flower', seat: 1, tile: 136 },
    { type: 'flower', seat: 1, tile: 140 },
    { type: 'flower', seat: 2, tile: 138 },
  ] });
  expect(session.stamps.value[0]?.label).toBe('Flower');
  clock.step();
  clock.step();
  expect(session.stamps.value.map(s => [s.seat, s.label])).toEqual([[1, 'Season'], [2, 'Flower']]);
  clock.step();
  expect(session.stamps.value).toHaveLength(2);
  session.close();
});

test('an obsolete decision stays hidden during catch-up and a four-update backlog jumps to the latest view', () => {
  const { session, stage, clock, send, draws } = fixture();
  const u = opening();
  const move: GameUpdate = { ...u, events: [{ type: 'draw', seat: 0, tile: u.view.drawn!, tail: false }] };
  session.attach(stage);
  send(move);
  send({ ...move, seq: 2, decisionId: '2:0' });
  expect(clock.step()).toBe(true);
  expect(session.decisionId.value).toBeNull();
  for (let seq = 3; seq <= 6; seq++) send({ ...move, seq, decisionId: `${seq}:0` });
  expect(draws.map(d => d.snapshot)).toEqual([false, false, true]);
  expect(session.decisionId.value).toBe('6:0');
  expect(clock.step()).toBe(false);
  session.close();
});

test('reduced motion interrupts an ongoing deal and the next update needs no animation timer', () => {
  const { session, stage, clock, send, draws } = fixture();
  const previous = settings.value.reducedMotion;
  try {
    const u = opening();
    session.attach(stage);
    send(u);
    updateSettings({ reducedMotion: true });
    expect(draws.at(-1)?.snapshot).toBe(true);
    expect(session.decisionId.value).toBe('1:0');
    send({ ...u, seq: 2, events: [{ type: 'draw', seat: 0, tile: u.view.drawn!, tail: false }], decisionId: '2:0' });
    expect(session.decisionId.value).toBe('2:0');
    expect(clock.step()).toBe(false);
  } finally {
    session.close();
    updateSettings({ reducedMotion: previous });
  }
});

test('a resync cancels an unsubmitted automatic pass and closing cancels pending moves', () => {
  const { session, stage, clock, send, submits } = fixture();
  const u = opening();
  session.attach(stage);
  session.setAuto('pass', true);
  send({ ...u, snapshot: true, events: [], view: { ...u.view, phase: 'claim', options: {
    kind: 'claim', tile: 1, from: 2, source: 'discard', ron: false, minkan: false, pon: [[0, 2]], chi: [],
  } } });
  expect(session.options.value).toBeNull();
  send({ ...u, seq: 2, decisionId: '2:0', events: [], snapshot: true });
  expect(clock.step()).toBe(false);
  session.setAuto('discard', true);
  session.close();
  expect(clock.step()).toBe(false);
  expect(submits).toHaveLength(0);
});

test('Classical notices show the net after score differences and distinguish robbing a kong', () => {
  const config: RulesetConfig = { variant: 'classical', opts: {} };
  const hands = ['111m222p3456789p', '123m456p789s23s77m', '999m123456789p1z', '234568m123467s2z'];
  const game = Game.create(config, 'settle', { walls: [stackWall(config, { hands, draws: '4s' })] });
  game.start();
  game.act(0, { type: 'discard', tile: game.hand.players[0]!.drawn! });
  for (const d of game.decisions()) game.act(d.seat, { type: d.seat === 1 ? 'ron' : 'pass' });
  const view = projectView(game, 0);
  const win = view.lastResult!.wins[0]!;
  const { session, stage, send } = fixture();
  session.attach(stage);
  send({ seq: 1, view, decisionId: null, deadline: null, events: [{ type: 'win', win, points: game.state.points }] });
  expect(session.notices.value[0]?.tone).toBe('loss');
  expect(session.announcement.value).toContain('You lose 1,968 overall.');
  const robbed = { ...win, robbedKong: true, transfers: [
    { from: 0, to: 1, amount: 20, reason: 'hand value' },
    { from: 2, to: 0, amount: 36, reason: 'score difference' },
  ] };
  send({ seq: 2, view, decisionId: null, deadline: null, events: [], snapshot: true });
  send({ seq: 3, view, decisionId: null, deadline: null, events: [{ type: 'win', win: robbed, points: game.state.points }] });
  expect(session.notices.value[0]?.tone).toBe('gain');
  expect(session.announcement.value).toContain('by robbing your kong');
  expect(session.announcement.value).toContain('You gain 16 overall.');
  session.close();
});
