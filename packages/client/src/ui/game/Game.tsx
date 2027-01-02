/** The playable table, its HUD and in-game menu. */
import { listed, pack, para, t, tr } from '../../i18n/index.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { getVariant, type PlayerView, type VariantId } from '@mahjong/engine';
import type { Framing, Side, Spots } from '../../scene/framing.ts';
import { playSeating } from '../../scene/framing.ts';
import { relSeat } from '../../scene/layout.ts';
import { Stage } from '../../scene/stage.ts';
import { atlas, go, online, returnTo, rulesPage, screen, session, settingsOpen } from '../../state/app.ts';
import { formatOf, matchFacts } from '../../state/match.ts';
import { sum, worth } from '../../state/money.ts';
import { settings, updateSettings } from '../../state/settings.ts';
import { type GameSession, tileWords } from '../../state/session.ts';
import { leaveSolo } from '../../state/solo.ts';
import { ROOM_ART } from '../art.ts';
import { roomById } from '../../scene/rooms.ts';
import { wildWord } from '../../state/words.ts';
import { kindName } from '../../tiles/names.ts';
import type { OnlineClient } from '../../net/online.ts';
import { Chat, useUnread } from '../Chat.tsx';
import { Icon } from '../icons.tsx';
import { leaveFriends, LeaveTable, leavingEndsIt } from '../Online.tsx';
import { borrowStage, stageRef } from '../stage.ts';
import { RichText, Tile } from '../Tile.tsx';
import { GardenCard } from './GardenCard.tsx';
import { People } from './People.tsx';
import { Plates, Waits } from './Plates.tsx';
import { Autos } from './Autos.tsx';
import { ActionBar, Prompts, TileTip } from './Actions.tsx';
import { ResultOverlay } from './Result.tsx';
import { Coach } from './Coach.tsx';
import { sound } from '../../audio/sfx.ts';
import { leaveLesson } from '../../tutorial/play.ts';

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
            {st.label !== st.glyph || st.detail || st.sum ? (
              <div class="label">
                {st.label === st.glyph ? null : st.label}
                {st.detail ? <b>{st.detail}</b> : null}
                {st.sum ? <b class="sum num">{st.sum}</b> : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** For someone who came to a table in the middle of a game. */
function Watching({ seats }: { seats: GameSession['seats']['value'] }) {
  return (
    <div class="watching plaque">
      <span>{t('You’re watching this match.')}</span>
      {seats.some((x) => x.kind === 'bot') ? <button class="btn small primary" onClick={() => go('online')}>{t('Take a seat')}</button> : null}
    </div>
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

/** Opens the talk of the table. */
function TalkButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const unread = useUnread(online.value, open);
  return (
    <button class="btn chat-btn talk-btn" aria-label={unread ? t('Chat, new messages') : t('Chat')} aria-expanded={open} onClick={onToggle}>
      <Icon name="chat" />
      <span>{t('Chat')}</span>
      {unread ? <span class="count" aria-hidden="true">{unread}</span> : null}
    </button>
  );
}

/** Who is looking on. Their names are at the table, where there is room for them. */
function Crowd({ c }: { c: OnlineClient }) {
  const names = (c.room.value?.spectators ?? []).filter((x) => !x.you).map((x) => x.name);
  if (!names.length) return null;
  const words = t('Watching: {names}', { names: listed(names) });
  return <span class="watchers plaque" role="img" aria-label={words} title={words}><Icon name="eye" /><span>{names.length === 1 ? names[0] : names.length}</span></span>;
}

function TopBar({ view, menu, onMenu, small, children }: { view: PlayerView; menu: boolean; onMenu: () => void; small: boolean; children: ComponentChildren }) {
  const { riichi, stakes = 1 } = getVariant(view.variant).coreRules(view.config.opts);
  return (
    <div class="topbar">
      <button class="btn icon-only menu-btn" aria-label={t('Menu')} aria-expanded={menu} onClick={onMenu}><Icon name="menu" /></button>
      <div class="round-card plaque">
        <b>{tr(view.handLabel)}</b>
        <span class="num">
          {small ? t('{count} left', { count: view.wall.remaining }) : t('{count} tiles left', { count: view.wall.remaining })}
          {stakes > 1 ? <span title={t('Every payment is multiplied by {stakes}', { stakes })}>{` · ${small ? `×${stakes}` : t('×{stakes} stakes', { stakes })}`}</span> : null}
          {riichi && view.honba > 0 ? <span title={t('Each honba adds {sum} to the next win', { sum: worth(view, (view.players.length - 1) * 100) })}>{` · ${t('{count} honba', { count: view.honba })}`}</span> : null}
          {riichi && view.pot > 0 ? <span title={t('Riichi deposits on the table go to the next winner')}>{` · ${t('{sum} in riichi sticks', { sum: sum(view, view.pot) })}`}</span> : null}
        </span>
      </div>
      {children}
    </div>
  );
}

/** The wild tile, and where it came from when one is turned over each hand. */
function WildCard({ variant, kind, indicator }: NonNullable<PlayerView['wild']> & { variant: VariantId }) {
  const word = pack() ? wildWord(variant) : 'Wild tile';
  return (
    <div class="dora-card wild-card plaque" role="group" aria-label={t('{wild}: {tile}', { wild: word, tile: kindName(kind) })}>
      <small>{word}</small>
      <span class="tiles">
        {indicator ? <><Tile id={indicator.tile} redFives={false} size={22} /><span class="next" aria-label={t('makes the next tile wild')}>→</span></> : null}
        <Tile kind={kind} size={28} hl />
      </span>
    </div>
  );
}

function DoraCard({ view }: { view: PlayerView }) {
  if (view.wild) return <WildCard variant={view.variant} {...view.wild} />;
  if (!view.doraIndicators.length) return null;
  const red = getVariant(view.variant).coreRules(view.config.opts).redFives;
  return (
    <div class="dora-card plaque" aria-label={t('Dora indicators')}>
      <small>{t('Dora indicators')}</small>
      <span class="tiles">
        {view.doraIndicators.map((id) => (
          <Tile key={id} id={id} redFives={red} size={28} />
        ))}
      </span>
    </div>
  );
}

function Menu({ s, onClose }: { s: GameSession; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const leave = () => {
    if (s.tutorial) {
      leaveLesson();
      return;
    }
    if (s.transport.kind === 'online') return leaveFriends();
    leaveSolo();
    go('title');
  };
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !sure && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sure]);
  const view = s.view.value;
  const format = view && formatOf(view.variant, view.config.opts);
  return (
    <div class="drawer plaque" role="menu">
      {view && !s.tutorial ? (
        <p class="drawer-note" role="presentation">
          <b>{t('{format} match, hand {number}', { format: format ? tr(format.name) : t('Custom'), number: view.handsPlayed + Number(!view.over) })}</b>
          {matchFacts(view.variant, view.config.opts).join(' · ')}
        </p>
      ) : null}
      <button class="btn quiet" role="menuitem" onClick={() => { onClose(); settingsOpen.value = true; }}>
        {t('Settings')}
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
        {view ? t('Rules of {ruleset}', { ruleset: tr(getVariant(view.variant).name) }) : t('Rule book')}
      </button>
      {s.transport.kind === 'online' ? (
        <button class="btn quiet" role="menuitem" onClick={() => go('online')}>{t('Table, players and invites')}</button>
      ) : null}
      <button class="btn quiet" role="menuitem" onClick={() => (s.transport.kind === 'online' && online.value && leavingEndsIt(online.value) ? setSure(true) : leave())}>
        {s.tutorial ? t('Leave the lesson') : s.transport.kind !== 'online' ? t('Save and leave') : online.value?.link.kind === 'table' ? t('End the table') : t('Leave the table')}
      </button>
      {sure ? <LeaveTable onYes={leave} onNo={() => setSure(false)} /> : null}
      {s.transport.kind === 'local' ? (
        <button class="btn quiet" role="menuitem" aria-pressed={settings.value.coach} onClick={() => {
          onClose();
          updateSettings({ coach: !settings.value.coach });
        }}>
          {settings.value.coach ? t('Turn the coach off') : t('Turn the coach on')}
        </button>
      ) : null}
    </div>
  );
}

/** How the table stands on the screen. */
interface Standing {
  framing: Framing;
  spots: Spots;
  w: number;
  h: number;
}

export function Game() {
  const s = session.value;
  const host = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [talk, setTalk] = useState(false);
  const [focus, setFocus] = useState(-1);
  const [at, setAt] = useState<Standing | null>(null);
  /** People sit down once the table stands still (ms). */
  const [after, setAfter] = useState(0);
  const coach = !!s?.tutorial || settings.value.coach;

  // the table, which may be standing there from the last screen
  const { quality } = settings.value, faces = atlas.value;
  useEffect(() => {
    if (!host.current || !faces || !s) return;
    const el = host.current;
    const lent = borrowStage(el, 'play', {
      onHover: (tile, anchor, own) => s.setHover(tile !== null && anchor ? { tile, x: anchor.x, y: anchor.y, own } : null),
      onClick: (tile) => s.clickTile(tile),
    }, { panel: 0, coach });
    if (!lent) return;
    let left = false;
    const { stage } = lent;
    const stand = () => setAt({ framing: stage.framing, spots: stage.spots(), w: el.clientWidth, h: el.clientHeight });
    stage.onFrame = stand;
    stand();
    setAfter(stage.arriving);
    const arrived = setTimeout(() => setAfter(0), stage.arriving);
    void lent.stage.ready.then(() => {
      if (!left) s.attach(lent.stage);
    });
    return () => {
      left = true;
      clearTimeout(arrived);
      s.detach();
      lent.release();
    };
  }, [s, quality, !faces]);
  useEffect(() => stageRef.value?.setBeside({ panel: 0, coach }), [coach, stageRef.value]);

  const view = s?.view.value ?? null;
  const o = s?.options.value ?? null;

  // a match ends where it was set up, with everybody around the table
  const over = view?.phase === 'gameEnd' && !s?.tutorial;
  useEffect(() => {
    if (!over || screen.value !== 'game') return;
    sound.play('end');
    go(s?.transport.kind === 'online' ? 'online' : 'setup');
  }, [over]);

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
        const tile = tiles[next]!;
        const stage = stageRef.value;
        const anchor = stage?.anchorOfTile(tile);
        s.setHover(anchor ? { tile, x: anchor.x, y: anchor.y, own: true } : null);
        stage?.focusTile(tile);
      } else if (e.key === 'Enter' && focus >= 0 && tiles[focus] !== undefined) {
        e.preventDefault();
        s.clickTile(tiles[focus]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s, focus, menu]);
  useEffect(() => setFocus(-1), [o]);
  useEffect(() => {
    if (!talk) return;
    // ahead of the game's own keys, where Escape passes on a call
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setTalk(false);
      document.querySelector<HTMLElement>('.talk-btn')?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [talk]);

  if (!s) return null;
  const room = roomById(settings.value.room);
  /** The connection to the other people at the table. */
  const friends = s.transport.kind === 'online' ? online.value : null;
  const seats = at?.framing.seats ?? 'wide';
  const small = seats === 'phone' || seats === 'side';
  const others = view?.players.map((p) => relSeat(view, p.seat)).filter((rel): rel is Side => rel !== 0) ?? [];
  const seating = at ? playSeating(at.framing, at.spots, at.w, at.h, others) : null;
  const px = (n: number) => `${Math.round(n)}px`;
  return (
    <div
      class="game-screen"
      data-seats={seats}
      style={{
        '--tile-back': Stage.tileThemes()[settings.value.tiles]?.back,
        ...(at && seating ? {
          // for the style sheet: the top of your hand from below, its left end, the room after it, the first pixel of the table, and where the cards at the sides begin
          '--hand': px(at.framing.rack?.height ?? at.h - at.spots.hand.y),
          '--hand-left': px(at.spots.hand.x),
          '--after-hand': px(at.framing.rack?.end ?? 0),
          '--table': px(small || seats === 'square' ? at.framing.inset.top : at.spots.far.y),
          '--cards': px(seating.cards),
          '--person': px(seating.box[3]?.size ?? 0),
          '--across': px(seating.box[2]?.size ?? 0),
        } : {}),
      }}
    >
      <div class="backdrop" style={{ backgroundImage: `url(${ROOM_ART[room.id]})`, '--brightness': room.backdrop.brightness, '--shade': room.backdrop.shade, '--depth': room.backdrop.depth }} />
      <div class="clear-of-edges">
        {view && seating ? <People s={s} view={view} box={seating.box} after={after} /> : null}
        <div class="stage-host" ref={host} />
        {view && seating ? (
          <div class={`hud${friends ? ' with-friends' : ''}`}>
            <TopBar view={view} menu={menu} small={small} onMenu={() => {
              setTalk(false);
              setMenu(!menu);
            }}>
              {friends ? <Crowd c={friends} /> : null}
              <DoraCard view={view} />
              {getVariant(view.variant).card ? <GardenCard view={view} /> : null}
            </TopBar>
            <Plates s={s} view={view} seats={seats} seen={(rel) => !!seating.box[rel as Side]} />
            <div class="near-hand">
              <Prompts s={s} view={view} />
              <ActionBar s={s} view={view} menuOpen={menu} />
              {seats === 'phone' ? <Waits s={s} view={view} /> : null}
              {friends && view.seat === null ? <Watching seats={s.seats.value} /> : null}
            </div>
            <div class="tools">
              <Autos s={s} view={view} menuOpen={menu || talk} />
              {friends ? <TalkButton open={talk} onToggle={() => {
                setMenu(false);
                setTalk(!talk);
              }} /> : null}
            </div>
            {coach ? <Coach s={s} /> : null}
            <TileTip s={s} view={view} />
            <Stamps s={s} view={view} />
            <Notices s={s} view={view} />
            <ResultOverlay s={s} view={view} />
            {menu ? <Menu s={s} onClose={() => setMenu(false)} /> : null}
            {friends && talk ? (
              <div class="drawer talk-drawer plaque" role="dialog" aria-label={t('Chat')}>
                <Chat c={friends} focus errors />
              </div>
            ) : null}
            {s.connection.value !== 'ok' ? <div class="banner plaque">{t('Reconnecting to the table…')}</div> : null}
          </div>
        ) : (
          <div class="loading">{t('Setting the table…')}</div>
        )}
      </div>
      <div class="sr-only" aria-live="polite">
        {s.announcement.value}
      </div>
      {view && o?.kind === 'turn' ? (
        <div class="sr-only" aria-live="polite">
          {para(
            t('Your turn. Use the left and right arrow keys to choose a tile and Enter to discard it.'),
            view.drawn !== null && t('You drew {tile}.', { tile: tileWords(view.drawn, view) }),
          )}
        </div>
      ) : null}
    </div>
  );
}
