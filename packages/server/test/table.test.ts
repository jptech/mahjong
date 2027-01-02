/** What friends do at a table around the game itself: coming and going, mixed house players, neighbours. */
import { DEAL_MS } from '@mahjong/host';
import { afterEach, describe, expect, test } from 'bun:test';
import { DEFAULT_TIMING, PROTOCOL_VERSION, UNTIMED } from '@mahjong/protocol';
import { isPersistedRoom, MemoryStore, networkOf, type PersistedRoom } from '../src/index.ts';
import { requestNetwork } from '../src/server.ts';
import { pickPersona } from '../src/util.ts';
import { disposeAll, GRACE, play, RIICHI_EAST, room, setup, TestConn } from './helpers.ts';

afterEach(disposeAll);

const SLOW = { botTurn: [1000, 1000], botClaim: [500, 500], botSetup: [500, 500], autoplay: 1000, botContinue: 500 } as const;
const slow = () => ({ ...SLOW, botTurn: [...SLOW.botTurn], botClaim: [...SLOW.botClaim], botSetup: [...SLOW.botSetup] }) as { botTurn: [number, number]; botClaim: [number, number]; botSetup: [number, number]; autoplay: number; botContinue: number };

describe('house players', () => {
  test('do not look like the people at the table while there is someone else to ask', () => {
    const everyone = Array.from({ length: 8 }, (_, i) => i).reduce<string[]>((used) => [...used, pickPersona(used)], []);
    expect(new Set(everyone).size).toBe(8);
    expect(pickPersona([], ['crane', 'fox'])).toBe('tiger');
    expect(pickPersona(['tiger'], ['crane', 'fox'])).toBe('tortoise');
    // better a second crane than nobody
    expect(pickPersona(everyone.filter((id) => id !== 'crane'), ['crane'])).toBe('crane');

    const env = setup();
    const host = new TestConn(env.lobby, env.clock);
    host.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Hostess', avatar: 'fox' });
    host.send({ t: 'createRoom', config: RIICHI_EAST, timing: UNTIMED });
    host.send({ t: 'start' });
    expect(host.room!.seats.map((s) => s.persona)).toEqual([undefined, 'crane', 'tiger', 'tortoise']);
  });

  test('each plays at a level of its own, through the match, a save and a new portrait', () => {
    const store = new MemoryStore();
    const env = setup({ store });
    const { host, code, players } = room(env, ['P1']);
    host.send({ t: 'setLevel', level: 'hard' });
    host.send({ t: 'setSeat', seat: 2, kind: 'bot', persona: 'fox' });
    host.send({ t: 'setSeat', seat: 3, kind: 'bot', persona: 'tiger' });
    expect(host.room!.seats.map((s) => s.level)).toEqual([undefined, undefined, 'hard', 'hard']);
    host.send({ t: 'setLevel', level: 'easy', seat: 2 });
    host.send({ t: 'setSeat', seat: 2, kind: 'bot', persona: 'owl' });
    expect(players[0]!.room!.seats.map((s) => [s.persona, s.level])).toEqual([[undefined, undefined], [undefined, undefined], ['owl', 'easy'], ['tiger', 'hard']]);
    expect(host.room!.level).toBe('hard');

    players[0]!.send({ t: 'setLevel', level: 'easy', seat: 3 });
    expect(players[0]!.errors.at(-1)).toBe('not_host');
    host.send({ t: 'setLevel', level: 'easy', seat: 1 }); // a person
    host.send({ t: 'setLevel', level: 'brutal', seat: 2 });
    expect(host.errors.slice(-2)).toEqual(['seat_taken', 'bad_level']);

    players[0]!.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    expect(env.lobby.room(code)!.match!.serialize().seats.map((s) => s.level)).toEqual([undefined, undefined, 'easy', 'hard']);
    env.lobby.flushAll(true);
    env.lobby.dispose();
    const env2 = setup({ store });
    env2.lobby.restore();
    expect(env2.conn('Hostess', host.token).room!.seats.map((s) => s.level)).toEqual([undefined, undefined, 'easy', 'hard']);
  });

  test('whoever fills an open seat plays at the level set there', () => {
    const { host } = room(setup());
    host.send({ t: 'setSeat', seat: 1, kind: 'bot' });
    host.send({ t: 'setLevel', level: 'hard', seat: 3 });
    expect([host.room!.level, host.room!.seats[1]!.level]).toEqual(['hard', 'normal']);
    host.send({ t: 'start' });
    expect(host.room!.seats.map((s) => s.level)).toEqual([undefined, 'normal', 'hard', 'hard']);
  });

  test('a choice for everyone replaces the single ones', () => {
    const { host } = room(setup());
    for (const seat of [1, 2]) host.send({ t: 'setSeat', seat, kind: 'bot' });
    host.send({ t: 'setLevel', level: 'hard', seat: 1 });
    expect(host.room!.seats.map((s) => s.level)).toEqual([undefined, 'hard', 'normal', undefined]);
    host.send({ t: 'setLevel', level: 'easy' });
    expect(host.room!.seats.map((s) => s.level)).toEqual([undefined, 'easy', 'easy', undefined]);
  });
});

describe('coming and going', () => {
  test('someone who joins to play gets a seat and is ready; a full table lets them watch', () => {
    const env = setup();
    const { host, code } = room(env);
    host.send({ t: 'setSeat', seat: 1, kind: 'bot' });
    const names = ['Ann', 'Ben', 'Cy'].map((name) => {
      const c = env.conn(name);
      c.send({ t: 'joinRoom', code, sit: true });
      return c;
    });
    expect(host.room!.seats.map((s) => [s.kind, s.name, s.ready])).toEqual([
      ['human', 'Hostess', false], ['bot', expect.any(String), true], ['human', 'Ann', true], ['human', 'Ben', true],
    ]);
    expect(host.room!.spectators.map((s) => s.name)).toEqual(['Cy']);
    host.send({ t: 'start' });
    expect(host.room!.phase).toBe('playing');
    expect(names[0]!.updates[0]!.view.seat).toBe(2);
    expect(names[2]!.updates[0]!.view.seat).toBeNull();
  });

  test('a latecomer takes over from a house player and sees only that hand', () => {
    const env = setup({ pacing: slow() });
    const { host, code } = room(env);
    host.send({ t: 'start' });
    const late = env.conn('Late');
    late.send({ t: 'joinRoom', code, sit: true });
    expect(late.room!.seats.some((s) => s.you)).toBe(false); // the house keeps its seats until asked
    late.send({ t: 'takeSeat', seat: 0 });
    expect(late.errors).toEqual(['seat_taken']);
    late.clear();
    late.send({ t: 'takeSeat', seat: 2 });
    expect(late.room!.seats[2]).toMatchObject({ kind: 'human', name: 'Late', you: true, connected: true });
    expect(late.updates).toHaveLength(1);
    const { view, snapshot } = late.updates[0]!;
    expect(snapshot).toBe(true);
    expect(view.seat).toBe(2);
    expect(view.hand.length).toBeGreaterThan(0);
    expect(view.hand).toEqual(env.lobby.room(code)!.match!.snapshot(2).view.hand);
    late.send({ t: 'takeSeat', seat: 3 });
    expect(late.errors).toEqual(['bad_phase']);
    play(env.clock, [host, late], () => host.room?.phase === 'finished');
    expect(late.room!.phase).toBe('finished');
  });

  test('a player who was away too long gets the same seat back, unless someone has it', () => {
    const env = setup({ pacing: slow() });
    const { host, code, players } = room(env, ['P1', 'P2']);
    for (const p of players) p.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    for (const p of players) p.drop();
    env.clock.advance(GRACE + 1);
    expect(host.room!.seats.map((s) => s.kind)).toEqual(['human', 'bot', 'bot', 'bot']);
    const other = env.conn('Other');
    other.send({ t: 'joinRoom', code });
    other.send({ t: 'takeSeat', seat: 2 });
    const back = players.map((p, i) => {
      const c = env.conn(`P${i + 1}`, p.token);
      expect(c.room).toBeNull();
      c.send({ t: 'joinRoom', code, sit: true });
      return c;
    });
    expect(back[0]!.room!.seats[1]).toMatchObject({ you: true, name: 'P1' });
    expect(back[0]!.updates.at(-1)!.view.seat).toBe(1);
    expect(back[1]!.room!.seats[2]).toMatchObject({ you: false, name: 'Other' });
    expect(back[1]!.updates.at(-1)!.view.seat).toBeNull();
  });

  test('standing up: an open seat before the match, a house player during it', () => {
    const env = setup({ pacing: slow() });
    const { host, players } = room(env, ['P1']);
    const p1 = players[0]!;
    p1.send({ t: 'stand' });
    expect(p1.room!.seats[1]!.kind).toBe('open');
    expect(p1.room!.spectators).toMatchObject([{ name: 'P1', you: true }]);
    p1.send({ t: 'stand' });
    expect(p1.errors).toEqual(['not_seated']);
    p1.send({ t: 'takeSeat', seat: 1 });
    p1.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    p1.send({ t: 'stand' });
    expect(host.room!.seats[1]!.kind).toBe('bot');
    expect(p1.updates.at(-1)).toMatchObject({ snapshot: true, view: { seat: null, hand: [] } });
    p1.send({ t: 'takeSeat', seat: 1 });
    expect(p1.updates.at(-1)).toMatchObject({ snapshot: true, view: { seat: 1 } });
  });

  test('whoever has seen a hand can sit nowhere else until the next deal', () => {
    const env = setup({ pacing: slow() });
    const { host, code, players } = room(env, ['P1']);
    const p1 = players[0]!;
    p1.send({ t: 'ready', ready: true });
    host.send({ t: 'start' });
    p1.send({ t: 'stand' });
    p1.clear();
    p1.send({ t: 'takeSeat', seat: 2 });
    expect(p1.errors).toEqual(['seen_hand']);
    expect(p1.updates).toEqual([]);
    // leaving the table and coming back changes nothing
    p1.send({ t: 'leaveRoom' });
    p1.send({ t: 'joinRoom', code });
    p1.send({ t: 'takeSeat', seat: 3 });
    expect(p1.errors).toEqual(['seen_hand', 'seen_hand']);
    p1.send({ t: 'takeSeat', seat: 1 });
    expect(p1.updates.at(-1)!.view.seat).toBe(1);
    p1.send({ t: 'stand' });
    const match = env.lobby.room(code)!.match!, hand = match.game.state.handsPlayed;
    play(env.clock, [host], () => match.game.state.handsPlayed > hand);
    p1.send({ t: 'takeSeat', seat: 2 });
    expect(p1.updates.at(-1)!.view.seat).toBe(2);
  });

  test('a connection that does not say hello is closed', () => {
    const env = setup({ maxConnections: 2 });
    const silent = env.conn(), friend = env.conn('Ada');
    expect(env.lobby.canAccept).toBe(false);
    env.clock.advance(16_000);
    expect(silent.closed?.code).toBe(4003);
    expect(friend.closed).toBeNull();
    expect(env.lobby.canAccept).toBe(true);
  });

  test('the host removes a player, who cannot come back', () => {
    const env = setup({ pacing: slow() });
    const { host, code, players } = room(env, ['P1', 'P2']);
    for (const p of players) p.send({ t: 'ready', ready: true });
    const member = host.room!.seats[1]!.member!;
    players[1]!.send({ t: 'kick', member });
    expect(players[1]!.errors).toEqual(['not_host']);
    host.send({ t: 'kick', member: host.room!.seats[0]!.member });
    host.send({ t: 'kick', member: 999 });
    expect(host.errors).toEqual(['not_in_room', 'not_in_room']);
    host.send({ t: 'start' });
    host.send({ t: 'kick', member });
    expect(players[0]!.errors).toEqual(['removed']);
    expect(players[0]!.room).toBeNull();
    expect(host.room!.seats[1]!.kind).toBe('bot');
    players[0]!.send({ t: 'joinRoom', code, sit: true });
    expect(players[0]!.errors).toEqual(['removed', 'removed']);
    expect(host.room!.spectators).toEqual([]);
  });

  test('closing the lobby tells everyone and forgets the rooms', () => {
    const store = new MemoryStore();
    const env = setup({ store });
    const { host, players } = room(env, ['P1']);
    env.lobby.flushAll(true);
    expect(store.rooms.size).toBe(1);
    env.lobby.close();
    expect(players[0]!.errors).toEqual(['room_closed']);
    expect(players[0]!.closed?.code).toBe(4002);
    expect(host.closed?.code).toBe(4002);
    expect(store.rooms.size).toBe(0);
    expect(env.lobby.stats().rooms).toBe(0);
  });
});

test('a table that has not started survives a restart with its seats, rules and levels', () => {
  const store = new MemoryStore();
  const env = setup({ store, persistDebounceMs: 100 });
  const { host, code, players } = room(env, ['P1']);
  host.send({ t: 'setSeat', seat: 2, kind: 'bot', persona: 'crane' });
  host.send({ t: 'setLevel', level: 'hard', seat: 2 });
  host.send({ t: 'setListed', listed: false });
  players[0]!.send({ t: 'ready', ready: true });
  env.clock.advance(100);
  env.lobby.dispose();
  const env2 = setup({ store });
  expect(env2.lobby.restore()).toBe(1);
  const back = env2.conn('Hostess', host.token), p1 = env2.conn('P1', players[0]!.token);
  expect(back.room).toMatchObject({ code, phase: 'lobby', youAreHost: true, listed: false, config: RIICHI_EAST, timing: UNTIMED });
  expect(back.room!.seats.map((s) => [s.kind, s.persona, s.level])).toEqual([['human', undefined, undefined], ['human', undefined, undefined], ['bot', 'crane', 'hard'], ['open', undefined, undefined]]);
  // P1 was ready before it
  expect(back.room!.seats[1]!.ready).toBe(true);
  back.send({ t: 'start' });
  expect(p1.room!.phase).toBe('playing');
  // a record that does not add up is not taken
  const record = JSON.parse(store.rooms.get(code)!) as PersistedRoom;
  expect(isPersistedRoom(record)).toBe(true);
  for (const change of [{ table: undefined }, { table: { ...record.table!, seats: [] } }, { table: { ...record.table!, timing: null } }, { humans: [] }, { code: 'O0' }]) {
    expect(isPersistedRoom({ ...record, ...change })).toBe(false);
  }
});

test('after a restart the table still knows who was sent away, whose seat it was, and who has seen a hand', () => {
  const store = new MemoryStore();
  const env = setup({ store, pacing: slow() });
  const { host, code, players } = room(env, ['Gone', 'Late', 'Peek']);
  const [gone, late, peek] = players as [TestConn, TestConn, TestConn];
  for (const p of players) p.send({ t: 'ready', ready: true });
  host.send({ t: 'start' });
  host.send({ t: 'kick', member: host.room!.seats[1]!.member! });
  late.drop();
  env.clock.advance(GRACE + 1);
  // one who only watches now, and has seen the tiles of seat 3
  peek.send({ t: 'stand' });
  expect(host.room!.seats.map((s) => s.kind)).toEqual(['human', 'bot', 'bot', 'bot']);
  env.lobby.flushAll(true);
  env.lobby.dispose();

  const env2 = setup({ store, pacing: slow() });
  expect(env2.lobby.restore()).toBe(1);
  env2.conn('Hostess', host.token);
  const gone2 = env2.conn('Gone', gone.token), late2 = env2.conn('Late', late.token), peek2 = env2.conn('Peek', peek.token);
  gone2.send({ t: 'joinRoom', code, sit: true });
  expect([gone2.errors, gone2.room]).toEqual([['removed'], null]);
  peek2.send({ t: 'takeSeat', seat: 1 });
  expect(peek2.errors).toEqual(['seen_hand']);
  late2.send({ t: 'joinRoom', code, sit: true });
  expect(late2.room!.seats[2]).toMatchObject({ you: true, name: 'Late' });
  expect(late2.updates.at(-1)!.view.seat).toBe(2);
  peek2.send({ t: 'takeSeat', seat: 3 });
  expect(peek2.updates.at(-1)!.view.seat).toBe(3);

  const record = JSON.parse(store.rooms.get(code)!) as PersistedRoom;
  expect(record.past!.length).toBe(3);
  expect(isPersistedRoom(record)).toBe(true);
  for (const bad of [{}, { removed: 1 }, { seat: 'E' }, { knows: null }, { knows: { seat: 1 } }]) {
    const entry = Object.keys(bad).length ? { ...record.past![0], ...bad } : bad;
    expect(isPersistedRoom({ ...record, past: [entry] })).toBe(false);
  }
});

describe('chat', () => {
  test('a quick phrase travels as an id, and you know your own lines', () => {
    const { host, players } = room(setup(), ['P1']);
    host.send({ t: 'quick', phrase: 'nice' });
    expect(players[0]!.last('chat')).toMatchObject({ from: 'Hostess', seat: 0, phrase: 'nice', text: '', you: false });
    expect(host.last('chat')!.you).toBe(true);
    host.send({ t: 'quick', phrase: 'rude' });
    expect(host.errors).toEqual(['bad_message']);
  });
});

describe('far from the table', () => {
  test('a slow connection gets that much longer on its clock, within reason', () => {
    const late = (rtt: number) => {
      const env = setup();
      const host = env.conn('Solo');
      host.send({ t: 'ping', at: 1, rtt });
      host.send({ t: 'createRoom', config: RIICHI_EAST, timing: DEFAULT_TIMING });
      host.send({ t: 'start' });
      play(env.clock, [], () => host.updates.at(-1)?.view.options?.kind === 'turn');
      const from = env.clock.now(), shown = host.updates.at(-1)!.deadline!;
      // the deal is watched first
      expect(shown.used).toBe(-DEAL_MS);
      const id = host.updates.at(-1)!.decisionId;
      env.clock.runUntil(() => host.updates.at(-1)!.decisionId !== id);
      return env.clock.now() - from + shown.used - shown.base - shown.bank;
    };
    expect([late(0), late(300), late(60_000)]).toEqual([600, 900, 3100]);
  });

  test('the room hears of a round trip when it changes how the table feels', () => {
    const { host, players } = room(setup(), ['P1']);
    host.clear();
    const p1 = players[0]!;
    p1.send({ t: 'ping', at: 1, rtt: 40 });
    p1.send({ t: 'ping', at: 2, rtt: 60 });
    expect(host.all('room')).toHaveLength(1);
    expect(host.room!.seats[1]!.rtt).toBe(40);
    p1.send({ t: 'ping', at: 3, rtt: 700 });
    expect(host.room!.seats[1]!.rtt).toBe(700);
    p1.drop();
    expect(host.room!.seats[1]!.rtt).toBeUndefined();
    p1.send({ t: 'ping', at: 4, rtt: -1 });
    expect(host.all('room')).toHaveLength(3);
  });
});

describe('tables on your network', () => {
  const neighbour = (env: ReturnType<typeof setup>, name: string, network?: string) => {
    const c = new TestConn(env.lobby, env.clock, network);
    return c.hello(name);
  };

  test('only neighbours see them, and only while they are listed', () => {
    const env = setup();
    const host = neighbour(env, 'Host', '203.0.113.5');
    const near = neighbour(env, 'Near', '203.0.113.5'), far = neighbour(env, 'Far', '198.51.100.7'), unknown = neighbour(env, 'Unknown');
    host.send({ t: 'createRoom', config: RIICHI_EAST });
    const browse = (c: TestConn) => {
      c.send({ t: 'browse' });
      return c.last('tables')!.tables;
    };
    expect(browse(near)).toEqual([{ code: host.room!.code, host: 'Host', avatar: 'cat', variant: 'riichi', seats: 4, open: 3, phase: 'lobby' }]);
    expect(browse(far)).toEqual([]);
    expect(browse(unknown)).toEqual([]);
    host.send({ t: 'setListed', listed: false });
    expect(near.room).toBeNull();
    expect(browse(near)).toEqual([]);
    near.send({ t: 'joinRoom', code: host.room!.code });
    near.send({ t: 'setListed', listed: true });
    expect(near.errors).toEqual(['not_host']);
  });

  test('who is a neighbour', () => {
    for (const a of ['127.0.0.1', '::1', '10.1.2.3', '192.168.1.20', '172.20.0.4', '::ffff:192.168.0.9', 'fe80::1', 'fd12::9']) expect([a, networkOf(a)]).toEqual([a, 'local']);
    expect(networkOf('172.32.0.1')).toBe('172.32.0.1');
    expect(networkOf('::ffff:203.0.113.5')).toBe('203.0.113.5');
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe(networkOf('2001:0db8:1:2:bbbb:cccc:0:1'));
    expect(networkOf('2001:db8:1:2::1')).not.toBe(networkOf('2001:db8:1:3::1'));
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
  });

  test('behind a proxy nobody is a neighbour until the proxy is trusted', () => {
    expect(requestNetwork('192.168.1.4', null, false)).toBe('local');
    expect(requestNetwork('10.0.0.1', '203.0.113.5', false)).toBeUndefined();
    expect(requestNetwork('10.0.0.1', 'spoofed, 203.0.113.5', true)).toBe('203.0.113.5');
    expect(requestNetwork(undefined, null, true)).toBeUndefined();
  });
});

describe('characters at the table', () => {
  const faces = (c: TestConn) => c.room!.seats.filter((s) => s.kind !== 'open').map((s) => s.avatar);

  test('nobody looks like anybody else, and a reload does not change that', () => {
    const env = setup();
    const join = (name: string) => new TestConn(env.lobby, env.clock).hello(name);
    const host = join('Host');
    host.send({ t: 'createRoom', config: RIICHI_EAST });
    host.send({ t: 'setSeat', seat: 3, kind: 'bot', persona: 'crane' });
    const code = host.room!.code;
    // everyone says they are the cat
    const ben = join('Ben'), cho = join('Cho');
    for (const c of [ben, cho]) c.send({ t: 'joinRoom', code, sit: true });
    expect(faces(host)[0]).toBe('cat');
    expect(new Set(faces(host)).size).toBe(4);

    const mine = ben.room!.seats[1]!.avatar;
    ben.drop();
    const again = new TestConn(env.lobby, env.clock).hello('Ben', ben.token);
    expect(again.room!.seats[1]).toMatchObject({ name: 'Ben', avatar: mine });
  });

  test('a player picks another character, but not one that is taken', () => {
    const env = setup();
    const host = new TestConn(env.lobby, env.clock).hello('Host'), guest = new TestConn(env.lobby, env.clock).hello('Guest');
    host.send({ t: 'createRoom', config: RIICHI_EAST });
    host.send({ t: 'setSeat', seat: 2, kind: 'bot', persona: 'tiger' });
    guest.send({ t: 'joinRoom', code: host.room!.code, sit: true });
    guest.send({ t: 'setAvatar', avatar: 'owl' });
    expect(host.room!.seats[1]!.avatar).toBe('owl');
    for (const taken of ['cat', 'tiger']) {
      guest.send({ t: 'setAvatar', avatar: taken });
      expect(guest.errors.pop()).toBe('avatar_taken');
    }
    expect(host.room!.seats[1]!.avatar).toBe('owl');
    host.send({ t: 'start' });
    guest.send({ t: 'setAvatar', avatar: 'rabbit' });
    expect(guest.errors.at(-1)).toBe('bad_phase');
  });
});
