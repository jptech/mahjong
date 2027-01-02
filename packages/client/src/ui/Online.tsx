/** Online rooms, seats, chat and the transition from a lobby to a live match. */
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
import { Pairing } from './Pairing.tsx';
import { GameSession, type SeatDisplay } from '../state/session.ts';
import { formatOf, matchFacts, presetOf } from '../state/match.ts';
import { LevelPicker, RulesetEditor, VariantList } from './Setup.tsx';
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
      <p class="lede" style={{ margin: 0, color: 'var(--ivory-2)', maxWidth: '56ch' }}>
        Invite two friends for Three-player Riichi or up to three for the other styles. Empty seats are filled by the house. Choose the name the others will see.
      </p>
      <label class="field" style={{ maxWidth: '360px' }}>
        <span>Your name</span>
        <input class="input" autoFocus maxLength={20} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      <div>
        <button class="btn primary" type="submit" disabled={!name.trim()}>
          Continue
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
          <h3 style={{ fontFamily: 'var(--display)', margin: '0 0 0.5rem' }}>Host a table</h3>
          <p style={{ color: 'var(--ivory-2)', margin: '0 0 1rem', maxWidth: '50ch' }}>
            You get a room code to share. You can change the rules and seats before you start.
          </p>
          <button class="btn primary" onClick={() => c.createRoom(config, last.level, DEFAULT_TIMING)}>
            Create a room
          </button>
        </section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) c.joinRoom(code);
          }}
        >
          <h3 style={{ fontFamily: 'var(--display)', margin: '0 0 0.5rem' }}>Join a table</h3>
          <label class="field">
            <span>Room code</span>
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
            Join room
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
        {c.chat.value.length === 0 ? <p style={{ color: 'var(--ivory-3)' }}>Say hello to the table.</p> : null}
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
        <input class="input" style={{ flex: 1 }} maxLength={200} value={text} placeholder="Message" aria-label="Chat message" onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        <button class="btn" type="submit">
          Send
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
          {host && <button class="btn primary" onClick={invite}>{room.phase === 'playing' ? 'Reconnect player' : 'Invite player'}</button>}
          <span class="nearby-note">{host ? 'Keep this page open. Closing it ends the table.' : 'Playing nearby'}</span>
        </> : <>
          <div>
            <div style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>Room code</div>
            <div class="room-code">{room.code}</div>
          </div>
          <button class="btn small" onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              window.prompt('Copy this invite link', link);
            }
          }}>
            {copied ? 'Link copied' : 'Copy invite link'}
          </button>
        </>}
        <span style={{ marginLeft: 'auto', color: 'var(--ivory-2)' }}>
          {v.name} · {room.seats.length} seats
          {room.timing.enabled ? `, ${room.timing.turn}s per turn` : ', untimed'}
        </span>
      </div>
      <p class="room-match">
        <b>{v.optionDefs.some((d) => d.group !== 'match') ? `${preset?.name ?? 'Custom'} rules, ` : ''}{format ? `${format.name.toLowerCase()} match` : 'custom match'}</b>
        {' · '}{matchFacts(room.config.variant, room.config.opts).join(' · ')}
      </p>
      <div class="lobby-cols">
        <section>
          {!me && room.phase !== 'playing' && (
            <p class="seat-help">
              {room.seats.some(s => s.kind === 'open')
                ? 'You’re watching. Choose “Sit here” to take an open seat, then mark yourself ready.'
                : 'You’re watching. The host can open a seat for you.'}
            </p>
          )}
          {room.seats.map((s) => (
            <div key={s.seat} class="seat-row">
              <span class="w" aria-label={['East', 'South', 'West', 'North'][s.seat]}>
                {WIND_KANJI[s.seat]}
              </span>
              {s.kind === 'open' ? <span class="empty" /> : <img src={portrait(s.kind === 'bot' ? s.persona : s.avatar)} alt="" />}
              <span>
                <b>{s.kind === 'open' ? 'Open seat' : s.kind === 'bot' ? persona(s.persona ?? 'owl').name : s.name}</b>
                {s.you ? ' (you)' : ''}
                <br />
                <small style={{ color: 'var(--ivory-3)' }}>
                  {s.kind === 'bot'
                    ? `House player${level ? `, ${level.name.toLowerCase()}` : ''}`
                    : s.kind === 'open'
                      ? 'Waiting for a player, or the house fills it'
                      : !s.connected
                        ? 'Reconnecting…'
                        : s.seat === room.hostSeat
                          ? 'Host'
                          : s.ready
                            ? 'Ready'
                            : 'Not ready'}
                </small>
              </span>
              <span style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                {s.kind === 'open' && room.phase !== 'playing' ? (
                  <button class="btn small" onClick={() => c.send({ t: 'takeSeat', seat: s.seat })}>
                    {me ? 'Move here' : 'Sit here'}
                  </button>
                ) : null}
                {host && !s.you && room.phase !== 'playing' ? (
                  <select
                    class="input"
                    aria-label={`Seat ${s.seat + 1}`}
                    value={s.kind === 'bot' ? `bot:${s.persona}` : s.kind === 'open' ? 'open' : 'human'}
                    onChange={(e) => {
                      const val = (e.target as HTMLSelectElement).value;
                      if (val === 'open') c.send({ t: 'setSeat', seat: s.seat, kind: 'open' });
                      else if (val.startsWith('bot:')) c.send({ t: 'setSeat', seat: s.seat, kind: 'bot', persona: val.slice(4) });
                    }}
                  >
                    {s.kind === 'human' ? <option value="human">{s.name}</option> : null}
                    <option value="open">Open seat</option>
                    {PERSONAS.map((p) => (
                      <option key={p.id} value={`bot:${p.id}`}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </span>
            </div>
          ))}
          {host && level && room.phase !== 'playing' && room.seats.some((s) => s.kind !== 'human') ? (
            <div class="house-level">
              <h3>House players</h3>
              <LevelPicker level={level.id} onLevel={(id) => {
                updateSettings({ level: id });
                c.send({ t: 'setLevel', level: id });
              }} />
            </div>
          ) : null}
          {room.spectators?.length ? (
            <p style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>Watching: {room.spectators.map((x) => x.name).join(', ')}</p>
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
            {editRules ? 'Hide the rules' : 'Change the rules'}
          </button>
          {editRules ? (
            <div class="setup-grid plaque" style={{ marginTop: '0.8rem', boxShadow: 'none' }}>
              <VariantList variant={room.config.variant} onPick={(id) => setConfig({ variant: id, opts: settings.value.lastOpts?.[id] ?? {} })} />
              <div class="setup-detail">
                <RulesetEditor key={room.config.variant} variant={room.config.variant} opts={stripDefaults(room.config)} onOpts={(o) => setConfig({ variant: room.config.variant, opts: o })} />
                <label class="switch">
                  <input type="checkbox" checked={room.timing.enabled} onChange={(e) => c.send({ t: 'setConfig', config: room.config, timing: (e.target as HTMLInputElement).checked ? DEFAULT_TIMING : UNTIMED })} />
                  <span class="text">
                    <b>Turn timer</b>
                    <small>Each decision has a few seconds plus a reserve for the hand. When time runs out, the house plays a safe move for you.</small>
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
          Leave room
        </button>
        {me && !host && room.phase !== 'playing' ? (
          <button class={`btn${me.ready ? '' : ' primary'}`} onClick={() => c.send({ t: 'ready', ready: !me.ready })}>
            {me.ready ? 'Not ready' : "I'm ready"}
          </button>
        ) : null}
        {host && room.phase !== 'playing' ? (
          <button class="btn primary" disabled={!humansReady} onClick={() => c.send({ t: 'start' })} title={humansReady ? undefined : 'Waiting for everyone seated to be ready'}>
            {room.phase === 'finished' ? 'Start a rematch' : 'Start the game'}
          </button>
        ) : null}
        {room.phase === 'playing' ? (
          <button class="btn primary" onClick={() => go('game')}>
            Return to the table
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
          <h3>Host a table</h3>
          <p>Play on the same Wi-Fi. Invite each friend by QR code or link. Keep this tab open and your screen awake.</p>
          <button class="btn primary" onClick={host}>Create nearby table</button>
        </section>
        <section class="pair-step">
          <h3>Join a table</h3>
          <p>Scan the host’s code or paste their invite. You’ll get a reply to show them.</p>
          <button class="btn" onClick={join}>Join nearby table</button>
        </section>
      </div> : <p>Nearby play needs a browser with WebRTC and compression support. Try updating your browser.</p>}
      {serverEnabled && <div class="server-option"><button class="link" onClick={() => connect()}>Play online with a room code</button></div>}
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
          <h2 id="online-title">{pairing ? 'Pair devices' : room ? 'Your table' : c && !c.nearby ? 'Play online' : 'Play nearby'}</h2>
          <span class="spacer" />
          {c ? <span style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>{state === 'open' ? `Connected as ${c.name.value}` : state === 'reconnecting' ? 'Reconnecting…' : state === 'connecting' ? 'Connecting…' : state === 'replaced' ? 'Opened in another tab' : state === 'outdated' ? 'Please reload the page' : ''}</span> : null}
          <button
            class="btn quiet small"
            onClick={back}
          >
            Back
          </button>
        </div>
        <div class="sheet-body">
          {!named ? <NameGate onDone={() => setNamed(true)} />
            : pairing ? <Pairing host={c?.nearby instanceof NearbyHost ? c.nearby : undefined} code={room?.code}
                invite={pendingInvite.value} joined={guest => { cancel(); if (guest) connect(guest); }} cancel={cancel} />
            : c && room ? <Room c={c} room={room} invite={() => setPairing(true)} />
            : c && !c.nearby ? <Home c={c} />
            : c ? <div class="lobby">Connecting to the table…</div>
            : <NearbyHome join={() => setPairing(true)} />}
        </div>
        {c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null}
      </div>
    </div>
  );
}

