/** The table with friends: how to get here, who sits where, what is played, and talk. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LEVELS } from '@mahjong/ai';
import type { RoomInfo, SeatInfo } from '@mahjong/protocol';
import { gap, listed, t, tr } from '../../i18n/index.ts';
import type { OnlineClient } from '../../net/online.ts';
import { bareTable } from '../../scene/bare.ts';
import { go, session } from '../../state/app.ts';
import { changesSince, sameGame, tableFacts, type Opts } from '../../state/match.ts';
import { personaKind, personaName } from '../../state/people.ts';
import { settings, updateSettings } from '../../state/settings.ts';
import { setGame } from '../../state/solo.ts';
import { linkWords } from '../../state/talk.ts';
import { portrait } from '../art.ts';
import { Chat, Signal, useSpeech, useUnread } from '../Chat.tsx';
import { Confirm } from '../Confirm.tsx';
import { Icon } from '../icons.tsx';
import { ROOMY, TALL, useMedia } from '../media.ts';
import { Sheet } from '../Sheet.tsx';
import { ChooseGame } from './ChooseGame.tsx';
import { Facts } from './Facts.tsx';
import { Invite, spaced } from './Invite.tsx';
import { HouseSheet, YourSheet } from './SeatSheet.tsx';
import { finished, Standings } from './Standings.tsx';
import { Section, TableScreen, type Place } from './TableScreen.tsx';

/** Empty when the host only watches. */
const hostName = (room: RoomInfo): string => room.seats[room.hostSeat]?.name ?? '';

/** Somebody the host may want gone. */
interface Member { member: number; name: string; avatar: string; rtt?: number }

const Ready = ({ yes }: { yes: boolean }) => (yes ? <span class="yes"><Icon name="check" size={16} />{t('Ready##seat')}</span> : <span class="not-yet">{t('Not ready##seat')}</span>);

/** How this page is connected, for those who wonder why it is slow. */
function Path({ c }: { c: OnlineClient }) {
  const rtt = c.latency.value, path = c.path.value;
  if (rtt === null || path === null || path === 'local') return null;
  const how = { server: t('To the server'), direct: t('Direct to the host'), relay: t('Through a relay') }[path];
  return <div class="path"><dt>{t('Connection')}</dt><dd>{how} <Signal rtt={rtt} number /></dd></div>;
}

export function Friends({ c, room, pair, leave }: { c: OnlineClient; room: RoomInfo; pair: () => void; leave: () => void }) {
  const roomy = useMedia(ROOMY), tall = useMedia(TALL);
  const host = room.youAreHost, playing = room.phase === 'playing';
  const me = room.seats.find((s) => s.you);
  const last = playing ? null : finished(session.value, 'online');
  const [choosing, setChoosing] = useState(false);
  const [talking, setTalking] = useState(false);
  const [chosen, setChosen] = useState<{ seat: number; member: number | undefined } | null>(null);
  const [crowd, setCrowd] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const said = useSpeech(c);
  const unread = useUnread(c, tall || talking);

  const key = JSON.stringify(room.config);
  const bare = useMemo(() => bareTable(room.config, me?.seat ?? null), [key, me?.seat]);
  const running = playing && session.value?.transport.kind === 'online' ? session.value.view.value : null;
  const view = running ?? (last && sameGame(last.view.config, room.config) && last.view.seat === (me?.seat ?? null) ? last.view : bare);

  // what this guest said yes to, or found when they came
  const now = { id: room.config.variant, opts: room.config.opts as Opts, timing: room.timing };
  const agreed = useRef(now);
  if (me?.ready || playing || host) agreed.current = now;
  const changed = changesSince(agreed.current, now);

  useEffect(() => {
    // the browser asks before the page that runs the table closes on other people
    if (c.link.kind !== 'table' || !room.seats.some((s) => s.kind === 'human' && !s.you && s.connected)) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [c, room]);
  useLayoutEffect(() => {
    // it was the host's choice to make, before the match began
    if (!host || playing) setChoosing(false);
  }, [host, playing]);

  const others = room.seats.filter((s) => s.kind === 'human' && !s.you);
  const open = room.seats.filter((s) => s.kind === 'open');
  const waiting = others.filter((s) => !s.ready && s.seat !== room.hostSeat).map((s) => s.name);
  const watchers = room.spectators.filter((x) => !x.you);

  const place = (s: SeatInfo): Place => {
    const base = { seat: s.seat, wind: view.players[s.seat]?.wind ?? s.seat, dealer: view.dealer === s.seat };
    // your own is among the facts in the panel
    const line = s.connected && !s.you && typeof s.rtt === 'number' ? <Signal rtt={s.rtt} number /> : null;
    switch (s.kind) {
      case 'open': {
        const invite = me ? t('Move here') : t('Sit here');
        return {
          ...base, kind: 'open', name: t('Open seat'), brief: t('Open##seat'),
          note: playing ? '' : host ? t('The house fills it') : invite, briefNote: playing ? '' : host ? t('House fills it') : invite,
          ...(playing ? {} : host ? { pick: { label: t('Choose who plays here'), go: () => setChosen({ seat: s.seat, member: s.member }) } } : { pick: { label: invite, go: () => c.send({ t: 'takeSeat', seat: s.seat }) } }),
        };
      }
      case 'bot': {
        const level = LEVELS.find((l) => l.id === s.level), id = s.persona ?? 'owl';
        const over = playing && !me;
        return {
          ...base, kind: 'house', who: id, name: personaName(id), brief: personaKind(id),
          note: over ? t('Take over') : level ? t('House player · {level}', { level: tr(level.name) }) : t('House player'),
          briefNote: over ? t('Take over') : level ? t('House, {level}', { level: tr(level.name).toLowerCase() }) : t('House player'),
          ...(host && !playing ? { pick: { label: t('Choose who plays here'), go: () => setChosen({ seat: s.seat, member: s.member }) } } : over ? { pick: { label: t('Take over'), go: () => {
            c.send({ t: 'takeSeat', seat: s.seat });
            go('game');
          } } } : {}),
        };
      }
      default: {
        const hosts = s.seat === room.hostSeat;
        const where = hosts ? s.you ? t('You, host') : t('Host') : playing ? s.you ? t('You') : t('Playing') : <Ready yes={s.ready} />;
        return {
          ...base, kind: s.you ? 'you' : 'friend', who: s.avatar, away: !s.connected, name: s.name,
          note: s.connected ? <>{s.you && !hosts && !playing ? t('You') : null}{where}{line}</> : t('Reconnecting…'),
          briefNote: !s.connected ? t('Away') : s.you && !hosts && !s.ready ? t('You') : where,
          ...(s.you ? { pick: { label: t('Your seat'), go: () => setChosen({ seat: s.seat, member: s.member }) } } : host ? { pick: { label: t('More about {name}', { name: s.name }), go: () => setChosen({ seat: s.seat, member: s.member }) } } : {}),
        };
      }
    }
  };

  // not for long if somebody sits down where the house was, or leaves
  const there = chosen ? room.seats[chosen.seat] : undefined;
  const picked = there?.member === chosen?.member ? there : undefined;
  const faces = (but?: SeatInfo) => room.seats.filter((s) => s !== but && s.kind !== 'open').map((s) => (s.kind === 'bot' ? (s.persona ?? '') : s.avatar));
  const levels = new Set(room.seats.flatMap((s) => (s.kind === 'bot' ? [s.level] : s.kind === 'open' ? [room.level] : [])));
  const close = () => setChosen(null);

  const runs = c.link.kind === 'table' ? t('Keep this page open: it runs the table.') : '';
  const start = () => c.send({ t: 'start' });
  const again = room.phase === 'finished';
  const foot = (): preact.ComponentChildren => {
    if (playing) {
      return <>
        <button class="btn primary big" onClick={() => go('game')}>{t('Return to the game')}</button>
        {me ? null : <p>{room.seats.some((s) => s.kind === 'bot') ? t('You’re watching. Take over from a house player to join in.') : t('You’re watching this match.')}</p>}
      </>;
    }
    if (host) {
      const alone = !others.length;
      return <>
        <button class={`btn big${alone && !again ? '' : ' primary'}`} disabled={waiting.length > 0} onClick={start}>{again ? t('Play again') : alone ? t('Start with the house') : t('Start the game')}</button>
        <p role="status">
          {waiting.length ? <b>{t('Waiting for {names}', { names: listed(waiting) })}</b> : alone ? t('Friends can still sit down later.') : again ? <b>{t('Everyone wants another game.')}</b> : <b>{t('Everyone is ready.')}</b>}
          {open.length && !alone ? <>{gap()}{t('The house plays the open seat.|The house plays the {n} open seats.', { n: open.length })}</> : null}
          {runs ? <>{gap()}<span>{runs}</span></> : null}
        </p>
      </>;
    }
    if (!me) {
      const free = open[0];
      return <>
        {free ? <button class="btn primary big" onClick={() => c.send({ t: 'takeSeat', seat: free.seat })}>{t('Take a seat')}</button> : null}
        <p>{free ? t('You’re watching.') : t('You’re watching. The host can open a seat for you.')}</p>
      </>;
    }
    return <>
      <button class={`btn big${me.ready ? '' : ' primary'}`} onClick={() => c.send({ t: 'ready', ready: !me.ready })}>{me.ready ? t('I’m not ready') : again && !changed.length ? t('Play again') : t('I’m ready')}</button>
      <p role="status">
        {me.ready ? t('The host starts the game.') : changed.length ? <b class="news">{t('The host has changed the rules. Still good for you?')}</b> : again ? t('Your seat is kept.') : t('The game starts when everyone is ready.')}
      </p>
    </>;
  };

  return (
    <TableScreen
      title={host ? t('Your table') : hostName(room) ? t('{name}’s table', { name: hostName(room) }) : t('Table {code}', { code: spaced(room.code) })}
      onBack={() => (running ? go('game') : leave())}
      places={room.seats.map(place)}
      view={view}
      said={said}
      aside={<>
        {watchers.length ? (
          <button class="btn chip-btn" onClick={() => setCrowd(true)} aria-label={t('Watching: {names}', { names: listed(watchers.map((x) => x.name)) })}>
            <Icon name="eye" />{roomy ? watchers.length === 1 ? t('{name} is watching', { name: watchers[0]!.name }) : t('{n} are watching', { n: watchers.length }) : watchers.length}
          </button>
        ) : null}
        {tall ? null : (
          <button class="btn icon-only chat-btn" aria-label={unread ? t('Chat, {n} new message|Chat, {n} new messages', { n: unread }) : t('Chat')} onClick={() => setTalking(true)}>
            <Icon name="chat" />{unread ? <i class="count">{Math.min(unread, 99)}</i> : null}
          </button>
        )}
      </>}
      over={choosing ? (
        <ChooseGame
          config={room.config}
          onConfig={(variant, opts) => {
            setGame(variant, opts);
            c.send({ t: 'setConfig', config: { variant, opts: opts ?? settings.value.lastOpts[variant] ?? {} }, timing: room.timing });
          }}
          timing={room.timing}
          onTiming={(timing) => c.send({ t: 'setConfig', config: room.config, timing })}
          onDone={() => setChoosing(false)}
          {...(others.length ? { note: t('{names} will see what changed and say when they are ready.', { names: listed(others.map((s) => s.name)) }) } : {})}
        />
      ) : null}
      foot={foot()}
    >
      {last ? <Standings s={last.s} view={last.view} /> : null}
      <Invite c={c} room={room} full={!last && !playing && !others.length && host} pair={pair} />
      <Facts id={room.config.variant} facts={tableFacts(room.config.variant, room.config.opts, room.timing)} changed={changed} {...(host && !playing ? { change: () => setChoosing(true) } : {})}>
        <Path c={c} />
      </Facts>
      {tall ? <Section kind="chat" title={t('Chat')}><Chat c={c} /></Section> : null}
      {/* who is here, for those who cannot see the seats change */}
      <p class="sr-only" role="status">{t('At the table: {names}', { names: listed(room.seats.filter((s) => s.kind === 'human').map((s) => s.name)) })}</p>

      {talking && !tall ? <Sheet title={t('Chat')} kind="chat-sheet" onClose={() => setTalking(false)}><Chat c={c} focus errors /></Sheet> : null}
      {picked && (picked.kind === 'bot' || picked.kind === 'open') && host && !playing ? (
        <HouseSheet
          wind={picked.seat}
          who={picked.kind === 'bot' ? (picked.persona ?? 'owl') : null}
          level={LEVELS.find((l) => l.id === (picked.kind === 'bot' ? picked.level : room.level))?.id ?? 'normal'}
          taken={faces(picked)}
          opens
          alike={levels.size === 1}
          onWho={(id) => c.send(id ? { t: 'setSeat', seat: picked.seat, kind: 'bot', persona: id } : { t: 'setSeat', seat: picked.seat, kind: 'open' })}
          onLevel={(level, everyone) => {
            if (everyone) updateSettings({ level });
            c.send({ t: 'setLevel', level, ...(everyone ? {} : { seat: picked.seat }) });
          }}
          onClose={close}
        >
          <button class="btn" onClick={() => {
            if (picked.kind === 'bot') c.send({ t: 'setSeat', seat: picked.seat, kind: 'open' });
            c.send({ t: 'takeSeat', seat: picked.seat });
            close();
          }}>{t('Sit here myself')}</button>
        </HouseSheet>
      ) : null}
      {picked?.you ? (
        <YourSheet
          wind={picked.seat}
          avatar={picked.avatar}
          taken={faces(picked)}
          fixed={playing}
          onAvatar={(avatar) => {
            updateSettings({ avatar });
            c.send({ t: 'setAvatar', avatar });
          }}
          onClose={close}
        >
          <button class="btn" onClick={() => {
            c.send({ t: 'stand' });
            close();
          }}>{playing ? t('Hand your seat to the house and watch') : t('Stand up and watch')}</button>
          <button class="btn" onClick={() => {
            close();
            leave();
          }}>{host && c.hosted ? t('End the table') : t('Leave the table')}</button>
        </YourSheet>
      ) : null}
      {picked?.kind === 'human' && !picked.you && host ? (
        <Sheet title={picked.name} mark={<img class="sheet-portrait" src={portrait(picked.avatar)} alt="" />} onClose={close}>
          <p class="soft">{!picked.connected ? t('Reconnecting…') : typeof picked.rtt === 'number' ? linkWords(picked.rtt) : t('At the table')}</p>
          <div class="sheet-buttons">
            <button class="btn" onClick={() => {
              close();
              if (picked.member !== undefined) setRemoving({ member: picked.member, name: picked.name, avatar: picked.avatar });
            }}>{t('Remove from the table')}</button>
            <button class="btn primary" onClick={close}>{t('Done')}</button>
          </div>
        </Sheet>
      ) : null}
      {crowd && watchers.length ? (
        <Sheet title={t('Watching')} onClose={() => setCrowd(false)}>
          <ul class="crowd">
            {watchers.map((x) => (
              <li key={x.member}>
                <img src={portrait(x.avatar)} alt="" /><b>{x.name}</b>
                {host ? <button class="btn small" aria-label={t('Remove {name}', { name: x.name })} onClick={() => {
                  setCrowd(false);
                  setRemoving(x);
                }}>{t('Remove')}</button> : null}
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
      {removing ? <Confirm
        title={t('Remove {name}?', { name: removing.name })}
        text={t('They leave the table and cannot return to their seat.')}
        yes={t('Remove')}
        no={t('Cancel')}
        onYes={() => {
          c.send({ t: 'kick', member: removing.member });
          setRemoving(null);
        }}
        onNo={() => setRemoving(null)}
      /> : null}
    </TableScreen>
  );
}
