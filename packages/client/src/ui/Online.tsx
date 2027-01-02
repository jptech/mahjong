/**
 * Play with friends. At a table this is the table itself (table/Friends.tsx). Until then it is a
 * panel on the title screen that gets you to one: host, join, or pair two devices by hand.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { t } from '../i18n/index.ts';
import type { OnlineClient } from '../net/online.ts';
import { go, online, screen, session, settingsOpen } from '../state/app.ts';
import { settings } from '../state/settings.ts';
import { aim, hosted, joiningEndsTable, joinTable, pendingTable, stopLooking, trouble, usedInvitation } from '../state/tables.ts';
import { Confirm } from './Confirm.tsx';
import { Icon } from './icons.tsx';
import { Connecting, HostPanel, JoinPanel, NameGate, typed } from './Join.tsx';
import { Pairing } from './Pairing.tsx';
import { Sheet } from './Sheet.tsx';
import { Friends } from './table/Friends.tsx';
import { Title } from './Title.tsx';

/** An invitation made by hand (net/pairing.ts) that this page was opened with. */
export const pendingInvite = signal('');

/** Leaving ends a table that runs in this page, so that is asked first. */
export function LeaveTable({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return <Confirm title={t('End the table?')} text={t('This page runs the table. If you leave, it closes for everyone and its code stops working.')} yes={t('End the table')} no={t('Stay')} onYes={onYes} onNo={onNo} />;
}
/** Whether others would lose their table, or the link they have been sent. */
export const leavingEndsIt = (c: OnlineClient): boolean => c.link.kind === 'table' && c.room.value !== null;

/** Get up from the table, and from the match played at it. */
export function leaveFriends(): void {
  const s = session.value, c = online.value;
  // leave the room first, so the lobby does not route us straight back to this table
  c?.leaveRoom();
  if (s?.transport.kind === 'online') {
    s.close();
    session.value = null;
  }
  // a server has to hear of it, perhaps when the connection is back
  if (c?.hosted) stopLooking();
  go('title');
}

export function Online() {
  const [named, setNamed] = useState(!!settings.value.name);
  const [asked, setAsked] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const c = named && online.value?.state.value !== 'closed' ? online.value : null;
  const room = c?.room.value ?? null;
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
    aim.value = 'join';
    joinTable(invite);
  }, [named, pendingTable.value, host]);
  const cancelPairing = () => {
    if (pendingInvite.value) usedInvitation();
    pendingInvite.value = '';
    setAsked(false);
  };
  const leave = () => {
    setLeaving(false);
    // with an invitation to another table, that is where we go instead
    if (pendingTable.value || pendingInvite.value) return void c?.leaveRoom();
    leaveFriends();
  };
  const stay = () => {
    setLeaving(false);
    if (!pendingTable.value && !pendingInvite.value) return;
    pendingTable.value = pendingInvite.value = '';
    usedInvitation();
  };
  const view = !named ? 'name' : room ? 'room' : pairing ? 'pair' : c?.hosted ? 'way' : aim.value;
  const back = () => {
    if (view === 'pair') return cancelPairing();
    if (room && c) return leavingEndsIt(c) ? setLeaving(true) : leave();
    if (pendingInvite.value || pendingTable.value) usedInvitation();
    pendingInvite.value = pendingTable.value = '';
    stopLooking();
    go('title');
  };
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
      else if (view === 'room' && room?.phase === 'playing' && session.value) go('game');
      else back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const toast = c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null;
  const sure = leaving ? <LeaveTable onYes={leave} onNo={stay} /> : null;
  if (c && room && view === 'room') {
    return <>
      <Friends c={c} room={room} pair={() => setAsked(true)} leave={back} />
      {asked && host ? <Sheet title={t('Pair devices')} kind="wide" onClose={cancelPairing}><Pairing host={host} code={room.code} invite="" done={cancelPairing} /></Sheet> : null}
      {c.state.value === 'reconnecting' ? <div class="banner plaque" role="status">{t('Reconnecting…')}</div> : null}
      {toast}{sure}
    </>;
  }
  const invited = !!pendingTable.value || !!pendingInvite.value;
  const hosting = aim.value === 'host' && !invited;
  return (
    <>
      <Title aim={view === 'pair' ? null : hosting ? 'host' : 'join'} panel={(
        <section class="title-panel" aria-labelledby="online-title">
          <header>
            <h2 id="online-title" ref={title} tabIndex={-1}>{view === 'pair' ? t('Pair devices') : hosting ? t('Host a table') : t('Join a table')}</h2>
            <button class="btn bare icon-only" aria-label={t('Back')} onClick={view === 'way' ? () => c?.close() : back}><Icon name="close" /></button>
          </header>
          {view === 'name' ? (
            <div class="panel-part">
              <NameGate
                lede={invited ? t('You are invited to a game of mahjong. This is how the others will see you.') : t('This is how the others will see you.')}
                next={hosting ? t('Open the table') : invited ? t('Join the table') : t('Continue')}
                onDone={() => {
                  trouble.value = null;
                  setNamed(true);
                }}
              />
            </div>
          ) : view === 'pair' ? <Pairing key={pendingInvite.value} host={null} code={undefined} invite={pendingInvite.value} done={cancelPairing} />
            : view === 'way' && c ? <Connecting c={c} cancel={() => c.close()} />
            : view === 'host' ? <HostPanel />
            : <JoinPanel pair={() => setAsked(true)} />}
        </section>
      )} />
      {toast}{sure}
    </>
  );
}
