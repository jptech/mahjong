/** Online rooms, seats, chat and the transition from a lobby to a live match. */
import { t, tr } from '../i18n/index.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { defaultsOf, getVariant, VARIANT_LIST, WIND_KANJI, type RulesetConfig, type VariantId } from '@mahjong/engine';
import { LEVELS, PERSONAS, persona } from '@mahjong/ai';
import { DEFAULT_TIMING, UNTIMED, type RoomInfo } from '@mahjong/protocol';
import { BACKDROP, portrait } from './art.ts';
import { go, online, screen, session } from '../state/app.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { OnlineClient, rememberedRoom } from '../net/online.ts';
import { NearbyHost, serverEnabled, type Nearby } from '../net/nearby.ts';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { Pairing } from './Pairing.tsx';
import { GameSession, type SeatDisplay } from '../state/session.ts';
import { formatOf, matchFacts, presetOf } from '../state/match.ts';
import { LevelPicker, RulesetEditor, VariantList } from './Setup.tsx';
import { personaName } from '../state/people.ts';
import { KEYS } from '../state/storage.ts';

function seatsOf(room: RoomInfo): SeatDisplay[] {
  return room.seats.map((s) => ({
    name: s.you ? 'You' : s.kind === 'bot' ? persona(s.persona ?? 'owl').name : s.name,
    avatar: s.kind === 'bot' ? (s.persona ?? 'owl') : s.avatar,
    kind: s.kind,
    persona: s.persona,
    connected: s.connected,
    you: s.you,
  }));
}

let unwire: (() => void) | undefined;
function wire(client: OnlineClient) {
  unwire?.();
  // enter the table when a match starts; keep seat names fresh
  unwire = effect(() => {
    if (online.value !== client) return;
    const room = client.room.value;
    const s = session.value;
    if (client.nearby && client.state.value === 'closed') {
      if (s?.transport.kind === 'online') {
        s.close();
        session.value = null;
        go('online');
      }
      return;
    }
    if (room?.phase === 'playing' && !s) {
      session.value = new GameSession(client.match(), seatsOf(room));
      go('game');
    } else if (room && s && s.transport.kind === 'online') {
      s.seats.value = seatsOf(room);
    }
    if (s && s.transport.kind === 'online') s.connection.value = client.state.value === 'open' ? 'ok' : 'reconnecting';
  });
}

/** On load: if this browser was at a table, reconnect; the server puts us back in our seat. */
export function resumeOnline(): void {
  if (!serverEnabled || !rememberedRoom()) return;
  const c = connect();
  // nothing came back (the seat expired or the room closed): forget it quietly
  setTimeout(() => {
    if (online.value === c && !c.room.value) rememberedRoomExpired();
  }, 8000);
  effect(() => {
    const room = c.room.value;
    if (online.value === c && room && room.phase !== 'playing' && screen.value === 'title') go('online');
  });
}

function rememberedRoomExpired() {
  try {
    localStorage.removeItem(KEYS.room);
  } catch {
    /* ignore */
  }
}

function connect(nearby?: Nearby): OnlineClient {
  online.value?.close();
  const c = new OnlineClient({ name: settings.value.name || 'Player', avatar: settings.value.avatar }, nearby);
  online.value = c;
  wire(c);
  return c;
}

function NameGate({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState(settings.value.name);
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
      <p class="lede" style={{ margin: 0, color: 'var(--ivory-2)', maxWidth: '56ch' }}>
        {t('Invite up to three friends, or two for a three-player style. Empty seats are filled by the house. Choose the name the others will see.')}
      </p>
      <label class="field" style={{ maxWidth: '360px' }}>
        <span>{t('Your name')}</span>
        <input class="input" autoFocus maxLength={20} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      <div>
        <button class="btn primary" type="submit" disabled={!name.trim()}>
          {t('Continue')}
        </button>
      </div>
    </form>
  );
}

function Home({ c }: { c: OnlineClient }) {
  const [code, setCode] = useState(sessionStorage.getItem(KEYS.join) ?? '');
  useEffect(() => {
    const pending = sessionStorage.getItem(KEYS.join);
    if (pending) {
      sessionStorage.removeItem(KEYS.join);
      c.joinRoom(pending);
    }
  }, [c]);
  const last = settings.value;
  const variant = (last.lastVariant as VariantId) || 'riichi';
  const config: RulesetConfig = { variant, opts: last.lastOpts?.[variant] ?? {} };
  return (
    <div class="lobby">
      <div class="lobby-cols">
        <section>
          <h3 style={{ fontFamily: 'var(--display)', margin: '0 0 0.5rem' }}>{t('Host a table')}</h3>
          <p style={{ color: 'var(--ivory-2)', margin: '0 0 1rem', maxWidth: '50ch' }}>
            {t('You get a room code to share. You can change the rules and seats before you start.')}
          </p>
          <button class="btn primary" onClick={() => c.createRoom(config, last.level, DEFAULT_TIMING)}>
            {t('Create a room')}
          </button>
        </section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) c.joinRoom(code);
          }}
        >
          <h3 style={{ fontFamily: 'var(--display)', margin: '0 0 0.5rem' }}>{t('Join a table')}</h3>
          <label class="field">
            <span>{t('Room code')}</span>
            <input
              class="input"
              style={{ fontFamily: 'var(--display)', fontSize: 'var(--t-xl)', letterSpacing: '0.12em', textTransform: 'uppercase', maxWidth: '240px' }}
              maxLength={8}
              value={code}
              autoComplete="off"
              onInput={(e) => setCode((e.target as HTMLInputElement).value)}
            />
          </label>
          <button class="btn" type="submit" style={{ marginTop: '0.8rem' }} disabled={!code.trim()}>
            {t('Join room')}
          </button>
        </form>
      </div>
    </div>
  );
}

function Chat({ c }: { c: OnlineClient }) {
  const [text, setText] = useState('');
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [c.chat.value.length]);
  return (
    <div class="chat">
      <div class="chat-log" ref={log} aria-live="polite">
        {c.chat.value.length === 0 ? <p style={{ color: 'var(--ivory-3)' }}>{t('Say hello to the table.')}</p> : null}
        {c.chat.value.map((m, i) => (
          <p key={i}>
            <b>{m.from}</b>
            {m.text}
          </p>
        ))}
      </div>
      <form
        style={{ display: 'flex', gap: '0.5rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          c.send({ t: 'chat', text: text.trim() });
          setText('');
        }}
      >
        <input class="input" style={{ flex: 1 }} maxLength={200} value={text} placeholder={t('Message')} aria-label={t('Chat message')} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        <button class="btn" type="submit">
          {t('Send')}
        </button>
      </form>
    </div>
  );
}

function Room({ c, room, invite }: { c: OnlineClient; room: RoomInfo; invite: () => void }) {
  const host = !!room.youAreHost;
  const me = room.seats.find((s) => s.you);
  const [copied, setCopied] = useState(false);
  const [editRules, setEditRules] = useState(false);
  const v = getVariant(room.config.variant);
  const preset = presetOf(room.config.variant, room.config.opts);
  const format = formatOf(room.config.variant, room.config.opts);
  const level = LEVELS.find((l) => l.id === room.level);
  const humansReady = room.seats.every((s) => s.kind !== 'human' || s.ready || s.seat === room.hostSeat);
  const link = `${location.origin}${location.pathname}?room=${room.code}`;
  const setConfig = (config: RulesetConfig) => c.send({ t: 'setConfig', config, timing: room.timing });
  return (
    <div class="lobby">
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '1.2rem', flexWrap: 'wrap' }}>
        {c.nearby ? <>
          {host && <button class="btn primary" onClick={invite}>{room.phase === 'playing' ? t('Reconnect player') : t('Invite player')}</button>}
          <span class="nearby-note">{host ? t('Keep this page open. Closing it ends the table.') : t('Playing nearby')}</span>
        </> : <>
          <div>
            <div style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>{t('Room code')}</div>
            <div class="room-code">{room.code}</div>
          </div>
          <button class="btn small" onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              window.prompt(t('Copy this invite link'), link);
            }
          }}>
            {copied ? t('Link copied') : t('Copy invite link')}
          </button>
        </>}
        <span style={{ marginLeft: 'auto', color: 'var(--ivory-2)' }}>
          {tr(v.name)} · {room.timing.enabled
            ? t('{seats} seats, {seconds}s per turn', { seats: room.seats.length, seconds: room.timing.turn })
            : t('{seats} seats, untimed', { seats: room.seats.length })}
        </span>
      </div>
      <p class="room-match">
        <b>{[
          ...(v.optionDefs.some((d) => d.group !== 'match') ? [preset ? t('{preset} rules', { preset: tr(preset.name) }) : t('Custom rules')] : []),
          format ? t('{format} match', { format: tr(format.name).toLowerCase() }) : t('custom match'),
        ].join(t(', '))}</b>
        {' · '}{matchFacts(room.config.variant, room.config.opts).join(' · ')}
      </p>
      <div class="lobby-cols">
        <section>
          {!me && room.phase !== 'playing' && (
            <p class="seat-help">
              {room.seats.some(s => s.kind === 'open')
                ? t('You’re watching. Choose “Sit here” to take an open seat, then mark yourself ready.')
                : t('You’re watching. The host can open a seat for you.')}
            </p>
          )}
          {room.seats.map((s) => (
            <div key={s.seat} class="seat-row">
              <span class="w" aria-label={tr(['East', 'South', 'West', 'North'][s.seat]!)}>
                {WIND_KANJI[s.seat]}
              </span>
              {s.kind === 'open' ? <span class="empty" /> : <img src={portrait(s.kind === 'bot' ? s.persona : s.avatar)} alt="" />}
              <span>
                <b>{s.kind === 'open' ? t('Open seat') : s.kind === 'bot' ? personaName(s.persona ?? 'owl') : s.name}</b>
                {s.you ? t(' (you)') : ''}
                <br />
                <small style={{ color: 'var(--ivory-3)' }}>
                  {s.kind === 'bot'
                    ? level ? t('House player, {level}', { level: tr(level.name).toLowerCase() }) : t('House player')
                    : s.kind === 'open'
                      ? t('Waiting for a player, or the house fills it')
                      : !s.connected
                        ? t('Reconnecting…')
                        : s.seat === room.hostSeat
                          ? t('Host')
                          : s.ready
                            ? t('Ready##seat')
                            : t('Not ready##seat')}
                </small>
              </span>
              <span style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                {s.kind === 'open' && room.phase !== 'playing' ? (
                  <button class="btn small" onClick={() => c.send({ t: 'takeSeat', seat: s.seat })}>
                    {me ? t('Move here') : t('Sit here')}
                  </button>
                ) : null}
                {host && !s.you && room.phase !== 'playing' ? (
                  <select
                    class="input"
                    aria-label={t('Seat {number}', { number: s.seat + 1 })}
                    value={s.kind === 'bot' ? `bot:${s.persona}` : s.kind === 'open' ? 'open' : 'human'}
                    onChange={(e) => {
                      const val = (e.target as HTMLSelectElement).value;
                      if (val === 'open') c.send({ t: 'setSeat', seat: s.seat, kind: 'open' });
                      else if (val.startsWith('bot:')) c.send({ t: 'setSeat', seat: s.seat, kind: 'bot', persona: val.slice(4) });
                    }}
                  >
                    {s.kind === 'human' ? <option value="human">{s.name}</option> : null}
                    <option value="open">{t('Open seat')}</option>
                    {PERSONAS.map((p) => (
                      <option key={p.id} value={`bot:${p.id}`}>
                        {personaName(p.id)}
                      </option>
                    ))}
                  </select>
                ) : null}
              </span>
            </div>
          ))}
          {host && level && room.phase !== 'playing' && room.seats.some((s) => s.kind !== 'human') ? (
            <div class="house-level">
              <h3>{t('House players')}</h3>
              <LevelPicker level={level.id} onLevel={(id) => {
                updateSettings({ level: id });
                c.send({ t: 'setLevel', level: id });
              }} />
            </div>
          ) : null}
          {room.spectators?.length ? (
            <p style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>{t('Watching: {names}', { names: room.spectators.map((x) => x.name).join(', ') })}</p>
          ) : null}
        </section>
        <Chat c={c} />
      </div>
      {host && room.phase !== 'playing' ? (
        <section>
          <button class="link" aria-expanded={editRules} onClick={e => {
            if (editRules) e.currentTarget.closest('.sheet-body')?.scrollTo(0, 0);
            setEditRules(!editRules);
          }}>
            {editRules ? t('Hide the rules') : t('Change the rules')}
          </button>
          {editRules ? (
            <div class="setup-grid plaque" style={{ marginTop: '0.8rem', boxShadow: 'none' }}>
              <VariantList variant={room.config.variant} onPick={(id) => setConfig({ variant: id, opts: settings.value.lastOpts?.[id] ?? {} })} />
              <div class="setup-detail">
                <RulesetEditor key={room.config.variant} variant={room.config.variant} opts={stripDefaults(room.config)} onOpts={(o) => setConfig({ variant: room.config.variant, opts: o })} />
                <label class="switch">
                  <input type="checkbox" checked={room.timing.enabled} onChange={(e) => c.send({ t: 'setConfig', config: room.config, timing: (e.target as HTMLInputElement).checked ? DEFAULT_TIMING : UNTIMED })} />
                  <span class="text">
                    <b>{t('Turn timer')}</b>
                    <small>{t('Each decision has a few seconds plus a reserve for the hand. When time runs out, the house plays a safe move for you.')}</small>
                  </span>
                </label>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
      <div class="room-actions">
        <button
          class="btn quiet"
          onClick={() => {
            c.leaveRoom();
          }}
        >
          {t('Leave room')}
        </button>
        {me && !host && room.phase !== 'playing' ? (
          <button class={`btn${me.ready ? '' : ' primary'}`} onClick={() => c.send({ t: 'ready', ready: !me.ready })}>
            {me.ready ? t('Not ready##button') : t('I’m ready')}
          </button>
        ) : null}
        {host && room.phase !== 'playing' ? (
          <button class="btn primary" disabled={!humansReady} onClick={() => c.send({ t: 'start' })} title={humansReady ? undefined : t('Waiting for everyone seated to be ready')}>
            {room.phase === 'finished' ? t('Start a rematch') : t('Start the game')}
          </button>
        ) : null}
        {room.phase === 'playing' ? (
          <button class="btn primary" onClick={() => go('game')}>
            {t('Return to the table')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function stripDefaults(config: RulesetConfig): Record<string, boolean | number | string> {
  const d = defaultsOf(getVariant(config.variant));
  const out: Record<string, boolean | number | string> = {};
  for (const [k, v] of Object.entries(config.opts)) if (d[k] !== v) out[k] = v;
  return out;
}

export const pendingInvite = signal('');

function NearbyHome({ join }: { join: () => void }) {
  const supported = typeof RTCPeerConnection !== 'undefined' && typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
  const host = () => {
    const variant = VARIANT_LIST.find(v => v.id === settings.value.lastVariant)?.id ?? 'riichi';
    connect(new NearbyHost()).createRoom({ variant, opts: settings.value.lastOpts?.[variant] ?? {} }, settings.value.level, UNTIMED);
  };
  return (
    <div class="lobby">
      {online.value?.error.value && <div class="seat-help" role="alert">{online.value.error.value}</div>}
      {supported ? <div class="lobby-cols nearby-home">
        <section class="pair-step">
          <h3>{t('Host a table')}</h3>
          <p>{t('Play on the same Wi-Fi. Invite each friend by QR code or link. Keep this tab open and your screen awake.')}</p>
          <button class="btn primary" onClick={host}>{t('Create nearby table')}</button>
        </section>
        <section class="pair-step">
          <h3>{t('Join a table')}</h3>
          <p>{t('Scan the host’s code or paste their invite. You’ll get a reply to show them.')}</p>
          <button class="btn" onClick={join}>{t('Join nearby table')}</button>
        </section>
      </div> : <p>{t('Nearby play needs a browser with WebRTC and compression support. Try updating your browser.')}</p>}
      {serverEnabled && <div class="server-option"><button class="link" onClick={() => connect()}>{t('Play online with a room code')}</button></div>}
    </div>
  );
}

export function Online() {
  const [named, setNamed] = useState(!!settings.value.name);
  const [pairing, setPairing] = useState(!!pendingInvite.value);
  useEffect(() => {
    if (named && !pendingInvite.value && serverEnabled && sessionStorage.getItem(KEYS.join) && !online.value) connect();
  }, [named]);
  const current = online.value;
  const c = named && current?.state.value !== 'closed' ? current : null;
  const room = c?.room.value ?? null;
  const state = c?.state.value;
  const cancel = () => {
    pendingInvite.value = '';
    setPairing(false);
  };
  const back = () => {
    if (pairing && named) return cancel();
    if (session.value) return go('game');
    if (room && c && !c.leaveRoom()) return;
    pendingInvite.value = '';
    if (c && !room) {
      c.close();
      online.value = null;
    } else go('title');
  };
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque online" role="dialog" aria-labelledby="online-title">
        <div class="sheet-head">
          <h2 id="online-title">{pairing ? t('Pair devices') : room ? t('Your table') : c && !c.nearby ? t('Play online') : t('Play nearby')}</h2>
          <span class="spacer" />
          {c ? <span style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>{state === 'open' ? t('Connected as {name}', { name: c.name.value }) : state === 'reconnecting' ? t('Reconnecting…') : state === 'connecting' ? t('Connecting…') : state === 'replaced' ? t('Opened in another tab') : state === 'outdated' ? t('Please reload the page') : ''}</span> : null}
          <button
            class="btn quiet small"
            onClick={back}
          >
            {t('Back')}
          </button>
        </div>
        <div class="sheet-body">
          {!named ? <NameGate onDone={() => setNamed(true)} />
            : pairing ? <Pairing host={c?.nearby instanceof NearbyHost ? c.nearby : undefined} code={room?.code}
                invite={pendingInvite.value} joined={guest => { cancel(); if (guest) connect(guest); }} cancel={cancel} />
            : c && room ? <Room c={c} room={room} invite={() => setPairing(true)} />
            : c && !c.nearby ? <Home c={c} />
            : c ? <div class="lobby">{t('Connecting to the table…')}</div>
            : <NearbyHome join={() => setPairing(true)} />}
        </div>
        {c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null}
      </div>
    </div>
  );
}

