/** The lobby's client against a lobby that says only what the test tells it to: slow answers, silence, and a rematch. */
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { Game, projectView } from '@mahjong/engine';
import { DEFAULT_TIMING, PROTOCOL_VERSION, type ClientMessage, type GameUpdate, type RoomInfo, type ServerMessage } from '@mahjong/protocol';
import type { Channel } from '../src/net/channel.ts';
import type { Link } from '../src/net/links.ts';
import { OnlineClient } from '../src/net/online.ts';
import { pretendBrowser } from './net-helpers.ts';

let undo: () => void;
beforeEach(() => {
  undo = pretendBrowser();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  undo();
});

/** Let promises run, which hurried time does not do by itself. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    jest.advanceTimersByTime(100);
    await settle();
  }
};

const room = (phase: RoomInfo['phase']): ServerMessage => ({ t: 'room', room: { code: 'ABC234', hostSeat: 0, phase, config: { variant: 'riichi', opts: {} }, level: 'normal', timing: DEFAULT_TIMING, listed: false, youAreHost: false, seats: [], spectators: [] } });
const game = (seed: string, seq: number): GameUpdate => {
  const g = Game.create({ variant: 'riichi', opts: {} }, seed);
  return { seq, events: g.start(), view: projectView(g, 0), decisionId: null, deadline: null };
};

/** A client, and the other end of its line. Pings are answered after `delay` ms, or never. */
async function line(delay: () => number | null, kind: Link['kind'] = 'code') {
  const sent: ClientMessage[] = [], states: string[] = [];
  let opened = 0;
  let say: (m: ServerMessage) => void = () => {};
  let drop: Channel | undefined;
  const link: Link = {
    kind,
    open: async () => {
      opened++;
      const channel: Channel = (drop = {
        path: 'relay', onMessage: () => {}, onClose: () => {}, close: () => {},
        send: (text) => {
          const m = JSON.parse(text) as ClientMessage;
          sent.push(m);
          if (m.t === 'hello') say({ t: 'welcome', protocol: PROTOCOL_VERSION, token: 'x'.repeat(32), name: 'Ada', serverTime: 0 });
          const ms = delay();
          if (m.t === 'ping' && ms !== null) setTimeout(() => channel.onMessage(JSON.stringify({ t: 'pong', at: m.at, serverTime: 0 } satisfies ServerMessage)), ms);
        },
      });
      say = (m) => channel.onMessage(JSON.stringify(m));
      return channel;
    },
    token: () => undefined, remember: () => {}, close: () => {},
  };
  const client = new OnlineClient({ name: 'Ada', avatar: 'fox' }, link);
  client.state.subscribe((s) => void states.push(s));
  await settle();
  return { client, sent, states, opened: () => opened, say: (m: ServerMessage) => say(m), cut: () => drop!.onClose() };
}

test('a line whose answers take seconds is slow, not lost', async () => {
  const s = await line(() => 4500);
  await pass(60_000);
  expect([s.opened(), s.client.state.value, s.client.latency.value]).toEqual([1, 'open', 4500]);
  s.client.close();
});

test('a line that stops answering is given up within half a minute, and dialled again', async () => {
  let dead = false;
  const s = await line(() => (dead ? null : 80));
  await pass(20_000);
  expect(s.states).toEqual(['connecting', 'open']);
  dead = true;
  await pass(12_000);
  expect(s.opened()).toBe(1);
  await pass(25_000);
  expect(s.opened()).toBe(2);
  expect(s.states).toEqual(['connecting', 'open', 'reconnecting', 'open']);
  s.client.close();
});

test('someone who comes to a rematch gets the new match, not the end of the last', async () => {
  const s = await line(() => 30);
  const first = game('one', 90), second = game('two', 1);
  const heard = () => {
    const got: GameUpdate[] = [];
    s.client.match().subscribe((u) => void got.push(u));
    return got;
  };
  s.say(room('playing'));
  s.say({ t: 'game', update: first });
  expect(heard().map((u) => u.seq)).toEqual([90]);
  s.say(room('finished'));
  // the standings can still be looked at
  expect(heard().map((u) => u.seq)).toEqual([90]);
  s.say(room('playing'));
  const got = heard();
  expect(got).toEqual([]);
  s.say({ t: 'game', update: second });
  expect(got.map((u) => u.view.hand)).toEqual([second.view.hand]);
  s.client.close();
});

test('whoever has left a room on the server is not brought back by what was on its way', async () => {
  const s = await line(() => 30, 'server');
  s.say(room('playing'));
  s.client.leaveRoom();
  const got: GameUpdate[] = [];
  s.client.match().subscribe((u) => void got.push(u));
  s.say({ t: 'game', update: game('one', 5) });
  s.say(room('playing'));
  expect([s.client.room.value, got]).toEqual([null, []]);
  s.say({ t: 'room', room: null });
  s.say(room('lobby'));
  expect(s.client.room.value?.phase).toBe('lobby');

  // the line breaks before the server hears of it: then it is told again
  s.client.leaveRoom();
  s.cut();
  const before = s.sent.length;
  await pass(1500);
  expect(s.opened()).toBe(2);
  s.say(room('lobby'));
  expect(s.client.room.value).toBeNull();
  expect(s.sent.slice(before).filter((m) => m.t === 'leaveRoom')).toHaveLength(1);
  s.say({ t: 'room', room: null });

  // and someone who leaves while cut off says so once
  s.say(room('lobby'));
  s.cut();
  s.client.leaveRoom();
  const then = s.sent.length;
  await pass(1500);
  expect(s.sent.slice(then).filter((m) => m.t === 'leaveRoom')).toHaveLength(1);
  s.client.close();
});
