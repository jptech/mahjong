/** Play with friends: open a table, find one, and the room around it (Room.tsx). */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { getVariant } from '@mahjong/engine';
import type { RoomInfo, TableInfo } from '@mahjong/protocol';
import type { PersistedRoom } from '@mahjong/server/persist';
import { t, tr } from '../i18n/index.ts';
import { useBus } from '../net/bus.ts';
import { netConfig, serverEnabled } from '../net/config.ts';
import { savedSeat } from '../net/links.ts';
import { lookAround } from '../net/neighbours.ts';
import type { OnlineClient } from '../net/online.ts';
import { go, online, screen, session, settingsOpen } from '../state/app.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { createTable, dropTable, hosted, joiningEndsTable, joinTable, keptTable, pendingTable, reopenTable, server, stopLooking, trouble, usedInvitation } from '../state/tables.ts';
import { AVATAR_IDS, BACKDROP, portrait } from './art.ts';
import { Confirm } from './Confirm.tsx';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { Pairing } from './Pairing.tsx';
import { Room, spaced } from './Room.tsx';

/** An invitation made by hand (net/pairing.ts) that this page was opened with. */
export const pendingInvite = signal('');
/** What is in the code field. It stays there when a table was not found: one letter may be wrong. */
const typed = signal('');

function NameGate({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState(settings.value.name);
  const invited = !!pendingTable.value || !!pendingInvite.value;
  return (
    <form
      class="lobby"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        // friends who have just arrived should not all look alike
        const avatar = settings.value.name ? settings.value.avatar : AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]!;
        updateSettings({ name: name.trim(), avatar });
        onDone();
      }}
    >
      {/* an invite link opens here, past the title screen and its switch */}
      <LanguageSwitch />
      <p class="lede">
        {invited
          ? t('You are invited to a game of mahjong. Choose the name the others will see.')
          : t('Invite up to three friends, or two for a three-player style. Empty seats are filled by the house. Choose the name the others will see.')}
      </p>
      <label class="field name">
        <span>{t('Your name')}</span>
        <input class="input" autoFocus maxLength={20} value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <div>
        <button class="btn primary" type="submit" disabled={!name.trim()}>{invited ? t('Join the table') : t('Continue')}</button>
      </div>
    </form>
  );
}

/** Tables on this network, while the screen is open. Null until there has been time for an answer. `cut`: nobody can be asked. */
function useNeighbours(): { tables: TableInfo[] | null; cut: boolean } {
  const [found, setFound] = useState<TableInfo[] | null>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    if (serverEnabled) {
      const ask = () => server().send({ t: 'browse' });
      server();
      // nothing can be asked before the server has answered
      const stop = effect(() => void (online.value?.state.value === 'open' && ask()));
      const timer = setInterval(ask, 4000);
      return () => {
        stop();
        clearInterval(timer);
      };
    }
    const quiet = setTimeout(() => setFound((f) => f ?? []), 7000);
    const { bus, release } = useBus();
    const stop = lookAround(bus, netConfig().ice, setFound);
    const watch = bus.reach.subscribe((r) => setCut(r === 'offline'));
    return () => {
      clearTimeout(quiet);
      stop();
      watch();
      release();
    };
  }, []);
  return { tables: serverEnabled ? (online.value?.tables.value ?? null) : found, cut };
}

function tableNote(x: TableInfo): string {
  const style = tr(getVariant(x.variant).name);
  if (x.phase === 'playing') return t('{ruleset}, match under way', { ruleset: style });
  return x.open ? t('{ruleset}, {n} open seat|{ruleset}, {n} open seats', { ruleset: style, n: x.open }) : t('{ruleset}, no open seat', { ruleset: style });
}

/** The table this browser was hosting, if it is closed and can be opened again. */
function useKept(): { kept: PersistedRoom | null; look: () => void } {
  const [kept, setKept] = useState<PersistedRoom | null>(null);
  const look = () => void keptTable().then(setKept);
  useEffect(() => {
    look();
    // it may have been opened or closed in another tab meanwhile
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return { kept, look };
}

function Home({ pair }: { pair: () => void }) {
  const code = typed.value;
  const { kept, look } = useKept();
  const { tables, cut } = useNeighbours();
  const mine = serverEnabled ? undefined : savedSeat()?.code;
  return (
    <div class="lobby friends">
      {trouble.value ? <p class="seat-help" role="alert">{trouble.value}</p> : null}
      <div class="lobby-cols">
        <section class="friends-card">
          <h3>{t('Host a table')}</h3>
          <p>{t('You get a code and a link to share. Friends can join from the same room or from across the world, and the house fills empty seats.')}</p>
          <button class="btn primary" onClick={() => void createTable()}>{t('Open a table')}</button>
          {kept ? (
            <div class="kept">
              <p>{kept.match
                ? t('Your table {code} closed in the middle of a game. Open it again and the others can return to their seats.', { code: spaced(kept.code) })
                : t('Your table {code} is still set up as you left it.', { code: spaced(kept.code) })}</p>
              <button class="btn small" onClick={() => void reopenTable().then((ok) => ok || look())}>{t('Open it again')}</button>
              <button class="btn small quiet" onClick={() => void dropTable().then(look)}>{t('Forget it')}</button>
            </div>
          ) : null}
        </section>
        <section class="friends-card">
          <h3>{t('Join a table')}</h3>
          <form class="join" onSubmit={(e) => {
            e.preventDefault();
            joinTable(code);
          }}>
            <label class="field">
              <span>{t('Table code')}</span>
              <input
                class="input code"
                maxLength={200}
                value={code}
                placeholder="ABC 234"
                autoComplete="off"
                autoCapitalize="characters"
                spellcheck={false}
                enterkeyhint="go"
                onInput={(e) => (typed.value = e.currentTarget.value)}
              />
            </label>
            <button class="btn" type="submit" disabled={!code.trim()}>{t('Join')}</button>
          </form>
          <h4>{t('On your network')}</h4>
          {tables?.length ? (
            <ul class="tables">
              {tables.map((x) => (
                <li key={x.code}>
                  <img src={portrait(x.avatar)} alt="" />
                  <span><b>{t('{name}’s table', { name: x.host })}</b><small>{tableNote(x)}</small></span>
                  {x.code === mine ? <button class="btn small primary" aria-label={t('Return to {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Return##table')}</button>
                    : x.phase === 'playing' || !x.open ? <button class="btn small" aria-label={t('Watch {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Watch')}</button>
                    : <button class="btn small primary" aria-label={t('Join {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Join')}</button>}
                </li>
              ))}
            </ul>
          ) : (
            <p class="faint" role="status">{cut ? t('The services that connect players cannot be reached. Check your internet connection.')
              : tables
              ? t('No table yet. One opened on this Wi-Fi shows up here by itself.')
              : t('Looking for tables on this network…')}</p>
          )}
        </section>
      </div>
      {serverEnabled ? null : <p class="faint">{t('No internet, only Wi-Fi?')} <button class="link" onClick={pair}>{t('Pair two devices by hand')}</button></p>}
    </div>
  );
}

/** On the way to a table in someone's browser. */
function Connecting({ c, cancel }: { c: OnlineClient; cancel: () => void }) {
  const code = spaced(c.link.code ?? '');
  const step = c.step.value;
  const back = c.state.value === 'reconnecting';
  const words = c.link.kind !== 'code' ? t('Connecting to the table…')
    : back ? t('Waiting for table {code} to come back…', { code })
    : step === 'looking' ? t('Looking for table {code}…', { code })
    : step === 'connecting' ? t('Found table {code}. Connecting…', { code })
    : t('There is no direct way between your networks. Going through a relay…');
  return (
    <div class="lobby connecting" role="status">
      <span class="thinking" aria-hidden="true"><i /><i /><i /></span>
      <p>{words}</p>
      <button class="btn" onClick={cancel}>{t('Cancel')}</button>
    </div>
  );
}

/** Leaving ends a table that runs in this page, so that is asked first. */
export function LeaveTable({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return <Confirm title={t('End the table?')} text={t('This page runs the table. If you leave, it closes for everyone and its code stops working.')} yes={t('End the table')} no={t('Stay')} onYes={onYes} onNo={onNo} />;
}
/** Whether others would lose their table, or the link they have been sent. */
export const leavingEndsIt = (c: OnlineClient): boolean => c.link.kind === 'table' && c.room.value !== null;

export function Online() {
  const [named, setNamed] = useState(!!settings.value.name);
  const [asked, setAsked] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const c = named && online.value?.state.value !== 'closed' ? online.value : null;
  const room = c?.room.value ?? null;
  const state = c?.state.value;
  const host = useMemo(hosted, [c]);
  // a host who opens an invitation to another table gives up their own first
  const pairing = asked || (!!pendingInvite.value && !host);
  useEffect(() => {
    if (named && host && pendingInvite.value) setLeaving(true);
  }, [named, pendingInvite.value, host]);
  useEffect(() => {
    const invite = pendingTable.value;
    if (!named || !invite) return;
    // opened in the tab of a host: their own table comes first
    if (joiningEndsTable(invite)) return setLeaving(true);
    pendingTable.value = '';
    usedInvitation();
    joinTable(invite);
  }, [named, pendingTable.value, host]);
  const cancelPairing = () => {
    if (pendingInvite.value) usedInvitation();
    pendingInvite.value = '';
    setAsked(false);
  };
  const leave = () => {
    setLeaving(false);
    c?.leaveRoom();
  };
  const stay = () => {
    setLeaving(false);
    if (!pendingTable.value && !pendingInvite.value) return;
    pendingTable.value = pendingInvite.value = '';
    usedInvitation();
  };
  const back = () => {
    if (pairing && named) return cancelPairing();
    if (session.value) return go('game');
    if (room && c) return leavingEndsIt(c) ? setLeaving(true) : leave();
    if (pendingInvite.value || pendingTable.value) usedInvitation();
    pendingInvite.value = pendingTable.value = '';
    stopLooking();
    go('title');
  };
  const view = !named ? 'name' : pairing ? 'pair' : room ? 'room' : c?.hosted ? 'way' : 'home';
  useEffect(() => {
    if (view === 'room') typed.value = '';
    // what had the focus went with the last view
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [view]);
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || settingsOpen.value || screen.value !== 'online') return;
      e.preventDefault();
      if (view === 'way') c?.close();
      else back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const status = state === 'open' && c?.link.kind === 'server' ? t('Connected as {name}', { name: c.name.value })
    : state === 'reconnecting' ? t('Reconnecting…')
    : state === 'connecting' && c?.link.kind === 'server' ? t('Connecting…')
    : '';
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque online" role="dialog" aria-labelledby="online-title">
        <div class="sheet-head">
          <h2 id="online-title" ref={title} tabIndex={-1}>{pairing ? t('Pair devices') : room ? (room.youAreHost ? t('Your table') : hostName(room) ? t('{name}’s table', { name: hostName(room) }) : t('Table {code}', { code: spaced(room.code) })) : t('Play with friends')}</h2>
          <span class="spacer" />
          <span class="faint status">{status}</span>
          <button class="btn quiet small" onClick={back}>{t('Back')}</button>
        </div>
        <div class="sheet-body">
          {view === 'name' ? <NameGate onDone={() => setNamed(true)} />
            : view === 'pair' ? <Pairing key={pendingInvite.value} host={host} code={room?.code} invite={pendingInvite.value} done={cancelPairing} />
            : c && room ? <Room c={c} room={room} pair={() => setAsked(true)} leave={() => (leavingEndsIt(c) ? setLeaving(true) : leave())} />
            : c?.hosted ? <Connecting c={c} cancel={() => c.close()} />
            : <Home pair={() => setAsked(true)} />}
        </div>
        {c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null}
      </div>
      {leaving ? <LeaveTable onYes={leave} onNo={stay} /> : null}
    </div>
  );
}

/** Empty when the host only watches. */
const hostName = (room: RoomInfo): string => room.seats[room.hostSeat]?.name ?? '';
