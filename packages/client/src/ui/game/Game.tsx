/** The playable table, its HUD and in-game menu. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { getVariant, type PlayerView } from '@mahjong/engine';
import { persona } from '@mahjong/ai';
import { relSeat } from '../../scene/layout.ts';
import { Stage } from '../../scene/stage.ts';
import { atlas, go, online, returnTo, rulesPage, screen, session, settingsOpen } from '../../state/app.ts';
import { NearbyHost } from '../../net/nearby.ts';
import { formatOf, matchFacts } from '../../state/match.ts';
import { sum, worth } from '../../state/money.ts';
import { settings, updateSettings } from '../../state/settings.ts';
import { GameSession, tileWords } from '../../state/session.ts';
import { LocalMatch, clearSave } from '../../net/local.ts';
import { ROOM_ART } from '../art.ts';
import { roomById } from '../../scene/rooms.ts';
import { kindName } from '../../tiles/names.ts';
import { RichText, Tile } from '../Tile.tsx';
import { GardenCard } from './GardenCard.tsx';
import { Plates } from './Plates.tsx';
import { Autos } from './Autos.tsx';
import { ActionBar, Prompts, TileTip } from './Actions.tsx';
import { GameOver, ResultOverlay } from './Result.tsx';
import { Coach } from './Coach.tsx';
import { leaveLesson } from '../../tutorial/play.ts';

export const stageRef = signal<Stage | null>(null);

function MenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  );
}

function Stamps({ s, view }: { s: GameSession; view: PlayerView }) {
  const stage = stageRef.value;
  if (!stage) return null;
  return (
    <>
      {s.stamps.value.map((st) => {
        const rel = relSeat(view, st.seat);
        const a = stage.seatAnchor(rel);
        return (
          <div key={st.id} class={`stamp ${st.tone}${st.grade ? ` grade-${st.grade}` : ''}`} style={{ left: `${a.x}px`, top: `${a.y}px` }} aria-hidden="true">
            <div class="ink">{st.glyph}</div>
            <div class="label">
              {st.label}
              {st.detail ? <b>{st.detail}</b> : null}
              {st.sum ? <b class="sum num">{st.sum}</b> : null}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** News of the table: wins, payments, what you were passed. Read aloud separately by the live region. */
function Notices({ s, view }: { s: GameSession; view: PlayerView }) {
  const list = s.notices.value;
  // the result sheet says it all once it is up
  const sheet = s.showResult.value && (view.phase === 'handEnd' || view.phase === 'gameEnd' || !!s.tutorial?.complete.value);
  if (!list.length || sheet) return null;
  return (
    <div class="notices" aria-hidden="true">
      {list.map((n) => (
        <p key={n.id} class={`notice plaque ${n.tone}`}>
          <RichText text={n.text} size={20} />
        </p>
      ))}
    </div>
  );
}

function TopBar({ view, onMenu }: { view: PlayerView; onMenu: () => void }) {
  const { riichi, stakes = 1 } = getVariant(view.variant).coreRules(view.config.opts);
  return (
    <div class="topbar">
      <button class="icon-btn" aria-label="Menu" onClick={onMenu}>
        <MenuIcon />
      </button>
      <div class="round-card plaque">
        <b>{view.handLabel}</b>
        <span class="num">
          {view.wall.remaining} tiles left
          {stakes > 1 ? <span title={`Every payment is multiplied by ${stakes}`}>{` · ×${stakes} stakes`}</span> : null}
          {riichi && view.honba > 0 ? <span title={`Each honba adds ${worth(view, (view.players.length - 1) * 100)} to the next win`}>{` · ${view.honba} honba`}</span> : null}
          {riichi && view.pot > 0 ? <span title="Riichi deposits on the table go to the next winner">{` · ${sum(view, view.pot)} in riichi sticks`}</span> : null}
        </span>
      </div>
    </div>
  );
}

/** The wild tile, and where it came from when one is turned over each hand. */
function WildCard({ kind, indicator }: NonNullable<PlayerView['wild']>) {
  return (
    <div class="dora-card wild-card plaque" role="group" aria-label={`Wild tile: ${kindName(kind)}`}>
      <small>Wild tile</small>
      <span class="tiles">
        {indicator ? <><Tile id={indicator.tile} redFives={false} size={22} /><span class="next" aria-label="makes the next tile wild">→</span></> : null}
        <Tile kind={kind} size={28} hl />
      </span>
    </div>
  );
}

function DoraCard({ view }: { view: PlayerView }) {
  if (view.wild) return <WildCard {...view.wild} />;
  if (!view.doraIndicators.length) return null;
  const red = getVariant(view.variant).coreRules(view.config.opts).redFives;
  return (
    <div class="dora-card plaque" aria-label="Dora indicators">
      <small>Dora indicators</small>
      <span class="tiles">
        {view.doraIndicators.map((t) => (
          <Tile key={t} id={t} redFives={red} size={28} />
        ))}
      </span>
    </div>
  );
}

function Menu({ s, onClose }: { s: GameSession; onClose: () => void }) {
  const leave = () => {
    if (s.tutorial) {
      leaveLesson();
      return;
    }
    const isOnline = s.transport.kind === 'online';
    // leave the room first, so the lobby does not route us straight back to this table
    if (isOnline && online.value && !online.value.leaveRoom()) return;
    s.close();
    session.value = null;
    go(isOnline ? 'online' : 'title');
  };
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const view = s.view.value;
  return (
    <div class="drawer plaque" role="menu">
      {view && !s.tutorial ? (
        <p class="drawer-note" role="presentation">
          <b>{`${formatOf(view.variant, view.config.opts)?.name ?? 'Custom'} match, hand ${view.handsPlayed + Number(!view.over)}`}</b>
          {matchFacts(view.variant, view.config.opts).join(' · ')}
        </p>
      ) : null}
      <button class="btn quiet" role="menuitem" onClick={() => { onClose(); settingsOpen.value = true; }}>
        Settings
      </button>
      <button
        class="btn quiet"
        role="menuitem"
        onClick={() => {
          onClose();
          rulesPage.value = view?.variant ?? 'basics';
          returnTo.value = 'game';
          go('rules');
        }}
      >
        Rules of {view ? getVariant(view.variant).name : 'this game'}
      </button>
      {s.transport.kind === 'online' && online.value?.nearby instanceof NearbyHost && (
        <button class="btn quiet" role="menuitem" onClick={() => go('online')}>Reconnect a player</button>
      )}
      <button class="btn quiet" role="menuitem" onClick={leave}>
        {s.tutorial ? 'Leave the lesson' : s.transport.kind === 'online' ? 'Leave the table' : 'Save and leave'}
      </button>
      {s.transport.kind === 'local' ? (
        <button class="btn quiet" role="menuitem" aria-pressed={settings.value.coach} onClick={() => {
          onClose();
          updateSettings({ coach: !settings.value.coach });
        }}>
          {settings.value.coach ? 'Turn the coach off' : 'Turn the coach on'}
        </button>
      ) : null}
    </div>
  );
}

export function Game() {
  const s = session.value;
  const host = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [focus, setFocus] = useState(-1);

  // stage lifecycle
  useEffect(() => {
    const a = atlas.value;
    if (!host.current || !a || !s) return;
    const st = settings.value;
    const stage = new Stage(host.current, a, { room: st.room, felt: st.felt, tiles: st.tiles, speed: st.speed, reducedMotion: st.reducedMotion, quality: st.quality, discardMarks: st.discardMarks }, {
      onHover: (tile, anchor, own) => s.setHover(tile !== null && anchor ? { tile, x: anchor.x, y: anchor.y, own } : null),
      onClick: (tile) => s.clickTile(tile),
    });
    stageRef.value = stage;
    let left = false;
    void stage.ready.then(() => {
      if (!left) s.attach(stage);
    });
    return () => {
      left = true;
      s.detach();
      stage.dispose();
      stageRef.value = null;
    };
  }, [s, settings.value.quality]);

  // settings → stage
  useEffect(() => {
    const st = settings.value;
    stageRef.value?.applySettings({ room: st.room, felt: st.felt, tiles: st.tiles, speed: st.speed, reducedMotion: st.reducedMotion, quality: st.quality, discardMarks: st.discardMarks });
  }, [settings.value]);
  useEffect(() => {
    if (atlas.value) stageRef.value?.setAtlas(atlas.value);
  }, [atlas.value]);

  const view = s?.view.value ?? null;
  const o = s?.options.value ?? null;

  // keyboard: move through your tiles with ←/→, discard with Enter
  useLayoutEffect(() => {
    if (!s || menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value || e.target instanceof HTMLButtonElement) return;
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || (e.repeat && e.key === 'Enter')) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      const v = s.view.value;
      const opt = s.options.value;
      if (!v || !opt || (opt.kind !== 'turn' && opt.kind !== 'exchange')) return;
      const tiles = [...v.hand, ...(v.drawn !== null ? [v.drawn] : [])];
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const next = focus < 0 ? (e.key === 'ArrowLeft' ? tiles.length - 1 : 0) : (focus + (e.key === 'ArrowLeft' ? -1 : 1) + tiles.length) % tiles.length;
        setFocus(next);
        const t = tiles[next]!;
        const stage = stageRef.value;
        const anchor = stage?.anchorOfTile(t);
        s.setHover(anchor ? { tile: t, x: anchor.x, y: anchor.y, own: true } : null);
        stage?.focusTile(t);
      } else if (e.key === 'Enter' && focus >= 0 && tiles[focus] !== undefined) {
        e.preventDefault();
        s.clickTile(tiles[focus]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s, focus, menu]);
  useEffect(() => setFocus(-1), [o]);

  if (!s) return null;
  const room = roomById(settings.value.room);
  const leaveToTitle = () => {
    if (s.tutorial) {
      leaveLesson();
      return;
    }
    const isOnline = s.transport.kind === 'online';
    s.close();
    session.value = null;
    if (s.transport.kind === 'local') clearSave();
    go(isOnline ? 'online' : 'title');
  };
  const local = s.transport instanceof LocalMatch ? s.transport : null;
  const rematch =
    local && view
      ? () => {
          const seats = s.seats.value;
          const opponents = seats.slice(1).map((x) => x.persona ?? 'owl');
          s.close();
          const m = LocalMatch.start({ config: view.config, me: { name: settings.value.name || 'You', avatar: settings.value.avatar }, opponents, level: local.level, speed: settings.value.speed });
          session.value = new GameSession(m, [
            { name: 'You', avatar: settings.value.avatar, kind: 'human', connected: true, you: true },
            ...opponents.map((p) => ({ name: persona(p).name, avatar: p, kind: 'bot' as const, persona: p, connected: true })),
          ]);
        }
      : undefined;

  return (
    <div class="game-screen" style={{ '--tile-back': Stage.tileThemes()[settings.value.tiles]?.back }}>
      <div class="backdrop" style={{ backgroundImage: `url(${ROOM_ART[room.id]})`, '--brightness': room.backdrop.brightness, '--shade': room.backdrop.shade, '--depth': room.backdrop.depth }} />
      <div class="stage-host" ref={host} />
      {view ? (
        <div class="hud">
          <TopBar view={view} onMenu={() => setMenu(!menu)} />
          <DoraCard view={view} />
          {getVariant(view.variant).card ? <GardenCard view={view} /> : null}
          <Plates s={s} view={view} />
          <Prompts s={s} view={view} />
          <ActionBar s={s} view={view} menuOpen={menu} />
          <Autos s={s} view={view} menuOpen={menu} />
          {s.tutorial || settings.value.coach ? <Coach s={s} /> : null}
          <TileTip s={s} view={view} />
          <Stamps s={s} view={view} />
          <Notices s={s} view={view} />
          <ResultOverlay s={s} view={view} />
          <GameOver s={s} view={view} onLeave={leaveToTitle} onRematch={rematch} />
          {menu ? <Menu s={s} onClose={() => setMenu(false)} /> : null}
          {s.connection.value !== 'ok' ? <div class="banner plaque">Reconnecting to the table…</div> : null}
        </div>
      ) : (
        <div class="loading">Setting the table…</div>
      )}
      <div class="sr-only" aria-live="polite">
        {s.announcement.value}
      </div>
      {view && o?.kind === 'turn' ? (
        <div class="sr-only" aria-live="polite">
          Your turn. Use the left and right arrow keys to choose a tile and Enter to discard it.
          {view.drawn !== null ? ` You drew ${tileWords(view.drawn, view)}.` : ''}
        </div>
      ) : null}
    </div>
  );
}
