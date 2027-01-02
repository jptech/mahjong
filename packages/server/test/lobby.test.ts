import { afterEach, describe, expect, test } from 'bun:test';
import { INSTANT_PACING } from '@mahjong/host';
import { DEFAULT_TIMING, UNTIMED } from '@mahjong/protocol';
import { CODE_ALPHABET, Lobby, MemoryStore, sanitizeConfig, type LobbyOptions } from '../src/index.ts';
import { FakeClock, play, TestConn } from './helpers.ts';

const RIICHI_EAST = { variant: 'riichi', opts: { length: 'east' } };
const GRACE = 90_000;

let lobbies: Lobby[] = [];
afterEach(() => {
  for (const l of lobbies) l.dispose();
  lobbies = [];
});

function setup(opts: LobbyOptions = {}) {
  const clock = new FakeClock();
  const logs: string[] = [];
  const lobby = new Lobby({
    scheduler: clock,
    pacing: INSTANT_PACING,
    graceMs: GRACE,
    emptyRoomMs: 5000,
    // matches run at frozen fake time, so lift the message budget unless a test sets its own
    rate: { perSecond: 1e9, burst: 1e9 },
    seed: (() => {
      let n = 0;
      return () => `test-seed-${n++}`;
    })(),
    log: (m) => logs.push(m),
    ...opts,
  });
  lobbies.push(lobby);
  const conn = (name?: string, token?: string) => {
    const c = new TestConn(lobby, clock);
    if (name) c.hello(name, token);
    return c;
  };
  return { clock, lobby, conn, logs };
}

/** Host + room with the given extra players seated (in seats 1..). */
function room(env: ReturnType<typeof setup>, others: string[] = [], timing = UNTIMED) {
  const host = env.conn('Hostess');
  host.send({ t: 'createRoom', config: RIICHI_EAST, timing });
  const code = host.room!.code;
  const players = others.map((name, i) => {
    const p = env.conn(name);
    p.send({ t: 'joinRoom', code });
    p.send({ t: 'takeSeat', seat: i + 1 });
    return p;
  });
  return { host, code, players };
}

describe('connection & hello', () => {
  test('hello issues a token and an empty room; ping works before hello', () => {
    const { conn } = setup();
    const c = conn();
    c.send({ t: 'ping', at: 42 });
    expect(c.last('pong')).toMatchObject({ at: 42, serverTime: expect.any(Number) });
    c.send({ t: 'createRoom', config: RIICHI_EAST });
    expect(c.errors).toEqual(['hello_required']);
    c.hello('  <b>Ann</b>\u0007 ');
    const w = c.last('welcome')!;
    expect(w.token.length).toBeGreaterThanOrEqual(32);
    expect(w.name).toBe('bAnn/b');
    expect(c.room).toBeNull();
    c.hello('Again');
    expect(c.errors).toContain('already_greeted');
  });

  test('unknown protocol version is rejected and the socket closed', () => {
    const { conn } = setup();
    const c = conn();
    c.send({ t: 'hello', protocol: 99, name: 'Old', avatar: 'cat' });
    expect(c.errors).toEqual(['bad_protocol']);
    expect(c.closed?.code).toBe(4000);
  });

  test('invalid messages are rejected without side effects', () => {
    const { conn } = setup();
    const c = conn('Val');
    c.clear();
    c.send('not json');
    c.send('{"t":"nope"}');
    c.send({ t: 'takeSeat', seat: 9 });
    c.send({ t: 'createRoom', config: { variant: 'mars', opts: {} } });
    c.send({ t: 'action', decisionId: 'x', action: { type: 'teleport' } });
    c.send('x'.repeat(20_000));
    c.lobby.receive(c.client, new Uint8Array([1, 2, 3]));
    expect(c.errors).toEqual(Array(7).fill('bad_message'));
    c.send({ t: 'leaveRoom' });
    expect(c.room).toBeNull();
    c.send({ t: 'ready', ready: true });
    c.send({ t: 'chat', text: 'hi' });
    expect(c.errors.slice(-2)).toEqual(['not_in_room', 'not_in_room']);
  });

  test('per-connection rate limit drops floods and finally closes the socket', () => {
    const { conn, clock } = setup({ rate: { perSecond: 20, burst: 40 }, maxDropped: 100 });
    const c = conn();
    for (let i = 0; i < 60; i++) c.send({ t: 'ping', at: i });
    expect(c.all('pong').length).toBe(40);
    expect(c.errors).toEqual(['rate_limited']); // error itself is throttled
    clock.advance(1000);
    for (let i = 0; i < 30; i++) c.send({ t: 'ping', at: i });
    expect(c.all('pong').length).toBe(60);
    expect(c.closed).toBeNull();
    for (let i = 0; i < 200; i++) c.send({ t: 'ping', at: i });
    expect(c.closed?.code).toBe(4008);
  });

  test('connection cap', () => {
    const { conn } = setup({ maxConnections: 2 });
    conn('A');
    conn('B');
    const c = conn();
    expect(c.errors).toEqual(['server_full']);
    expect(c.closed?.code).toBe(1013);
  });

  test('opening a session elsewhere closes the old connection', () => {
    const env = setup();
    const a = env.conn('Ann');
    const b = env.conn('Ann', a.token);
    expect(b.token).toBe(a.token);
    expect(a.errors).toEqual(['session_replaced']);
    expect(a.closed?.code).toBe(4001);
    env.clock.advance(10); // old socket's close event arrives: must not affect the session
    b.send({ t: 'createRoom', config: RIICHI_EAST });
    expect(b.room?.seats[0]).toMatchObject({ kind: 'human', connected: true, you: true });
  });
});

describe('lobby', () => {
  test('create / join / seat / ready / start', () => {
    const env = setup();
    const host = env.conn('Hostess');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    const r = host.room!;
    expect(r.code).toMatch(new RegExp(`^[${CODE_ALPHABET}]{5}$`));
    expect(r).toMatchObject({ hostSeat: 0, phase: 'lobby', youAreHost: true, timing: UNTIMED });
    expect(r.config.opts['length']).toBe('east');
    expect(r.config.opts['redFives']).toBe(true); // defaults filled in
    expect(r.seats.map((s) => s.kind)).toEqual(['human', 'open', 'open', 'open']);
    expect(r.seats[0]).toMatchObject({ name: 'Hostess', you: true, connected: true });

    const guest = env.conn('Guest');
    guest.send({ t: 'joinRoom', code: ` ${r.code.toLowerCase()} ` });
    expect(guest.room!.code).toBe(r.code);
    expect(guest.room!.seats.some((s) => s.you)).toBe(false);
    expect(guest.room!.spectators).toEqual([{ name: 'Guest', avatar: 'cat', connected: true, you: true }]);
    expect(host.room!.spectators![0]!.you).toBe(false);

    guest.send({ t: 'ready', ready: true });
    expect(guest.errors).toEqual(['not_seated']);
    guest.send({ t: 'takeSeat', seat: 0 });
    expect(guest.errors.at(-1)).toBe('seat_taken');
    guest.send({ t: 'takeSeat', seat: 2 });
    expect(host.room!.seats[2]).toMatchObject({ kind: 'human', name: 'Guest', ready: false, you: false });
    expect(guest.room!.seats[2]!.you).toBe(true);
    expect(guest.room!.youAreHost).toBe(false);

    // host-only operations
    guest.send({ t: 'setSeat', seat: 1, kind: 'bot', persona: 'fox' });
    guest.send({ t: 'start' });
    guest.send({ t: 'setConfig', config: RIICHI_EAST });
    expect(guest.errors.slice(-3)).toEqual(['not_host', 'not_host', 'not_host']);
    host.send({ t: 'setSeat', seat: 1, kind: 'bot', persona: 'unicorn' });
    expect(host.errors).toEqual(['bad_persona']);
    host.send({ t: 'setSeat', seat: 1, kind: 'bot', persona: 'fox' });
    expect(host.room!.seats[1]).toMatchObject({ kind: 'bot', persona: 'fox', name: 'Madame Fox', ready: true });

    host.send({ t: 'start' });
    expect(host.errors.at(-1)).toBe('not_ready');
    guest.send({ t: 'ready', ready: true });
    expect(host.room!.seats[2]!.ready).toBe(true);
    host.send({ t: 'start' });
    const playing = host.room!;
    expect(playing.phase).toBe('playing');
    expect(playing.seats.map((s) => s.kind)).toEqual(['human', 'bot', 'human', 'bot']);
    expect(new Set(playing.seats.filter((s) => s.kind === 'bot').map((s) => s.persona)).size).toBe(2);
    // the room message arrives before the first game update
    const iRoom = host.msgs.findLastIndex((m) => m.t === 'room');
    const iGame = host.msgs.findIndex((m) => m.t === 'game');
    expect(iGame).toBeGreaterThan(iRoom);
    expect(host.updates[0]!.view.seat).toBe(0);
    expect(guest.updates[0]!.view.seat).toBe(2);

    // lobby operations are refused while playing
    host.send({ t: 'setConfig', config: RIICHI_EAST });
    guest.send({ t: 'takeSeat', seat: 3 });
    expect(host.errors.at(-1)).toBe('bad_phase');
    expect(guest.errors.at(-1)).toBe('bad_phase');
  });

  test('setConfig validates and sanitises; resets ready flags', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'setConfig', config: { variant: 'hk', opts: { minFaan: 1, bogus: true, length: 'forever', sevenPairs: 'yes' } }, timing: DEFAULT_TIMING });
    const r = host.room!;
    expect(r.config.variant).toBe('hk');
    expect(r.config.opts['minFaan']).toBe(1);
    expect(r.config.opts['bogus']).toBeUndefined();
    expect(r.config.opts['length']).toBe('full'); // invalid choice → default
    expect(r.config.opts['sevenPairs']).toBe(false); // wrong type → default
    expect(r.timing).toEqual(DEFAULT_TIMING);
    expect(r.seats[1]!.ready).toBe(false);
    expect(sanitizeConfig({ variant: 'nope' as 'hk', opts: {} })).toBeNull();
    // the match options take only the values on offer, and only where the ruleset has them
    expect(sanitizeConfig({ variant: 'hk', opts: { stakes: 10, money: 1_000_000, startingPoints: 50000, bust: true, length: 'double' } })!.opts).toMatchObject({ stakes: 10, money: 1_000_000,startingPoints: 50000, bust: true, length: 'double' });
    expect(sanitizeConfig({ variant: 'hk', opts: { stakes: 1000, money: 5, startingPoints: -5, bust: 1, length: 'forever' } })!.opts).toMatchObject({ stakes: 1, money: 0,startingPoints: 2000, bust: false, length: 'full' });
    expect(sanitizeConfig({ variant: 'riichi', opts: { stakes: 10 } })!.opts).not.toHaveProperty('stakes');
  });

  test('the host sets how hard the house plays; it reaches every bot, takeovers included', () => {
    const store = new MemoryStore();
    const env = setup({ store, persistDebounceMs: 500 });
    const { host, code, players } = room(env, ['P1']);
    expect(host.room!.level).toBe('normal');
    players[0]!.send({ t: 'setLevel', level: 'easy' });
    expect(players[0]!.errors.at(-1)).toBe('not_host');
    host.send({ t: 'setLevel', level: 'brutal' });
    expect(host.errors.at(-1)).toBe('bad_level');
    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'setLevel', level: 'easy' });
    expect(players[0]!.room!.level).toBe('easy');
    expect(players[0]!.room!.seats[1]!.ready).toBe(true);
    host.send({ t: 'start' });
    players[0]!.send({ t: 'leaveRoom' });
    env.clock.advance(1000);
    const saved = store.loadAll().find((r) => r.code === code)!;
    expect(saved.level).toBe('easy');
    expect(saved.match.seats.map((s) => s.level)).toEqual([undefined, 'easy', 'easy', 'easy']);
  });

  test('host can unseat a player (to spectators) and give up their own seat', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    host.send({ t: 'setSeat', seat: 1, kind: 'open' });
    expect(players[0]!.room!.seats[1]!.kind).toBe('open');
    expect(players[0]!.room!.spectators!.map((s) => s.name)).toEqual(['P1']);
    host.send({ t: 'setSeat', seat: 0, kind: 'bot' });
    const r = host.room!;
    expect(r.hostSeat).toBe(-1);
    expect(r.youAreHost).toBe(true);
    expect(r.seats[0]!.kind).toBe('bot');
    host.send({ t: 'takeSeat', seat: 3 });
    expect(host.room!.hostSeat).toBe(3);
  });

  test('host leaving migrates host to the next seated human; empty rooms are deleted', () => {
    const env = setup();
    const { host, code, players } = room(env, ['P1', 'P2']);
    const spectator = env.conn('Watcher');
    spectator.send({ t: 'joinRoom', code });
    host.send({ t: 'leaveRoom' });
    expect(host.room).toBeNull();
    const r = players[0]!.room!;
    expect(r.hostSeat).toBe(1);
    expect(r.youAreHost).toBe(true);
    expect(r.seats[0]!.kind).toBe('open');
    players[0]!.send({ t: 'leaveRoom' });
    expect(players[1]!.room!.hostSeat).toBe(2);
    players[1]!.send({ t: 'leaveRoom' });
    // only a spectator is left: they become host (unseated)
    expect(spectator.room).toMatchObject({ hostSeat: -1, youAreHost: true });
    spectator.send({ t: 'leaveRoom' });
    expect(env.lobby.room(code)).toBeDefined();
    env.clock.advance(5000);
    expect(env.lobby.room(code)).toBeUndefined();
    const again = env.conn('Late');
    again.send({ t: 'joinRoom', code });
    expect(again.errors).toEqual(['room_not_found']);
  });

  test('creating or joining another room leaves the current one', () => {
    const env = setup();
    const { host, code, players } = room(env, ['P1']);
    players[0]!.send({ t: 'createRoom', config: RIICHI_EAST });
    const other = players[0]!.room!;
    expect(other.code).not.toBe(code);
    expect(host.room!.seats[1]!.kind).toBe('open');
    host.send({ t: 'joinRoom', code: other.code });
    expect(host.room!.code).toBe(other.code);
    expect(env.lobby.room(code)!.members.size).toBe(0);
  });

  test('chat is cleaned, capped, broadcast and rate limited', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    host.send({ t: 'chat', text: ' hello\u202e  \n world ' });
    const m = players[0]!.last('chat')!;
    expect(m).toMatchObject({ from: 'Hostess', seat: 0, text: 'hello world' });
    expect(host.last('chat')!.text).toBe('hello world');
    host.send({ t: 'chat', text: 'y'.repeat(280) });
    expect(host.last('chat')!.text.length).toBe(200);
    for (let i = 0; i < 5; i++) host.send({ t: 'chat', text: `spam ${i}` });
    expect(host.errors).toContain('chat_rate_limited');
    env.clock.advance(10_000);
    host.send({ t: 'chat', text: 'later' });
    expect(players[0]!.last('chat')!.text).toBe('later');
  });

  test('disconnect in the lobby keeps the seat for the grace period', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    const p1 = players[0]!;
    const token = p1.token;
    p1.drop();
    expect(host.room!.seats[1]).toMatchObject({ kind: 'human', connected: false });
    env.clock.advance(GRACE - 1000);
    const back = env.conn('P1 again', token);
    expect(back.room!.seats[1]).toMatchObject({ kind: 'human', connected: true, you: true, name: 'P1 again' });
    back.drop();
    env.clock.advance(GRACE + 1);
    expect(host.room!.seats[1]!.kind).toBe('open');
  });
});

describe('matches', () => {
  test('four bots play to the end; spectators follow; rematch', () => {
    const env = setup();
    const host = env.conn('Hostess');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    const code = host.room!.code;
    host.send({ t: 'setSeat', seat: 0, kind: 'bot', persona: 'crane' });
    const watcher = env.conn('Watcher');
    watcher.send({ t: 'joinRoom', code });
    host.send({ t: 'start' });
    expect(host.room!.seats.every((s) => s.kind === 'bot')).toBe(true);
    env.clock.runUntil(() => host.room?.phase === 'finished');
    expect(host.room!.phase).toBe('finished');
    const last = watcher.updates.at(-1)!;
    expect(last.view.over).toBe(true);
    expect(last.view.seat).toBeNull();
    expect(last.view.standings?.length).toBe(4);
    expect(watcher.updates.length).toBeGreaterThan(50);
    // late joiner of a finished room gets the final state
    const late = env.conn('Late');
    late.send({ t: 'joinRoom', code });
    expect(late.updates[0]).toMatchObject({ snapshot: true, view: { over: true } });
    // rematch
    host.send({ t: 'start' });
    expect(host.room!.phase).toBe('playing');
    env.clock.runUntil(() => host.room?.phase === 'finished');
    expect(host.room!.phase).toBe('finished');
  });

  test('one human + three bots play to completion', () => {
    const env = setup();
    const host = env.conn('Solo');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    host.send({ t: 'start' });
    expect(host.room!.phase).toBe('playing');
    play(env.clock, [host], () => host.room?.phase === 'finished');
    expect(host.room!.phase).toBe('finished');
    expect(host.errors).toEqual([]);
    const ups = host.updates;
    expect(ups.at(-1)!.view.over).toBe(true);
    expect(ups.every((u) => u.view.seat === 0)).toBe(true);
    // seq increases monotonically
    for (let i = 1; i < ups.length; i++) expect(ups[i]!.seq).toBeGreaterThanOrEqual(ups[i - 1]!.seq);
    expect(host.room!.seats[0]).toMatchObject({ kind: 'human', ready: false });
  });

  test('stale or illegal actions are rejected with an error', () => {
    const env = setup();
    const host = env.conn('Solo');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    host.send({ t: 'start' });
    const u = host.updates.at(-1)!;
    expect(u.view.options?.kind).toBe('turn');
    host.send({ t: 'action', decisionId: 'bogus', action: { type: 'pass' } });
    expect(host.last('error')).toMatchObject({ code: 'rejected', message: 'stale decision' });
    host.send({ t: 'action', decisionId: u.decisionId, action: { type: 'pon', tiles: [0, 1] } });
    expect(host.errors).toEqual(['rejected', 'rejected']);
    const spectator = env.conn('Spec');
    spectator.send({ t: 'joinRoom', code: host.room!.code });
    spectator.send({ t: 'action', decisionId: u.decisionId, action: { type: 'pass' } });
    expect(spectator.errors).toEqual(['not_seated']);
    expect(spectator.updates[0]).toMatchObject({ snapshot: true, decisionId: null, view: { seat: null } });
  });

  test('reconnect within grace resumes the seat with a single snapshot', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    const p1 = players[0]!;
    const token = p1.token;
    // let the match run a little with both humans acting (well short of a whole match, however
    // the house players happen to play)
    let steps = 0;
    play(env.clock, [host, p1], () => ++steps > 60);
    p1.drop();
    expect(host.room!.seats[1]).toMatchObject({ kind: 'human', connected: false });
    // while away, the seat is auto-played: the match keeps moving
    const before = host.updates.length;
    steps = 0;
    play(env.clock, [host], () => ++steps > 60);
    expect(host.updates.length).toBeGreaterThan(before);
    expect(host.room!.phase).toBe('playing');

    const back = env.conn('P1', token);
    expect(back.msgs.map((m) => m.t)).toEqual(['welcome', 'room', 'game']);
    expect(back.token).toBe(token);
    expect(back.room!.seats[1]).toMatchObject({ kind: 'human', connected: true, you: true });
    expect(back.updates[0]).toMatchObject({ snapshot: true, view: { seat: 1 } });
    expect(host.room!.seats[1]!.connected).toBe(true);
    // resync sends room + snapshot again
    back.clear();
    back.send({ t: 'resync' });
    expect(back.msgs.map((m) => m.t)).toEqual(['room', 'game']);
    play(env.clock, [host, back], () => host.room?.phase === 'finished');
    expect(host.room!.phase).toBe('finished');
    expect(back.errors).toEqual([]);
  });

  test('grace expiry hands the seat to a bot; host migrates; match completes', () => {
    const env = setup();
    const { host, players } = room(env, ['P1']);
    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    const p1 = players[0]!;
    const hostToken = host.token;
    host.drop();
    expect(p1.room!.hostSeat).toBe(0); // host keeps the role during the grace period
    env.clock.advance(GRACE + 1);
    const r = p1.room!;
    expect(r.seats[0]!.kind).toBe('bot');
    expect(r.hostSeat).toBe(1);
    expect(r.youAreHost).toBe(true);
    // coming back too late: the session still exists, but is no longer in the room
    const late = env.conn('Hostess', hostToken);
    expect(late.token).toBe(hostToken);
    expect(late.room).toBeNull();
    play(env.clock, [p1], () => p1.room?.phase === 'finished');
    expect(p1.room!.phase).toBe('finished');
    expect(p1.room!.seats[0]!.kind).toBe('bot');
  });

  test('leaving mid-match hands the seat to a bot', () => {
    const env = setup();
    const { host, code, players } = room(env, ['P1']);
    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    players[0]!.send({ t: 'leaveRoom' });
    expect(players[0]!.room).toBeNull();
    const seat = host.room!.seats[1]!;
    expect(seat.kind).toBe('bot');
    expect(host.room!.seats.filter((s) => s.kind === 'bot' && s.persona === seat.persona).length).toBe(1);
    play(env.clock, [host], () => host.room?.phase === 'finished');
    expect(host.room!.phase).toBe('finished');
    // everyone leaves → room (and its match) is deleted after a short delay
    host.send({ t: 'leaveRoom' });
    env.clock.advance(5000);
    expect(env.lobby.room(code)).toBeUndefined();
    expect(env.lobby.stats().rooms).toBe(0);
  });

  test('a disconnected human is auto-played and timed matches still progress', () => {
    const env = setup();
    const host = env.conn('Solo');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: DEFAULT_TIMING });
    host.send({ t: 'start' });
    // never act: the decision timer expires and a conservative action is taken
    env.clock.runUntil(() => host.updates.filter((u) => u.view.turn !== 0).length > 5);
    expect(host.updates.some((u) => u.view.turn !== 0)).toBe(true);
  });
});

describe('persistence', () => {
  test('a running match survives a server restart; clients resume with their token', () => {
    const store = new MemoryStore();
    const env = setup({ store, persistDebounceMs: 1000 });
    const host = env.conn('Hostess');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    const code = host.room!.code;
    const watcher = env.conn('Watcher');
    watcher.send({ t: 'joinRoom', code });
    host.send({ t: 'start' });
    let steps = 0;
    play(env.clock, [host], () => ++steps > 150);
    env.clock.advance(1000); // debounce fires
    expect(store.rooms.has(code)).toBe(true);
    env.lobby.flushAll(true);
    const savedLog = store.loadAll()[0]!.match.log.length;
    expect(savedLog).toBeGreaterThan(0);
    const token = host.token;
    const lastSeq = host.updates.at(-1)!.seq;
    env.lobby.dispose();

    // "restart"
    const env2 = setup({ store });
    expect(env2.lobby.restore()).toBe(1);
    const r = env2.lobby.room(code)!;
    expect(r.phase).toBe('playing');
    expect(r.match!.game.log.length).toBe(savedLog);
    const back = env2.conn('Hostess', token);
    expect(back.token).toBe(token);
    expect(back.room).toMatchObject({ code, phase: 'playing', hostSeat: 0, youAreHost: true });
    expect(back.room!.seats[0]).toMatchObject({ kind: 'human', you: true, connected: true });
    expect(back.room!.spectators!.map((s) => s.name)).toEqual(['Watcher']);
    expect(back.updates[0]).toMatchObject({ snapshot: true, view: { seat: 0 } });
    expect(lastSeq).toBeGreaterThan(0);
    play(env2.clock, [back], () => back.room?.phase === 'finished');
    expect(back.room!.phase).toBe('finished');
    expect(store.rooms.has(code)).toBe(false); // finished matches are not kept
  });

  test('a marathon at high stakes survives a restart late in the match and plays to its end', () => {
    const store = new MemoryStore();
    const env = setup({ store, persistDebounceMs: 1000 });
    const host = env.conn('Hostess');
    const opts = { length: 'double', stakes: 10, money: 1_000_000, startingPoints: 50000, bust: false, minFaan: 0 };
    host.send({ t: 'createRoom', config: { variant: 'hk', opts }, timing: UNTIMED });
    expect(host.room!.config.opts).toMatchObject(opts);
    const code = host.room!.code;
    host.send({ t: 'start' });
    /** Play on, forgetting old updates: thousands pass in a match this long. */
    const until = (env: ReturnType<typeof setup>, c: TestConn, done: () => boolean) => play(env.clock, [c], () => {
      if (c.msgs.length > 100) c.msgs = [c.msgs.findLast((m) => m.t === 'room')!, c.msgs.findLast((m) => m.t === 'welcome')!, ...c.msgs.filter((m) => m.t === 'game').slice(-5)];
      return done();
    });
    const view = (c: TestConn) => c.last('game')!.update.view;
    until(env, host, () => view(host).handsPlayed >= 20);
    const { handsPlayed, players } = view(host);
    expect(handsPlayed).toBe(20);
    env.lobby.flushAll(true);
    env.lobby.dispose();

    const env2 = setup({ store });
    expect(env2.lobby.restore()).toBe(1);
    const back = env2.conn('Hostess', host.token);
    expect(view(back)).toMatchObject({ handsPlayed, config: { opts } });
    expect(view(back).players.map((p) => p.points)).toEqual(players.map((p) => p.points));
    until(env2, back, () => back.room?.phase === 'finished');
    expect(view(back).over).toBe(true);
    expect(view(back).handsPlayed).toBeGreaterThanOrEqual(32);
    expect(view(back).players.reduce((sum, p) => sum + p.points, 0)).toBe(200000);
    expect(store.rooms.has(code)).toBe(false);
  }, 20000);

  test('restored seats whose players never return go to bots; the empty room is deleted', () => {
    const store = new MemoryStore();
    const env = setup({ store });
    const host = env.conn('Hostess');
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    const code = host.room!.code;
    host.send({ t: 'start' });
    env.lobby.flushAll(true);
    env.lobby.dispose();

    // with real-ish pacing the match is still running when the grace period ends
    const slow = { botTurn: [1000, 1000], botClaim: [500, 500], botSetup: [500, 500], autoplay: 1000, botContinue: 500 } satisfies typeof INSTANT_PACING;
    const env2 = setup({ store, emptyRoomMs: 1000, pacing: slow });
    env2.lobby.restore();
    env2.clock.advance(GRACE + 1);
    expect(env2.lobby.room(code)?.phase).toBe('playing');
    expect(env2.lobby.room(code)?.seats[0]!.kind).toBe('bot');
    env2.clock.advance(1000);
    expect(env2.lobby.room(code)).toBeUndefined();
    expect(store.rooms.has(code)).toBe(false);
  });

  test('corrupt persisted data is skipped', () => {
    const store = new MemoryStore();
    store.rooms.set('ZZZZZ', JSON.stringify({ version: 1, code: 'ZZZZZ', match: { version: 1, config: { variant: 'riichi', opts: {} }, seed: 'x', seats: [], timing: UNTIMED, log: [{ bogus: true }] }, humans: [null, null, null, null], spectators: [], hostToken: null }));
    const env = setup({ store });
    expect(env.lobby.restore()).toBe(0);
    expect(env.logs.some((l) => l.includes('could not restore'))).toBe(true);
  });
});

describe('tables with a different number of seats', () => {
  const three = { variant: 'sanma', opts: { length: 'east' } };

  test('a full room refuses to displace a human and a smaller table rejects a fourth seat', () => {
    const env = setup();
    const { host, players } = room(env, ['South', 'West', 'North']);
    players[1]!.send({ t: 'ready', ready: true });
    const before = host.room;
    host.send({ t: 'setConfig', config: three });
    expect(host.errors).toEqual(['too_many_players']);
    host.send({ t: 'resync' });
    expect(host.room).toEqual(before);
    host.send({ t: 'setSeat', seat: 1, kind: 'open' });
    host.send({ t: 'setConfig', config: three });
    expect(host.room!.seats.map(s => s.name)).toEqual(['Hostess', 'North', 'West']);
    expect(host.room!.seats[2]!.ready).toBe(false);
    expect(players[2]!.room!.seats[1]!.you).toBe(true);
    players[0]!.send({ t: 'takeSeat', seat: 3 });
    host.send({ t: 'setSeat', seat: 3, kind: 'bot' });
    expect(host.errors.at(-1)).toBe('seat_taken');
    expect(players[0]!.errors.at(-1)).toBe('seat_taken');
    host.send({ t: 'setConfig', config: { variant: 'mcr', opts: {} } });
    expect(host.room!.seats.map(s => s.kind)).toEqual(['human', 'human', 'human', 'open']);
    players[0]!.send({ t: 'takeSeat', seat: 3 });
    expect(host.room!.seats[3]!.name).toBe('South');
  });

  test('a host seated at North keeps the room, three humans reconnect and rematch with four seats', () => {
    const env = setup();
    const { host, players } = room(env, ['Right', 'Left']);
    host.send({ t: 'takeSeat', seat: 3 });
    host.send({ t: 'setSeat', seat: 0, kind: 'bot', persona: 'fox' });
    host.send({ t: 'setConfig', config: three });
    expect(host.room!.hostSeat).toBe(0);
    for (const guest of players) guest.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    const old = [host, ...players];
    const before = old.map(p => p.updates.at(-1)!.view);
    const back = old.map((client, i) => {
      const token = client.token;
      client.drop();
      const next = env.conn(['Hostess', 'Right', 'Left'][i]!, token);
      const v = next.updates[0]!.view;
      expect(v.players).toHaveLength(3);
      expect(v.seat).toBe(i);
      expect(v.hand).toEqual(before[i]!.hand);
      expect(v.drawn).toBe(before[i]!.drawn);
      return next;
    });
    play(env.clock, back, () => back[0]!.room?.phase === 'finished');
    for (const client of back) {
      expect(client.errors).toEqual([]);
      expect(client.updates.at(-1)!.view.standings).toHaveLength(3);
    }
    const owner = back[0]!;
    owner.send({ t: 'setConfig', config: { variant: 'american', opts: { hands: 1 } } });
    for (const guest of back.slice(1)) guest.send({ t: 'ready', ready: true });
    owner.send({ t: 'start' });
    expect(owner.room!.seats).toHaveLength(4);
    expect(owner.last('game')!.update.view.options?.kind).toBe('exchange');
    expect(env.logs.filter(l => /rejected|error|fallback/i.test(l))).toEqual([]);
  });
});
