/** Tables as the page sees them, on a real server: invitations, and a whole match followed by another. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { decide, persona } from '@mahjong/ai';
import { UNTIMED, type GameUpdate } from '@mahjong/protocol';
import { INSTANT_PACING } from '@mahjong/host';
import { createServer, Lobby } from '@mahjong/server';
import { ServerLink } from '../src/net/links.ts';
import { OnlineClient } from '../src/net/online.ts';
import { online, screen, session } from '../src/state/app.ts';
import { joinTable, readInvitation, trouble } from '../src/state/tables.ts';
import { pretendBrowser, until } from './net-helpers.ts';

let undo: () => void;
let server: ReturnType<typeof createServer>;
const lobby = new Lobby({ pacing: INSTANT_PACING, rate: { burst: 100_000, perSecond: 10_000 }, log: () => {} });
beforeAll(() => {
  server = createServer({ lobby, hostname: '127.0.0.1', port: 0, production: true, log: () => {} });
  const at = new URL(`http://127.0.0.1:${server.port}/`);
  undo = pretendBrowser({ location: at, history: { replaceState() {} } });
});
afterAll(async () => {
  online.value?.close();
  session.value?.close();
  online.value = session.value = null;
  screen.value = 'loading';
  lobby.dispose();
  await server.stop(true);
  undo();
});

test('a code, a link and a link with the table’s key all lead to the table', () => {
  expect(readInvitation(' abc 234 ')).toEqual({ code: 'ABC234' });
  expect(readInvitation('https://example.org/mahjong/#table=ABC234.0123456789abcdef')).toEqual({ code: 'ABC234', table: '0123456789abcdef' });
  expect(readInvitation('ABC234.0123456789abcdef')).toEqual({ code: 'ABC234', table: '0123456789abcdef' });
  expect(readInvitation('http://192.168.1.5:3000/?room=ABC234')).toEqual({ code: 'ABC234' });
  // a key cut short in copying is no key
  expect(readInvitation('https://example.org/#table=ABC234.0123')).toEqual({ code: 'ABC234' });
  joinTable('ABC');
  expect(trouble.value).toContain('six letters');
  expect(online.value).toBeNull();
});

test('a guest who still looks at the standings is taken to the next match', async () => {
  // a page of its own: it does not share the token kept by this one
  const friend = new OnlineClient({ name: 'Ada', avatar: 'fox' }, Object.assign(new ServerLink(), { token: () => undefined, remember: () => {} }));
  friend.createRoom({ variant: 'riichi', opts: { length: 'east' } }, 'easy', false, UNTIMED);
  await until('the table', () => friend.room.value);
  joinTable(friend.room.value!.code);
  await until('the guest', () => friend.room.value!.seats[1]!.kind === 'human');
  const me = online.value!;

  const player = (c: OnlineClient, id: string) => {
    const match = c.match();
    return match.subscribe((u: GameUpdate) => {
      if (u.decisionId && u.view.options) match.submit(u.decisionId, decide(u.view, persona(id), () => 0.5));
    });
  };
  const ends = [player(friend, 'owl'), player(me, 'fox')];
  friend.send({ t: 'start' });
  await until('the first match', () => session.value);
  const first = session.value!;
  const stage = { update: () => ({ duration: 0, cues: [] }), setInteraction() {} };
  first.attach(stage);
  await until('the standings', () => first.view.value?.over, 20_000);
  expect(screen.value).toBe('game');
  await until('the room knows', () => me.room.value?.phase === 'finished');
  expect(session.value).toBe(first);

  me.send({ t: 'ready', ready: true });
  await until('ready again', () => friend.room.value!.seats[1]!.ready);
  for (const end of ends) end();
  friend.send({ t: 'start' });
  await until('another match', () => session.value !== first);
  session.value!.attach(stage);
  await until('its deal', () => session.value!.view.value);
  expect(session.value!.view.value!.over).toBe(false);
  expect(session.value!.view.value!.hand.length).toBeGreaterThan(0);
  friend.close();
}, 30_000);
