/** Play with friends: open a table, find one, and the room around it (Room.tsx). */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { getVariant } from '@mahjong/engine';
import type { RoomInfo, TableInfo } from '@mahjong/protocol';
import { t, tr } from '../i18n/index.ts';
import { useBus } from '../net/bus.ts';
import { netConfig, serverEnabled } from '../net/config.ts';
import { forgetTable, savedTable } from '../net/host.ts';
import { lookAround } from '../net/neighbours.ts';
import type { OnlineClient } from '../net/online.ts';
import { go, online, session } from '../state/app.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { createTable, hosted, joinTable, pendingTable, reopenTable, server, trouble, usedInvitation } from '../state/tables.ts';
import { BACKDROP, portrait } from './art.ts';
import { Confirm } from './Confirm.tsx';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { Pairing } from './Pairing.tsx';
import { Room, spaced } from './Room.tsx';

/** An invitation made by hand (net/pairing.ts) that this page was opened with. */
export const pendingInvite = signal('');

function NameGate({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState(settings.value.name);
  const invited = !!pendingTable.value || !!pendingInvite.value;
  return (
    <form
      class="lobby"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        updateSettings({ name: name.trim() });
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

/** Tables on this network, while the screen is open. Null until there has been time for an answer. */
function useNeighbours(): TableInfo[] | null {
  const [found, setFound] = useState<TableInfo[] | null>(null);
  useEffect(() => {
    if (serverEnabled) {
      const ask = () => server().send({ t: 'browse' });
      ask();
      const timer = setInterval(ask, 4000);
      return () => clearInterval(timer);
    }
    const quiet = setTimeout(() => setFound((f) => f ?? []), 7000);
    const { bus, release } = useBus();
    const stop = lookAround(bus, netConfig().ice, setFound);
    return () => {
      clearTimeout(quiet);
      stop();
      release();
    };
  }, []);
  return serverEnabled ? (online.value?.tables.value ?? null) : found;
}

function tableNote(x: TableInfo): string {
  const style = tr(getVariant(x.variant).name);
  if (x.phase === 'playing') return t('{ruleset}, match under way', { ruleset: style });
  return x.open ? t('{ruleset}, {n} open seat|{ruleset}, {n} open seats', { ruleset: style, n: x.open }) : t('{ruleset}, no open seat', { ruleset: style });
}

function Home({ pair }: { pair: () => void }) {
  const [code, setCode] = useState('');
  const [kept, setKept] = useState(() => (serverEnabled ? null : savedTable()));
  const tables = useNeighbours();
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
              <button class="btn small" onClick={() => void reopenTable()}>{t('Open it again')}</button>
              <button class="btn small quiet" onClick={() => {
                forgetTable();
                setKept(null);
              }}>{t('Forget it')}</button>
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
                onInput={(e) => setCode(e.currentTarget.value)}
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
                  <button class="btn small primary" aria-label={t('Join {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{x.phase === 'playing' || !x.open ? t('Watch') : t('Join')}</button>
                </li>
              ))}
            </ul>
          ) : (
            <p class="faint" role="status">{tables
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
  return <Confirm title={t('End the table?')} text={t('This page runs the table. If you leave, the game ends for everyone.')} yes={t('End the table')} no={t('Stay')} onYes={onYes} onNo={onNo} />;
}
/** Whether others would lose a game or a place at the table. */
export const leavingEndsIt = (c: OnlineClient): boolean =>
  c.link.kind === 'table' && (c.room.value?.phase === 'playing' || !!c.room.value?.seats.some((s) => s.kind === 'human' && !s.you) || !!c.room.value?.spectators.some((s) => !s.you));

export function Online() {
  const [named, setNamed] = useState(!!settings.value.name);
  const [pairing, setPairing] = useState(!!pendingInvite.value);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const code = pendingTable.value;
    if (!named || !code) return;
    pendingTable.value = '';
    usedInvitation();
    joinTable(code);
  }, [named, pendingTable.value]);
  const c = named && online.value?.state.value !== 'closed' ? online.value : null;
  const room = c?.room.value ?? null;
  const state = c?.state.value;
  const host = useMemo(hosted, [c]);
  const cancelPairing = () => {
    if (pendingInvite.value) usedInvitation();
    pendingInvite.value = '';
    setPairing(false);
  };
  const leave = () => {
    setLeaving(false);
    c?.leaveRoom();
  };
  const back = () => {
    if (pairing && named) return cancelPairing();
    if (session.value) return go('game');
    if (room && c) return leavingEndsIt(c) ? setLeaving(true) : leave();
    if (pendingInvite.value || pendingTable.value) usedInvitation();
    pendingInvite.value = pendingTable.value = '';
    trouble.value = null;
    c?.close();
    online.value = null;
    go('title');
  };
  const status = state === 'open' && c?.link.kind === 'server' ? t('Connected as {name}', { name: c.name.value })
    : state === 'reconnecting' ? t('Reconnecting…')
    : state === 'connecting' && c?.link.kind === 'server' ? t('Connecting…')
    : '';
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque online" role="dialog" aria-labelledby="online-title">
        <div class="sheet-head">
          <h2 id="online-title">{pairing ? t('Pair devices') : room ? (room.youAreHost ? t('Your table') : hostName(room) ? t('{name}’s table', { name: hostName(room) }) : t('Table {code}', { code: spaced(room.code) })) : t('Play with friends')}</h2>
          <span class="spacer" />
          <span class="faint">{status}</span>
          <button class="btn quiet small" onClick={back}>{t('Back')}</button>
        </div>
        <div class="sheet-body">
          {!named ? <NameGate onDone={() => setNamed(true)} />
            : pairing ? <Pairing host={host} code={room?.code} invite={pendingInvite.value} done={cancelPairing} />
            : c && room ? <Room c={c} room={room} pair={() => setPairing(true)} leave={() => (leavingEndsIt(c) ? setLeaving(true) : leave())} />
            : c?.hosted ? <Connecting c={c} cancel={() => c.close()} />
            : <Home pair={() => setPairing(true)} />}
        </div>
        {c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null}
      </div>
      {leaving ? <LeaveTable onYes={leave} onNo={() => setLeaving(false)} /> : null}
    </div>
  );
}

/** Empty when the host only watches. */
const hostName = (room: RoomInfo): string => room.seats[room.hostSeat]?.name ?? '';
