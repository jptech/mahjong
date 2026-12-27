/** Online rooms, seats, chat and the transition from a lobby to a live match. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect } from '@preact/signals';
import { defaultsOf, getVariant, WIND_KANJI, type RulesetConfig, type VariantId } from '@mahjong/engine';
import { PERSONAS, persona } from '@mahjong/ai';
import { DEFAULT_TIMING, UNTIMED, type RoomInfo } from '@mahjong/protocol';
import { BACKDROP, portrait } from './art.ts';
import { go, online, screen, session } from '../state/app.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { OnlineClient, rememberedRoom } from '../net/online.ts';
import { GameSession, type SeatDisplay } from '../state/session.ts';
import { RulesetEditor, VariantList } from './Setup.tsx';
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

let wired = false;
function wire(client: OnlineClient) {
  if (wired) return;
  wired = true;
  // enter the table when a match starts; keep seat names fresh
  effect(() => {
    const room = client.room.value;
    const s = session.value;
    if (room?.phase === 'playing' && !s && online.value === client) {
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
  if (!rememberedRoom()) return;
  const c = connect();
  // nothing came back (the seat expired or the room closed): forget it quietly
  setTimeout(() => {
    if (!c.room.value) rememberedRoomExpired();
  }, 8000);
  effect(() => {
    const room = c.room.value;
    if (room && room.phase !== 'playing' && screen.value === 'title') go('online');
  });
}

function rememberedRoomExpired() {
  try {
    localStorage.removeItem(KEYS.room);
  } catch {
    /* ignore */
  }
}

function connect(): OnlineClient {
  let c = online.value;
  if (!c || c.state.value === 'closed') {
    c = new OnlineClient({ name: settings.value.name || 'Player', avatar: settings.value.avatar });
    online.value = c;
    wired = false;
  }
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
          <button class="btn primary" onClick={() => c.createRoom(config, DEFAULT_TIMING)}>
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

function Room({ c, room }: { c: OnlineClient; room: RoomInfo }) {
  const host = !!room.youAreHost;
  const me = room.seats.find((s) => s.you);
  const [copied, setCopied] = useState(false);
  const [editRules, setEditRules] = useState(false);
  const v = getVariant(room.config.variant);
  const humansReady = room.seats.every((s) => s.kind !== 'human' || s.ready || s.seat === room.hostSeat);
  const link = `${location.origin}/?room=${room.code}`;
  const setConfig = (config: RulesetConfig) => c.send({ t: 'setConfig', config, timing: room.timing });
  return (
    <div class="lobby">
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '1.2rem', flexWrap: 'wrap' }}>
        <div>
          <div style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>Room code</div>
          <div class="room-code">{room.code}</div>
        </div>
        <button
          class="btn small"
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            });
          }}
        >
          {copied ? 'Link copied' : 'Copy invite link'}
        </button>
        <span style={{ marginLeft: 'auto', color: 'var(--ivory-2)' }}>
          {v.name} · {room.seats.length} seats
          {room.timing.enabled ? `, ${room.timing.turn}s per turn` : ', untimed'}
        </span>
      </div>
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
                    ? 'House player'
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
        {me && !host ? (
          <button class={`btn${me.ready ? '' : ' primary'}`} onClick={() => c.send({ t: 'ready', ready: !me.ready })}>
            {me.ready ? 'Not ready' : "I'm ready"}
          </button>
        ) : null}
        {host ? (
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

export function Online() {
  const [named, setNamed] = useState(!!settings.value.name);
  const c = named ? connect() : null;
  const room = c?.room.value ?? null;
  const state = c?.state.value;
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque online" role="dialog" aria-labelledby="online-title">
        <div class="sheet-head">
          <h2 id="online-title">{room ? 'Your table' : 'Play online'}</h2>
          <span class="spacer" />
          {c ? <span style={{ color: 'var(--ivory-3)', fontSize: 'var(--t-sm)' }}>{state === 'open' ? `Connected as ${c.name.value}` : state === 'reconnecting' ? 'Reconnecting…' : state === 'connecting' ? 'Connecting…' : state === 'replaced' ? 'Opened in another tab' : state === 'outdated' ? 'Please reload the page' : ''}</span> : null}
          <button
            class="btn quiet small"
            onClick={() => {
              if (room?.phase === 'playing' && session.value) go('game');
              else go('title');
            }}
          >
            Back
          </button>
        </div>
        <div class="sheet-body">
          {!named ? <NameGate onDone={() => setNamed(true)} /> : room ? <Room c={c!} room={room} /> : <Home c={c!} />}
        </div>
        {c?.error.value ? <div class="toast plaque" role="alert">{c.error.value}</div> : null}
      </div>
    </div>
  );
}

