/** The engine's current choices, exchange prompts and tile hints. */
import { useLayoutEffect, useRef } from 'preact/hooks';
import { screen, settingsOpen } from '../../state/app.ts';
import { decide, persona, seenCounts } from '@mahjong/ai';
import { getVariant, isRedId, kindOf, type Action, type ClaimOptions, type PlayerView, type TurnOptions } from '@mahjong/engine';
import type { GameSession } from '../../state/session.ts';
import { seatName, variantOf } from '../../state/session.ts';
import { SUIT_NAMES, tileInfo } from '../../tiles/names.ts';
import { CALL_GLYPH, callWord } from '../../state/words.ts';
import { declaration, discardField, discardHint, distanceWords, finalDiscardNote, readyDrawWords, waitLabel, waysNote, winningLeft } from '../../state/hints.ts';
import { settings } from '../../state/settings.ts';
import { Tile } from '../Tile.tsx';

interface ActionDef {
  key: string;
  glyph: string;
  label: string;
  tone: 'call' | 'win' | 'riichi' | 'pass';
  kbd?: string;
  tiles?: number[];
  pressed?: boolean;
  run: () => void;
}

function useRedFives(view: PlayerView): boolean {
  return getVariant(view.variant).coreRules(view.config.opts).redFives;
}

function turnActions(s: GameSession, view: PlayerView, o: TurnOptions): ActionDef[] {
  const v = view.variant;
  const out: ActionDef[] = [];
  if (o.tsumo) out.push({ key: 'tsumo', glyph: '自摸', label: callWord(v, 'tsumo'), tone: 'win', kbd: 'W', run: () => s.act({ type: 'tsumo' }) });
  if (o.riichi.length) {
    const on = s.riichiMode.value;
    out.push({ key: 'riichi', glyph: '立直', label: on ? 'Cancel riichi' : callWord(v, 'riichi'), tone: 'riichi', kbd: 'R', pressed: on, run: () => s.setRiichiMode(!on) });
  }
  if (o.reveal?.length) {
    const on = s.riichiMode.value;
    out.push({ key: 'reveal', glyph: CALL_GLYPH.reveal, label: on ? 'Keep closed' : callWord(v, 'reveal'), tone: 'riichi', kbd: 'R', pressed: on, run: () => s.setRiichiMode(!on) });
  }
  const mine = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  for (const k of o.ankan) {
    const tiles = mine.filter((t) => kindOf(t) === k).slice(0, 4);
    out.push({ key: `ankan-${k}`, glyph: '槓', label: `${callWord(v, 'kan')} (concealed)`, tone: 'call', kbd: 'K', tiles, run: () => s.act({ type: 'ankan', kind: k }) });
  }
  for (const t of o.kakan) {
    out.push({ key: `kakan-${t}`, glyph: '槓', label: `${callWord(v, 'kan')} (added)`, tone: 'call', kbd: 'K', tiles: [t], run: () => s.act({ type: 'kakan', tile: t }) });
  }
  const { soloKongs } = getVariant(v).coreRules(view.config.opts);
  if (soloKongs) {
    for (const tile of (o.kita ?? []).filter((t, i, all) => all.findIndex((u) => kindOf(u) === kindOf(t)) === i)) {
      out.push({ key: `kita-${tile}`, glyph: '槓', label: callWord(v, 'kan'), tone: 'call', kbd: 'K', tiles: [tile], run: () => s.act({ type: 'kita', tile }) });
    }
  } else if (o.kita?.length) {
    const tile = o.kita[0]!;
    out.push({ key: 'kita', glyph: '北', label: 'Kita', tone: 'call', kbd: 'B', tiles: [tile], run: () => s.act({ type: 'kita', tile }) });
  }
  for (const { tile, joker } of o.redeem ?? []) {
    const owner = view.players.find(p => p.melds.some(m => m.tiles.includes(joker)));
    const name = owner && owner.seat !== view.seat ? seatName(s, owner.seat) : 'Your set';
    out.push({ key: `redeem-${tile}-${joker}`, glyph: '', label: `Trade · ${name}`, tone: 'call', kbd: 'J', tiles: [tile, joker], run: () => s.act({ type: 'redeem', tile, joker }) });
  }
  if (o.kyuushu) out.push({ key: 'kyuushu', glyph: '流', label: 'Nine terminals', tone: 'pass', run: () => s.act({ type: 'kyuushu' }) });
  return out;
}

function claimActions(s: GameSession, view: PlayerView, o: ClaimOptions): ActionDef[] {
  const v = view.variant;
  const out: ActionDef[] = [];
  if (o.ron) out.push({ key: 'ron', glyph: getVariant(v).coreRules(view.config.opts).riichi ? '和' : '胡', label: callWord(v, 'ron'), tone: 'win', kbd: 'W', run: () => s.act({ type: 'ron' }) });
  o.expose?.forEach((tiles, i) => {
    const label = ['', '', 'Pung', 'Kong', 'Quint', 'Sextet'][tiles.length] ?? 'Expose';
    out.push({ key: `expose-${i}`, glyph: '', label, tone: 'call', kbd: 'P', tiles, run: () => s.act({ type: 'expose', tiles }) });
  });
  if (o.minkan) out.push({ key: 'minkan', glyph: '槓', label: callWord(v, 'kan'), tone: 'call', kbd: 'K', run: () => s.act({ type: 'minkan' }) });
  o.pon.forEach((pair, i) =>
    out.push({ key: `pon-${i}`, glyph: '碰', label: callWord(v, 'pon'), tone: 'call', kbd: 'P', tiles: o.pon.length > 1 ? pair : undefined, run: () => s.act({ type: 'pon', tiles: pair }) }),
  );
  o.chi.forEach((pair, i) => {
    const tiles = [...pair, o.tile].sort((a, b) => kindOf(a) - kindOf(b) || a - b);
    out.push({ key: `chi-${i}`, glyph: '吃', label: callWord(v, 'chi'), tone: 'call', kbd: 'C', tiles, run: () => s.act({ type: 'chi', tiles: pair }) });
  });
  // With a win on offer, passing takes a deliberate click: the key that waves calls by must not
  // wave a winning tile by as well.
  out.push({ key: 'pass', glyph: '', label: 'Pass', tone: 'pass', ...(o.ron ? {} : { kbd: 'Space' }), run: () => s.act({ type: 'pass' }) });
  return out;
}

export function ActionBar({ s, view, menuOpen }: { s: GameSession; view: PlayerView; menuOpen: boolean }) {
  const o = s.options.value;
  const redFives = useRedFives(view);
  let actions: ActionDef[] = [];
  if (o?.kind === 'turn') actions = turnActions(s, view, o);
  else if (o?.kind === 'claim') actions = claimActions(s, view, o);
  // a lesson offers only the move it teaches; the lesson or the coach points at the suggested one
  const typeOf = (a: ActionDef) => a.key.split('-')[0]!;
  const only = s.tutorial?.guide.value.actions;
  if (only) actions = actions.filter((a) => only.includes(typeOf(a)));
  const lessonPoints = s.tutorial?.guide.value.point === 'actions';
  const advice = s.advice.value;
  const pulse = (a: ActionDef) => {
    if (lessonPoints) return a.tone !== 'pass' || only?.includes('pass');
    if (!advice || typeOf(a) !== advice.action || ((advice.action === 'riichi' || advice.action === 'reveal') && s.riichiMode.value)) return false;
    // Several chows, red-five choices or kongs can share a verb. Point to exactly one.
    if (typeOf(a) === 'expose' && a.tiles?.length !== advice.callTiles?.length) return false;
    return !a.tiles || !advice.callTiles || advice.callTiles.every((t) => a.tiles!.includes(t));
  };
  // A shortcut belongs to one visible button. In practice, let the player follow
  // the coach with a key even when its recommended set comes second in the row.
  const shortcuts = new Map<string, ActionDef>();
  for (const a of actions) {
    if (!a.kbd) continue;
    const other = shortcuts.get(a.kbd);
    if (other && (!pulse(a) || pulse(other))) {
      delete a.kbd;
      continue;
    }
    if (other) delete other.kbd;
    shortcuts.set(a.kbd, a);
  }
  const canWin = actions.some((a) => a.tone === 'win');
  const kong = callWord(view.variant, 'kan').toLowerCase();

  // Update bindings in the same frame as the visible buttons.
  useLayoutEffect(() => {
    if (menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value) return;
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
      const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
      const a = shortcuts.get(key);
      if (a) {
        e.preventDefault();
        a.run();
      } else if (key === 'Escape' && o?.kind === 'claim' && !canWin && actions.some((x) => x.key === 'pass')) {
        e.preventDefault();
        s.act({ type: 'pass' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!actions.length) return null;
  return (
    <div class={`actions${actions.length > 3 ? ' many' : ''}`} role="toolbar" aria-label="Your options">
      {o?.kind === 'claim' ? (
        <div class={`claim-context plaque${canWin ? ' win' : ''}`}>
          <span>
            {o.source === 'discard' ? `${seatName(s, o.from)} discarded` : o.source === 'kita' ? `${seatName(s, o.from)} set aside` : `${seatName(s, o.from)} declared a ${kong} with`}
          </span>
          <Tile id={o.tile} redFives={redFives} size={26} />
          {canWin ? <strong>It completes your hand</strong> : null}
        </div>
      ) : canWin ? (
        <div class="claim-context plaque win">
          <strong>Your hand is complete</strong>
        </div>
      ) : null}
      {actions.map((a) => (
        <button key={a.key} class={`action ${a.tone}${pulse(a) ? ' suggested' : ''}`} aria-pressed={a.pressed} onClick={a.run} aria-keyshortcuts={a.kbd}>
          {a.glyph ? <span class="g" aria-hidden="true">{a.glyph}</span> : null}
          <span class="l">{a.label}</span>
          {a.tiles ? (
            <span class="tiles">
              {a.tiles.map((t) => (
                <Tile key={t} id={t} redFives={redFives} />
              ))}
            </span>
          ) : null}
          {a.kbd ? <kbd>{a.kbd}</kbd> : null}
        </button>
      ))}
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const SUITS = SUIT_NAMES.map((n, i) => ({ glyph: n.glyph, word: n.plural, kind: i * 9 + 4 }));

export function Prompts({ s, view }: { s: GameSession; view: PlayerView }) {
  const o = s.options.value;
  if (!o) {
    const me = view.seat;
    if (me !== null && (view.phase === 'exchange' || view.phase === 'dingque') && view.players[me]!.ready) {
      return (
        <div class="prompt plaque" role="status">
          <p>Waiting for the others to choose…</p>
        </div>
      );
    }
    return null;
  }
  if (o.kind === 'exchange') {
    const sel = [...s.selected.value];
    const suggest = () => {
      const lesson = s.tutorial?.guide.value.exchange;
      if (lesson) {
        s.selected.value = new Set(lesson);
        s.syncInteraction();
        return;
      }
      const a = decide(view, persona('owl'), Math.random);
      if (a.type === 'exchange') {
        s.selected.value = new Set(a.tiles);
        s.syncInteraction();
      }
    };
    const c = o.charleston;
    if (c) {
      const chosen = s.tutorial?.beat?.expect;
      const forced = chosen?.do === 'exchange' ? chosen.count : undefined;
      const vote = c.stage === 'vote';
      const offer = c.stage === 'offer';
      const courtesy = c.stage === 'courtesy';
      const direction = ['', 'right', 'across', 'left'][c.direction];
      const pick = (count: number) => s.act({ type: 'exchange', tiles: [], count });
      const blind = c.blind && o.count - sel.length;
      const title = vote ? 'Another Charleston?' : offer ? 'Offer a courtesy pass' :
        (courtesy ? 'Courtesy pass' : `Charleston ${c.round}`) + ' · Pass ' + direction;
      const detail = vote ? 'Only a unanimous yes starts the second round.' : offer ? 'Choose how many to swap across. The lower offer sets the count.' :
        c.blind ? 'Pick up to three. Forward the rest unseen. Keep all jokers.' :
        `Choose ${o.count} ${o.count === 1 ? 'tile' : 'tiles'} of any suit or kind. Keep all jokers.`;
      return (
        <div class="prompt plaque charleston" role="dialog" aria-label={title}>
          <h3>{title}</h3>
          <p>{detail}</p>
          <div class="row">
            {vote || offer ? Array.from({ length: o.count + 1 }, (_, count) =>
              <button key={count} disabled={forced !== undefined && forced !== count} class={`btn small ${s.advice.value?.count === count ? 'primary' : 'quiet'}`} onClick={() => pick(count)}>
                {vote ? (count ? 'Yes, continue' : 'Stop') : count === 0 ? 'None' : count}
              </button>) : <>
              <button class="btn small quiet" onClick={suggest}>Suggest</button>
              <button class="btn small primary" disabled={sel.length < (s.tutorial?.guide.value.exchange?.length ?? (o.count - (c.blind ?? 0)))} onClick={() => s.act({ type: 'exchange', tiles: sel })}>
                {blind ? `Pass ${sel.length} + ${blind} blind` : `Pass ${sel.length}/${o.count} ${direction}`}
              </button>
            </>}
          </div>
        </div>
      );
    }
    return (
      <div class="prompt plaque" role="dialog" aria-label="Exchange three tiles">
        <h3>Pass three tiles</h3>
        <p>Choose three tiles of one suit to pass to another player. The direction is decided by dice once everyone has chosen.</p>
        <div class="row">
          <button class="btn small quiet" onClick={suggest}>
            Suggest
          </button>
          <button class="btn small primary" disabled={sel.length !== 3} onClick={() => s.act({ type: 'exchange', tiles: sel })}>
            Pass {sel.length}/3 tiles
          </button>
        </div>
      </div>
    );
  }
  if (o.kind === 'dingque') {
    const lesson = s.tutorial?.guide.value.dingque ?? null;
    const suggested = lesson ?? s.advice.value?.dingque ?? o.suggested;
    return (
      <div class="prompt plaque" role="dialog" aria-label="Choose your missing suit">
        <h3>Choose a suit to give up</h3>
        <p>You must discard every tile of this suit before you can win.</p>
        <div class="row">
          {SUITS.map((x, i) => (
            <button
              key={i}
              class={`suit-btn${suggested === i ? ' suggested' : ''}`}
              disabled={lesson !== null && lesson !== i}
              onClick={() => s.act({ type: 'dingque', suit: i as 0 | 1 | 2 })}
            >
              <Tile kind={x.kind} />
              <span>{x.word}</span>
              {suggested === i ? <small style={{ color: 'var(--brass-hi)' }}>Suggested</small> : null}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (o.kind === 'turn' && s.riichiMode.value) {
    return (
      <div class="prompt plaque" role="status">
        <p>{declaration(o).how.reveal ? 'Choose the tile to discard as you reveal your hand.' : 'Choose the tile to discard with your riichi declaration.'}</p>
      </div>
    );
  }
  return null;
}

/** What a wild tile does here, and what Red Dragon does where it can only be laid down. */
function wildNote(view: PlayerView, kind: number): string | undefined {
  if (!view.wild) return undefined;
  const { soloKongs } = variantOf(view).coreRules(view.config.opts);
  if (kind === view.wild.kind) {
    return `Stands in for any tile in your hand. Nobody can call it${soloKongs ? '. Laid down as a kong, it is worth two doubles and another draw' : ''}.`;
  }
  return soloKongs && kind === 33 ? 'No winning hand can hold one. Lay it down as a kong for a double and another draw.' : undefined;
}

/** Hover card for a tile: what it is (the decoder) and, for your own tiles on your turn, what discarding it does. */
export function TileTip({ s, view }: { s: GameSession; view: PlayerView }) {
  const h = s.hover.value;
  const st = settings.value;
  const tip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el?.parentElement || !h) return;
    // Keep the measured card inside the HUD when hovering a tile near the edge of the table.
    const inset = el.offsetWidth / 2 + 8;
    const x = Math.max(inset, Math.min(h.x, el.parentElement.clientWidth - inset));
    el.style.left = `${x}px`;
    el.style.top = `${Math.max(el.offsetHeight + 20, Math.min(h.y, el.parentElement.clientHeight))}px`;
  });
  if (!h) return null;
  const o = s.options.value;
  const showName = st.tileNames;
  // while a lesson has a question open, working out what a discard leaves is the exercise
  const hints = st.hints && !s.tutorial?.guide.value.quiet;
  const turn = h.own && hints && o?.kind === 'turn';
  const declaring = turn && s.riichiMode.value ? declaration(o) : null;
  const allowed = turn ? declaring?.tiles ?? o.discard : [];
  const legal = turn && allowed.includes(h.tile);
  const final = legal ? finalDiscardNote(view, h.tile) : null;
  const hint = legal ? discardHint(view, h.tile, declaring?.how) : null;
  const note = hint ? waysNote(hint) : null;
  // every other discard on offer, to say how this one compares
  const field = hint ? discardField(view, declaring?.how) : null;
  const choices = new Set(allowed.map(kindOf)).size;
  const blocked = turn && !legal;
  // everybody can see a revealed hand, and what it waits on
  const wanted = turn ? view.players.filter((p) => p.seat !== view.seat && p.reveal?.waits.includes(kindOf(h.tile))).map((p) => seatName(s, p.seat)) : [];
  if (!showName && !hint && !blocked && !final && !wanted.length) return null;
  const rules = variantOf(view).coreRules(view.config.opts);
  const info = tileInfo(kindOf(h.tile), isRedId(h.tile, rules.redFives));
  const cardFlower = rules.cardHand && info.kind >= 34 && info.kind < 42;
  const noteForTile = cardFlower ? 'All flowers and seasons count as flowers on the card.' :
    rules.kita && info.kind === 30 ? 'Keep North in your hand or use Kita for a bonus and a replacement draw.' :
    wildNote(view, info.kind) ?? info.note;
  const context: string[] = [];
  if (view.wild?.kind === info.kind) context.push('Wild');
  if (!rules.cardHand && !view.wild && info.category === 'Wind') {
    const w = info.kind - 27;
    if (rules.honors && w === view.roundWind) context.push('Round wind');
    if (view.seat !== null && w === view.players[view.seat]!.wind) context.push('Your seat wind');
  }
  // how a tile in the discards got there: worth knowing when you read another player's hand
  const thrown = view.players.flatMap((p) => p.discards).find((d) => d.tile === h.tile && !d.claimed);
  const unseen = hints && (info.kind < 34 || rules.cardHand) ? seenCounts(view).unseen[cardFlower ? 34 : info.kind] ?? 0 : null;
  return (
    <div class="hint plaque tile-tip" ref={tip} style={{ top: `${h.y}px` }} role="tooltip">
      {showName ? (
        <div class="tip-name">
          <Tile id={h.tile} redFives={rules.redFives} size={32} />
          <span class="tip-native" lang="zh-Hant">{info.native}</span>
          <span class="tip-words">
            <strong>{info.name}</strong>
            <small>
              {info.category}
              {context.map((c) => (
                <span key={c} class="tip-tag">{c}</span>
              ))}
            </small>
          </span>
        </div>
      ) : null}
      {showName && noteForTile ? <small class="tip-note">{noteForTile}</small> : null}
      {showName && unseen !== null && !hint ? (
        <small class="muted num">{unseen === 0 ? 'Every copy is in view' : `${unseen} ${unseen === 1 ? 'copy' : 'copies'} unseen`}</small>
      ) : null}
      {showName && thrown ? <small class="muted">{thrown.tsumogiri ? 'Drawn and thrown straight back' : 'Discarded from the hand'}</small> : null}
      {blocked ? <span class="warn">{o.kita?.includes(h.tile) ? 'You can’t throw this tile. Lay it down with the Kong button.' : 'You can’t discard this tile now.'}</span> : null}
      {wanted.length ? <span class="warn">{wanted.join(' and ')} {wanted.length > 1 ? 'are' : 'is'} waiting on this tile.</span> : null}
      {final ? <span>{final}</span> : null}
      {hint ? (
        <div class="tip-hint">
          {hint.anyTile ? (
            <>
              <span>Discard it and any tile wins ({winningLeft(hint)} unseen)</span>
              {note ? <span class="warn">{note}</span> : null}
            </>
          ) : hint.waits.length ? (
            <>
              <span>
                {hint.ways === 'none' ? 'Discard it and the hand is one tile from complete, on' :
                  hint.shanten === 0 ? 'Discard it and you’re ready, waiting on' : 'Discard it and the hand waits on'}
              </span>
              <span class="tiles">
                {hint.waits.map((w) => (
                  <span key={w.kind} class={`wait${w.left && (w.ron || w.tsumo) ? '' : ' dead'}`}>
                    <Tile kind={w.kind} />
                    <small class="muted num">{waitLabel(hint, w)}</small>
                  </span>
                ))}
              </span>
              {note ? <span class="warn">{note}</span> : null}
            </>
          ) : <span>Discard it and you’ll be {distanceWords(hint.shanten)}</span>}
          {hint.improving > 0 ? (
            <small class="muted num">
              {hint.waits.length ? `${capital(distanceWords(hint.shanten))}. ` : ''}
              {readyDrawWords(hint.improving)}.
              {field?.shanten === 1 && choices > 1
                ? field.improving > hint.improving ? ` With another discard, that count is ${field.improving}.` : ' This is the highest count among your discards.'
                : ''}
            </small>
          ) : null}
          {field && field.shanten < hint.shanten && field.shanten < 2 ? (
            <small class="muted">Another discard leaves you {field.shanten === 0 ? 'ready' : distanceWords(field.shanten)}</small>
          ) : null}
          {hint.shanten === 0 && field && field.readyChoices > 1 && (field.winning ?? 0) > winningLeft(hint) ? (
            <small class="muted num">Another discard would wait on more tiles ({field.winning} unseen)</small>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export type { Action };
