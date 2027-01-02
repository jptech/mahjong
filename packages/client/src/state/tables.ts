/**
 * Tables with friends, as the page sees them: open one, join one, come back to one. Connects the
 * lobby's client to the screens and to the game on the table. ui/Online.tsx draws all this.
 */
import { effect, signal } from '@preact/signals';
import { persona } from '@mahjong/ai';
import { VARIANT_LIST } from '@mahjong/engine';
import { DEFAULT_TIMING, UNTIMED, type RoomInfo, type SeatInfo } from '@mahjong/protocol';
import { CODE_LENGTH, isValidCode, normalizeCode } from '@mahjong/server/util';
import { t } from '../i18n/index.ts';
import type { PersistedRoom } from '@mahjong/server/persist';
import { claim, isClaimed } from '../net/awake.ts';
import type { Channel } from '../net/channel.ts';
import { serverEnabled } from '../net/config.ts';
import { forgetTable, savedTable, TableHost } from '../net/host.ts';
import { CodeLink, PairedLink, ServerLink, TableLink, type Link } from '../net/links.ts';
import { forgetRoom, OnlineClient, rememberedRoom } from '../net/online.ts';
import type { PairDetails } from '../net/pairing.ts';
import { go, online, screen, session } from './app.ts';
import { personaName } from './people.ts';
import { GameSession, type SeatDisplay } from './session.ts';
import { settings } from './settings.ts';
import { KEYS } from './storage.ts';

/** In the address of an invitation to a table in a browser. After a #, so no server ever sees it. */
export const TABLE_LINK = '#table=';

/** What the player came for: a table of their own, or somebody else's. */
export const aim = signal<'host' | 'join'>('join');
/** Why there is no table, when the last attempt to get to one failed. */
export const trouble = signal<string | null>(null);
/** An invitation this page was opened with (`readInvitation`). */
export const pendingTable = signal('');

/** Where others find this server, when this page knows it only as localhost. */
const origin = signal(typeof location === 'undefined' ? '' : location.origin);

/** Ask the server for its address on the local network: a link to localhost would be of no use to a friend. */
async function findOrigin(): Promise<void> {
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  try {
    const { address } = (await (await fetch('/lan')).json()) as { address?: unknown };
    if (typeof address === 'string') origin.value = `${location.protocol}//${address}${location.port ? `:${location.port}` : ''}`;
  } catch {
    /* only this computer, then */
  }
}

/** The address of this page without what it was opened with: links for guests start with it. */
export const pageAddress = (): string => `${location.origin}${location.pathname}${new URLSearchParams(location.search).has('p2p') ? '?p2p' : ''}`;

export function inviteLink(code: string): string {
  if (serverEnabled) return `${origin.value}/?room=${code}`;
  const link = online.value?.link;
  const table = link instanceof TableLink ? link.host.fingerprint.value : link instanceof CodeLink ? link.table : undefined;
  return `${pageAddress()}${TABLE_LINK}${code}${table ? `.${table}` : ''}`;
}

/** What people type or paste to join: a code, or a whole link, which may name the table's key as well. */
export function readInvitation(text: string): { code: string; table?: string } {
  const [code = '', table = ''] = (text.trim().split(/[=#]/).at(-1) ?? '').split('.');
  return { code: normalizeCode(code), ...(/^[0-9a-f]{16}$/.test(table) ? { table } : {}) };
}

/** The invitation in the address this page was opened with, or an empty string. */
export function invitation(): string {
  return location.hash.startsWith(TABLE_LINK) ? location.hash.slice(TABLE_LINK.length) : (new URLSearchParams(location.search).get('room') ?? '');
}
/** Take the invitation out of the address once it is used: a reload should return to the seat, not join again. */
export function usedInvitation(): void {
  const params = new URLSearchParams(location.search);
  params.delete('room');
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
}

// ───────────────────────────── connecting ─────────────────────────────

const profile = () => ({ name: settings.value.name || 'Player', avatar: settings.value.avatar });

function use(link: Link): OnlineClient {
  online.value?.close();
  if (link.kind !== 'table') disownTable();
  trouble.value = null;
  const c = new OnlineClient(profile(), link);
  online.value = c;
  wire(c);
  return c;
}

/** The connection to the server this page came from, which hosts every room there. */
export function server(): OnlineClient {
  const c = online.value;
  if (c && c.link.kind === 'server' && c.state.value !== 'closed') return c;
  void findOrigin();
  return use(new ServerLink());
}

/** The table in this browser, if it hosts one. */
export function hosted(): TableHost | null {
  const c = online.value;
  return c?.link instanceof TableLink && c.state.value !== 'closed' ? c.link.host : null;
}

let letGo: (() => void) | null = null;
let claiming: Promise<(() => void) | null> | null = null;

/** Only one tab of a browser can host: they share the place where the table is kept. */
async function ownTable(tries?: number): Promise<boolean> {
  if (letGo) return true;
  letGo = await (claiming ??= claim('table', tries).finally(() => (claiming = null)));
  return letGo !== null;
}
function disownTable(): void {
  letGo?.();
  letGo = null;
}
const elsewhere = () => t('You are already hosting a table in another tab.');

/** The table this browser was hosting and could open again, unless it is open now in some tab. */
export async function keptTable(): Promise<PersistedRoom | null> {
  if (serverEnabled || (await isClaimed('table'))) return null;
  // no longer true
  if (trouble.value === elsewhere()) trouble.value = null;
  return savedTable();
}

/** Open a table, in place of one that was kept. */
export async function createTable(): Promise<void> {
  trouble.value = null;
  const last = settings.value;
  const variant = VARIANT_LIST.find((v) => v.id === last.lastVariant)?.id ?? 'riichi';
  const config = { variant, opts: last.lastOpts?.[variant] ?? {} };
  if (serverEnabled) return server().createRoom(config, last.level, last.listed, DEFAULT_TIMING);
  if (!(await ownTable(1))) {
    trouble.value = elsewhere();
    return;
  }
  forgetTable();
  // friends at a table of their own are in no hurry
  use(new TableLink(new TableHost())).createRoom(config, last.level, last.listed, UNTIMED);
}

/** Open the table this browser was hosting, with everyone's seats and the game as it was. */
export async function reopenTable(tries?: number): Promise<boolean> {
  if (hosted()) return true;
  if (!savedTable()) return false;
  if (!(await ownTable(tries))) {
    trouble.value = elsewhere();
    return false;
  }
  const host = new TableHost({}, true);
  if (!host.code.value) {
    host.close();
    disownTable();
    return false;
  }
  use(new TableLink(host));
  return true;
}

/** Whether this page is at that table, or on its way there. */
function isHere(code: string): boolean {
  const c = online.value;
  return !!c && c.state.value !== 'closed' && (c.room.value?.code ?? c.link.code) === code;
}

/** Whether joining would close a table that runs in this page. */
export const joiningEndsTable = (input: string): boolean => hosted() !== null && !isHere(readInvitation(input).code);

export function joinTable(input: string): void {
  trouble.value = null;
  const { code, table } = readInvitation(input);
  // the host may open the link to see whether it works
  if (isHere(code)) return;
  if (!isValidCode(code) || (!serverEnabled && code.length !== CODE_LENGTH)) {
    trouble.value = t('A table’s code has six letters and digits.');
    return;
  }
  if (serverEnabled) return server().joinRoom(code);
  use(new CodeLink(code, table));
}

/** Give up on tables, and on the way to one. */
export function stopLooking(): void {
  trouble.value = null;
  online.value?.close();
  online.value = null;
  disownTable();
  rememberTab(null);
}

/** A guest's side of a connection made by hand. */
export function joinPaired(channel: Channel, details: PairDetails): void {
  use(new PairedLink(channel, details));
}

// ───────────────────────────── coming back after a reload ─────────────────────────────

type Tab = { as: 'host' | 'guest'; code: string };

function rememberTab(tab: Tab | null): void {
  try {
    if (tab) sessionStorage.setItem(KEYS.tab, JSON.stringify(tab));
    else sessionStorage.removeItem(KEYS.tab);
  } catch {
    /* a reload will lose the table */
  }
}
function savedTab(): Tab | null {
  try {
    const tab = JSON.parse(sessionStorage.getItem(KEYS.tab) ?? 'null') as Partial<Tab> | null;
    return tab && (tab.as === 'host' || tab.as === 'guest') && typeof tab.code === 'string' ? (tab as Tab) : null;
  } catch {
    return null;
  }
}

/** Whether an invitation is to the table this tab was at before it was loaded again. */
export const invitedBack = (input: string): boolean => !serverEnabled && savedTab()?.code === readInvitation(input).code;

/** If this tab is at a table, or was before it was loaded again, go back to it. */
export function resumeTable(): void {
  if (serverEnabled) return resumeRoom();
  const tab = savedTab();
  if (!tab) return;
  if (isHere(tab.code)) return go('online');
  if (tab.as === 'guest') {
    go('online');
    joinTable(tab.code);
  } else if (savedTable()?.code === tab.code) {
    go('online');
    void reopenTable().then((ok) => !ok && rememberTab(null));
  } else rememberTab(null);
}

/** If this browser was in a room on the server, reconnect. The server puts us back in our seat. */
function resumeRoom(): void {
  if (!rememberedRoom()) return;
  const c = server();
  // nothing came back (the seat expired or the room closed): forget it quietly
  setTimeout(() => {
    if (online.value === c && !c.room.value) forgetRoom();
  }, 8000);
  const stop = effect(() => {
    const room = c.room.value;
    if (!room || online.value !== c) return;
    if (room.phase !== 'playing' && screen.value === 'title') go('online');
    queueMicrotask(() => stop());
  });
}

// ───────────────────────────── the room on screen ─────────────────────────────

export function seatsOf(room: RoomInfo): SeatDisplay[] {
  return room.seats.map((s) => ({
    name: s.you ? 'You' : s.kind === 'bot' ? persona(s.persona ?? 'owl').name : s.name,
    avatar: s.kind === 'bot' ? (s.persona ?? 'owl') : s.avatar,
    kind: s.kind,
    ...(s.persona ? { persona: s.persona } : {}),
    ...(s.level ? { level: s.level } : {}),
    connected: s.connected,
    ...(s.rtt !== undefined ? { rtt: s.rtt } : {}),
    ...(s.you ? { you: true } : {}),
  }));
}

/** What changed at the other seats since the last look, in words. */
export function seatNews(before: SeatInfo[], after: SeatInfo[]): string[] {
  return after.flatMap((now, i) => {
    const was = before[i];
    if (!was || now.you || was.you) return [];
    if (was.kind === 'bot' && now.kind === 'human') return [t('{name} takes over from {house}.', { name: now.name, house: personaName(was.persona ?? 'owl') })];
    if (was.kind === 'human' && now.kind === 'bot') return [t('{name} has left. {house} plays on for them.', { name: was.name, house: personaName(now.persona ?? 'owl') })];
    if (was.kind !== 'human' || now.kind !== 'human' || was.member !== now.member) return [];
    if (was.connected && !now.connected) return [t('{name} lost the connection. The house plays for them until they return.', { name: now.name })];
    if (!was.connected && now.connected) return [t('{name} is back.', { name: now.name })];
    return [];
  });
}

let unwire: (() => void) | undefined;
function wire(client: OnlineClient): void {
  unwire?.();
  let last: RoomInfo | null = null;
  // enter the table when a match starts, and keep the seats fresh
  unwire = effect(() => {
    if (online.value !== client) return;
    const room = client.room.value;
    const state = client.state.value;
    const s = session.value;
    const playing = s?.transport.kind === 'online' ? s : null;
    if (state === 'closed' || state === 'replaced' || state === 'outdated') {
      // the effect must not follow what it changes
      queueMicrotask(() => {
        if (online.value !== client) return;
        trouble.value = client.error.value;
        rememberTab(null);
        if (client.link.kind === 'table') disownTable();
        else aim.value = 'join';
        online.value = null;
        if (!playing) return;
        playing.close();
        session.value = null;
        go('online');
      });
      return;
    }
    if (room && client.hosted) rememberTab({ as: client.link.kind === 'table' ? 'host' : 'guest', code: room.code });
    // a match, or another one while someone still looks at the standings of the last
    if (room?.phase === 'playing' && (!s || (playing && last && last.phase !== 'playing'))) {
      playing?.close();
      session.value = new GameSession(client.match(), seatsOf(room));
      go('game');
    } else if (room && playing) {
      // once it is over, the standings keep those who played it, whoever leaves or takes their seat
      if (room.phase === 'playing') playing.seats.value = seatsOf(room);
      if (last?.phase === 'playing') for (const line of seatNews(last.seats, room.seats)) playing.news(line);
    }
    if (room) last = room;
    if (playing) playing.connection.value = state === 'open' ? 'ok' : 'reconnecting';
  });
}
