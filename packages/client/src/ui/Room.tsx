/** The room around a table with friends: how to get in, who sits where, the rules, and talk. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import encodeQR from 'qr';
import { defaultsOf, getVariant, WIND_KANJI, type RulesetConfig } from '@mahjong/engine';
import { LEVELS, PERSONAS, type Level } from '@mahjong/ai';
import { DEFAULT_TIMING, UNTIMED, type RoomInfo, type SeatInfo } from '@mahjong/protocol';
import { listed, t, tr } from '../i18n/index.ts';
import type { OnlineClient } from '../net/online.ts';
import { go } from '../state/app.ts';
import { formatOf, matchFacts, presetOf } from '../state/match.ts';
import { personaName } from '../state/people.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { hosted, inviteLink } from '../state/tables.ts';
import { portrait } from './art.ts';
import { Chat, Signal } from './Chat.tsx';
import { Confirm } from './Confirm.tsx';
import { copyText } from './copy.ts';
import { LevelPicker, RulesetEditor, VariantList } from './Setup.tsx';

/** "ABC 234": easier to read out. */
export const spaced = (code: string): string => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

/** The code, the link and its QR code. */
function Invite({ c, room, pair }: { c: OnlineClient; room: RoomInfo; pair: () => void }) {
  const [copied, setCopied] = useState(false);
  /** The browser does not let the page copy: show the link to be copied by hand. */
  const [byHand, setByHand] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const link = inviteLink(room.code);
  useEffect(() => field.current?.focus(), [byHand]);
  const qr = useMemo(() => encodeQR(link, 'data-url', { ecc: 'medium', border: 3, scale: 6 }), [link]);
  const reach = hosted()?.reach.value ?? 'open';
  const share = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <section class={`invite plaque${showQr ? ' qr-open' : ''}`} aria-label={t('Invite friends')}>
      <div class="invite-words">
        <div class="invite-code">
          <div>
            <div class="faint">{t('Table code')}</div>
            <div class="room-code" aria-label={[...room.code].join(' ')}>{spaced(room.code)}</div>
          </div>
          {reach === 'offline' ? (
            <p class="seat-help" role="alert">
              {t('The services that connect players cannot be reached right now, so the code will not work.')}{' '}
              <button class="link" onClick={pair}>{t('Pair devices by hand')}</button>
            </p>
          ) : (
            <p>{t('Friends open the link, scan the square, or choose “Play with friends” and type the code.')}</p>
          )}
        </div>
        <div class="invite-ways">
          <div class="invite-actions">
            <button class="btn primary" onClick={async () => {
              if (await copyText(link)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } else setByHand(true);
            }}>
              {copied ? t('Link copied') : t('Copy invite link')}
            </button>
            {share ? <button class="btn" onClick={() => void navigator.share({ title: t('Mahjong'), url: link }).catch(() => {})}>{t('Share…')}</button> : null}
            <button class="btn show-qr" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>{showQr ? t('Hide QR code') : t('Show QR code')}</button>
          </div>
          {byHand ? <input class="input invite-link" ref={field} readOnly value={link} aria-label={t('Invite link')} onFocus={(e) => e.currentTarget.select()} /> : null}
          {room.youAreHost ? (
            <label class="switch">
              <input type="checkbox" checked={room.listed} onChange={(e) => {
                updateSettings({ listed: e.currentTarget.checked });
                c.send({ t: 'setListed', listed: e.currentTarget.checked });
              }} />
              <span class="text">
                <b>{t('Show on this network')}</b>
                <small>{t('People on your Wi-Fi see this table under “Play with friends” and join without the code.')}</small>
              </span>
            </label>
          ) : null}
        </div>
      </div>
      <img class="invite-qr" src={qr} alt={t('QR code of the invite link')} />
    </section>
  );
}

function seatNote(room: RoomInfo, s: SeatInfo): string {
  if (s.kind === 'bot') {
    const level = LEVELS.find((l) => l.id === s.level);
    return level ? t('House player, {level}', { level: tr(level.name).toLowerCase() }) : t('House player');
  }
  if (s.kind === 'open') return t('Waiting for a player, or the house fills it');
  if (!s.connected) return t('Reconnecting…');
  if (s.seat === room.hostSeat) return t('Host');
  if (room.phase === 'playing') return t('Playing');
  return s.ready ? t('Ready##seat') : t('Not ready##seat');
}

/** Someone the host may want gone. */
interface Member { member: number; name: string }

function SeatRow({ c, room, s, remove }: { c: OnlineClient; room: RoomInfo; s: SeatInfo; remove: (m: Member) => void }) {
  const playing = room.phase === 'playing';
  const host = room.youAreHost;
  const seated = room.seats.some((x) => x.you);
  const rtt = s.you ? c.latency.value : s.rtt;
  const away = c.link.kind === 'table' && s.you ? undefined : rtt;
  return (
    <div class={`seat-row${s.you ? ' you' : ''}`}>
      <span class="w" aria-label={tr(['East', 'South', 'West', 'North'][s.seat]!)}>{WIND_KANJI[s.seat]}</span>
      {s.kind === 'open' ? <span class="empty" /> : <img src={portrait(s.kind === 'bot' ? s.persona : s.avatar)} alt="" />}
      <span class="seat-who">
        <b>{s.kind === 'open' ? t('Open seat') : s.kind === 'bot' ? personaName(s.persona ?? 'owl') : s.name}</b>
        {s.you ? t(' (you)') : ''}
        {s.kind === 'human' && s.connected && away !== undefined && away !== null ? <Signal rtt={away} number /> : null}
        <small>{seatNote(room, s)}</small>
      </span>
      <span class="seat-tools">
        {s.kind === 'open' && !playing ? (
          <button class="btn small" onClick={() => c.send({ t: 'takeSeat', seat: s.seat })}>{seated ? t('Move here') : t('Sit here')}</button>
        ) : null}
        {s.kind === 'bot' && playing && !seated ? (
          <button class="btn small" onClick={() => {
            c.send({ t: 'takeSeat', seat: s.seat });
            go('game');
          }}>{t('Take over')}</button>
        ) : null}
        {host && !playing && s.kind !== 'human' ? (
          <select
            class="input"
            aria-label={t('Who sits in seat {number}', { number: s.seat + 1 })}
            value={s.kind === 'bot' ? s.persona : ''}
            onChange={(e) => {
              const id = e.currentTarget.value;
              c.send(id ? { t: 'setSeat', seat: s.seat, kind: 'bot', persona: id } : { t: 'setSeat', seat: s.seat, kind: 'open' });
            }}
          >
            <option value="">{t('Open seat')}</option>
            {PERSONAS.map((p) => <option key={p.id} value={p.id}>{personaName(p.id)}</option>)}
          </select>
        ) : null}
        {host && !playing && s.kind === 'bot' ? (
          <select class="input level" aria-label={t('How well {name} plays', { name: personaName(s.persona ?? 'owl') })} value={s.level} onChange={(e) => {
            const level = LEVELS.find((l) => l.id === e.currentTarget.value);
            if (level) c.send({ t: 'setLevel', level: level.id, seat: s.seat });
          }}>
            {LEVELS.map((l) => <option key={l.id} value={l.id}>{tr(l.name)}</option>)}
          </select>
        ) : null}
        {host && s.kind === 'human' && !s.you && s.member !== undefined ? (
          <button class="btn small quiet" onClick={() => remove({ member: s.member!, name: s.name })} aria-label={t('Remove {name}', { name: s.name })}>{t('Remove')}</button>
        ) : null}
      </span>
    </div>
  );
}

/** The level all house players share, or null when they differ. */
function commonLevel(room: RoomInfo): Level | null {
  const levels = new Set(room.seats.flatMap((s) => (s.kind === 'bot' && s.level ? [s.level] : [])));
  // open seats get a house player of the room's own level
  if (room.seats.some((s) => s.kind === 'open')) levels.add(room.level);
  return levels.size === 1 ? (LEVELS.find((l) => levels.has(l.id))?.id ?? null) : null;
}

/** How this page is connected, for those who wonder why it is slow. */
function Path({ c }: { c: OnlineClient }) {
  const rtt = c.latency.value;
  if (c.link.kind === 'table') return <p class="faint">{t('This page runs the table. Keep it open. If it closes by accident, open the table again from “Play with friends”.')}</p>;
  if (rtt === null || c.path.value === null) return null;
  const how = { local: '', server: t('Connected to the server'), direct: t('Connected directly to the host'), relay: t('Connected through a relay: your networks allow no direct connection') }[c.path.value];
  return <p class="faint path">{how} <Signal rtt={rtt} number /></p>;
}

function Rules({ c, room }: { c: OnlineClient; room: RoomInfo }) {
  const [edit, setEdit] = useState(false);
  const setConfig = (config: RulesetConfig) => c.send({ t: 'setConfig', config, timing: room.timing });
  return (
    <>
      <button class="link" aria-expanded={edit} onClick={(e) => {
        if (edit) e.currentTarget.closest('.sheet-body')?.scrollTo(0, 0);
        setEdit(!edit);
      }}>
        {edit ? t('Hide the rules') : t('Change the rules')}
      </button>
      {edit ? (
        <div class="setup-grid plaque">
          <VariantList variant={room.config.variant} onPick={(id) => {
            updateSettings({ lastVariant: id });
            setConfig({ variant: id, opts: settings.value.lastOpts?.[id] ?? {} });
          }} />
          <div class="setup-detail">
            <RulesetEditor key={room.config.variant} variant={room.config.variant} opts={stripDefaults(room.config)} onOpts={(o) => setConfig({ variant: room.config.variant, opts: o })} />
            <label class="switch">
              <input type="checkbox" checked={room.timing.enabled} onChange={(e) => c.send({ t: 'setConfig', config: room.config, timing: e.currentTarget.checked ? DEFAULT_TIMING : UNTIMED })} />
              <span class="text">
                <b>{t('Turn timer')}</b>
                <small>{t('Each decision has a few seconds plus a reserve for the hand. When time runs out, the house plays a safe move for you.')}</small>
              </span>
            </label>
          </div>
        </div>
      ) : null}
    </>
  );
}

function stripDefaults(config: RulesetConfig): Record<string, boolean | number | string> {
  const d = defaultsOf(getVariant(config.variant));
  return Object.fromEntries(Object.entries(config.opts).filter(([k, v]) => d[k] !== v));
}

export function Room({ c, room, pair, leave }: { c: OnlineClient; room: RoomInfo; pair: () => void; leave: () => void }) {
  const host = room.youAreHost;
  const playing = room.phase === 'playing';
  const me = room.seats.find((s) => s.you);
  const v = getVariant(room.config.variant);
  const preset = presetOf(room.config.variant, room.config.opts);
  const format = formatOf(room.config.variant, room.config.opts);
  const waiting = room.seats.filter((s) => s.kind === 'human' && !s.ready && s.seat !== room.hostSeat).map((s) => s.name);
  const level = commonLevel(room);
  const [removing, setRemoving] = useState<Member | null>(null);
  // a guest who was ready is no longer, and should know why
  const rules = JSON.stringify([room.config, room.timing]);
  const [agreed, setAgreed] = useState(rules);
  const changed = !host && !playing && !!me && !me.ready && agreed !== rules;
  useEffect(() => {
    if (me?.ready || playing) setAgreed(rules);
  }, [me?.ready, playing, rules]);
  useEffect(() => {
    // the browser asks before the page that runs the table closes on other people
    if (c.link.kind !== 'table' || !room.seats.some((s) => s.kind === 'human' && !s.you && s.connected)) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [c, room]);
  return (
    <div class="lobby">
      <Invite c={c} room={room} pair={pair} />
      <section class="room-rules">
        <p class="room-match">
          <b>{[
            tr(v.name),
            ...(v.optionDefs.some((d) => d.group !== 'match') ? [preset ? t('{preset} rules', { preset: tr(preset.name) }) : t('Custom rules')] : []),
            format ? t('{format} match', { format: tr(format.name).toLowerCase() }) : t('custom match'),
          ].join(t(', '))}</b>
          {' · '}{[
            room.timing.enabled
              ? t('{seats} seats, {seconds}s per turn', { seats: room.seats.length, seconds: room.timing.turn })
              : t('{seats} seats, untimed', { seats: room.seats.length }),
            ...matchFacts(room.config.variant, room.config.opts),
          ].join(' · ')}
        </p>
        {host && !playing ? <Rules c={c} room={room} /> : null}
      </section>
      {changed ? <p class="seat-help" role="status">{t('The host has changed the rules. Look them over and say when you are ready.')}</p> : null}
      <div class="lobby-cols">
        <section>
          {!me ? (
            <p class="seat-help">
              {playing
                ? room.seats.some((s) => s.kind === 'bot') ? t('You’re watching. Take over from a house player to join in.') : t('You’re watching this match.')
                : room.seats.some((s) => s.kind === 'open')
                  ? t('You’re watching. Choose “Sit here” to take an open seat, then mark yourself ready.')
                  : t('You’re watching. The host can open a seat for you.')}
            </p>
          ) : null}
          {room.seats.map((s) => <SeatRow key={s.seat} c={c} room={room} s={s} remove={setRemoving} />)}
          {/* who is here, for those who cannot see the seats change */}
          <p class="sr-only" role="status">{t('At the table: {names}', { names: listed(room.seats.filter((s) => s.kind === 'human').map((s) => s.name)) })}</p>
          {room.spectators.length ? <p class="faint watchers">{t('Watching: {names}', { names: listed(room.spectators.map((x) => x.name)) })}
            {host ? room.spectators.filter((x) => !x.you).map((x) => <button key={x.member} class="link" onClick={() => setRemoving(x)}>{t('Remove {name}', { name: x.name })}</button>) : null}
          </p> : null}
          {me && !host ? (
            <button class="link stand" onClick={() => c.send({ t: 'stand' })}>{playing ? t('Hand your seat to the house and watch') : t('Stand up and watch')}</button>
          ) : null}
          {host && !playing && room.seats.some((s) => s.kind !== 'human') ? (
            <div class="house-level">
              <h3>{t('House players')}</h3>
              <LevelPicker level={level} onLevel={(id) => {
                updateSettings({ level: id });
                c.send({ t: 'setLevel', level: id });
              }} />
            </div>
          ) : null}
          <Path c={c} />
        </section>
        <Chat c={c} />
      </div>
      <div class="room-actions">
        <button class="btn quiet" onClick={leave}>{host && c.hosted ? t('End the table') : t('Leave the table')}</button>
        {me && !host && !playing ? (
          <button class={`btn${me.ready ? '' : ' primary'}`} onClick={() => c.send({ t: 'ready', ready: !me.ready })}>
            {me.ready ? t('I’m not ready') : t('I’m ready')}
          </button>
        ) : null}
        {host && !playing ? <>
          {waiting.length ? <span class="faint" role="status">{t('Waiting for {names} to be ready', { names: listed(waiting) })}</span> : null}
          <button class="btn primary" disabled={waiting.length > 0} onClick={() => c.send({ t: 'start' })}>
            {room.phase === 'finished' ? t('Start a rematch') : t('Start the game')}
          </button>
        </> : null}
        {playing ? <button class="btn primary" onClick={() => go('game')}>{t('Return to the table')}</button> : null}
      </div>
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
    </div>
  );
}
