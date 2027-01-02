/**
 * Practice coach: during an ordinary game, suggests what the strongest house player would do and
 * explains why in a sentence. The move comes from the AI; the explanation from the same public
 * facts a player can see (what the hand needs, what is still unseen, who is threatening to win).
 */
import { explain, openWaits, persona, seenCounts, type Explanation, type PlanInfo, type Threat } from '@mahjong/ai';
import { countIds, getVariant, kindOf, previewWin, tileToString, type PlayerView, type Seat, type Suit, type TileId, type VariantId } from '@mahjong/engine';
import { discardField, discardHint, distanceWords, finalDiscardNote, readyDrawWords, waysNote, winningLeft, type DiscardField, type DiscardHint } from '../state/hints.ts';
import { both, clauses, label, pack, para, patternName, t, tr, type MessageKey } from '../i18n/index.ts';
import { GUIDES } from '../rules/content.ts';
import { kindNotation, suitName } from '../tiles/names.ts';
import { callWord } from '../state/words.ts';
import { americanAdvice } from './american.ts';

export interface Advice {
  /** What to do and why. [notation] renders tiles. */
  say: string;
  /** Tile to point at (a discard). */
  tile?: TileId;
  /** Button to point at (action type: 'pon', 'pass', 'tsumo', 'riichi'…). */
  action?: string;
  /** Tiles to distinguish one possible call from another, including red copies. */
  callTiles?: TileId[];
  exchange?: TileId[];
  count?: number;
  dingque?: Suit;
}

const kn = kindNotation;

/** Tiles side by side: "[2p] [5p]". */
const shown = (tiles: readonly string[]): string => tiles.join(pack() ? '' : ' ');
const waitsText = (waits: { kind: number }[]) => shown(waits.map((w) => kn(w.kind)));
const suitWord = (suit: number): string => suitName(suit).toLowerCase();

/** What a discard leaves when it does not leave the hand ready to win. */
function distanceText(h: DiscardHint | null): string {
  if (!h) return '';
  const progress = h.improving > 0
    ? para(t('That leaves you {distance}.', { distance: distanceWords(h.shanten) }), readyDrawWords(h.improving))
    : '';
  if (h.waits.length && h.ways === 'none') {
    // complete in shape, but the rules would not accept the win
    return para(t('That leaves the hand one tile from complete on {tiles}, but {reason}, so it still has to change.', { tiles: waitsText(h.waits), reason: noWinWords(h.reason) }), progress);
  }
  if (h.waits.length && h.shanten > 0) return para(t('Every winning copy is already in view.'), progress);
  return progress;
}

/** "you are ready, waiting on ▢ ▢ (5 unseen)", with whatever limits the win. */
function readyClause(h: DiscardHint, field: DiscardField | null): string {
  const left = winningLeft(h);
  if (h.anyTile) return t('any tile you draw will win ({count} unseen).', { count: left });
  const live = h.waits.filter((w) => w.left && (w.ron || w.tsumo));
  const onlyDraw = live.filter((w) => !w.ron);
  const onlyDiscard = live.filter((w) => !w.tsumo);
  const note = h.ways === 'some'
    ? para(
        onlyDraw.length > 0 && t('You must draw {tiles} yourself.', { tiles: waitsText(onlyDraw) }),
        onlyDiscard.length > 0 && t('You can win on {tiles} only from a discard.', { tiles: waitsText(onlyDiscard) }),
      )
    : waysNote(h);
  // only worth saying when another discard would also be ready, and none of them does better
  const best = field && field.readyChoices > 1 && (field.winning ?? 0) <= left && t('No other discard leaves more winning tiles.');
  return para(t('you are ready, waiting on {tiles} ({count} unseen).', { tiles: waitsText(live), count: left }), note || best);
}

/** Tie the eight-fan gate to a live wait. The preview reads the same proposed discard as the
 * wait card, so a fourth copy can qualify without assuming anything about hidden hands. */
function competitionTip(view: PlayerView, discard: TileId, h: DiscardHint): string {
  const wait = h.waits.find(w => w.left && (w.ron || w.tsumo));
  if (!wait) return '';
  const result = previewWin(view, {
    concealed: [...view.hand, ...(view.drawn === null ? [] : [view.drawn])].filter(x => x !== discard),
    kind: wait.kind, tsumo: !wait.ron, proposedDiscards: [kindOf(discard)],
  });
  if (!result?.valid) return '';
  const main = result.items.find(i => i.key !== 'flowers');
  const earns = { tile: kn(wait.kind), fan: result.summary.fan! };
  return para(
    wait.ron ? t('Taking {tile} earns {fan} fan before flowers.', earns) : t('Drawing {tile} earns {fan} fan before flowers.', earns),
    main && main.value >= 8 && t('{pattern} alone clears the minimum.', { pattern: patternName(main) }),
  );
}

/** Why a complete shape would not be a win, as a clause. */
function noWinWords(reason: string | undefined): string {
  // the other languages word the reasons so that they fit here
  if (pack()) return tr(reason ?? 'Not a legal win');
  switch (reason) {
    case 'No yaku':
      return 'it has no yaku';
    case 'Needs a flush, All Pungs or Seven Pairs':
      return 'it is not a flush, All Pungs or Seven Pairs';
    case 'Still holding tiles of the missing suit':
      return 'you still hold tiles of your missing suit';
    case 'Make a call first':
      return 'you have to chow or pung before you can win';
    case 'The pair must be 2s, 5s or 8s':
      return 'the pair has to be 2s, 5s or 8s';
    case 'Only one wild tile in an ordinary hand':
      return 'an ordinary hand can hold only one wild tile';
    case 'With a wild tile, any tile must win':
      return 'a hand with a wild tile wins here only when any tile would finish it';
    case 'Needs 8 fan before flowers':
      return 'you need eight fan before flowers';
    default:
      return reason ? `it ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : 'it would not be a legal win';
  }
}

const FLUSHES = ['Half Flush', 'Mixed One Suit', 'Full Flush', 'All One Suit', 'Pure One Suit'];
/** Plans that are a hand a player would know by name (the rest are "whatever wins"). */
const NAMED = [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs', 'Seven Pairs', 'Thirteen Orphans', 'Knitted hand', 'All 2-5-8', 'All Honors'];

/** The hand by the name it has in this ruleset's rule book. */
function planName(variant: VariantId, plan: string): string {
  const pattern = GUIDES[variant].scoring.flatMap((g) => g.items).find((i) => i.name === plan);
  return pattern ? patternName(pattern) : tr(plan);
}

/** Plain words for the hand the house player would aim for. */
function planWords(variant: VariantId, name: string, allowed: boolean[]): string {
  const plan = planName(variant, name);
  const suit = suitWord([0, 1, 2].find((s) => allowed[s * 9]) ?? 0);
  switch (name) {
    case 'Half Flush':
    case 'Mixed One Suit':
      return t('{plan} ({suit} and honors only)', { plan, suit });
    case 'Full Flush':
    case 'All One Suit':
    case 'Pure One Suit':
      return t('{plan} ({suit} only)', { plan, suit });
    case 'All Simples':
      return t('{plan} (only tiles 2 to 8)', { plan });
    case 'All 2-5-8':
      return t('{plan} (no other numbers, and no sets needed)', { plan });
    case 'All Honors':
      return t('{plan} (winds and dragons only, and no sets needed)', { plan });
    case 'Thirteen Orphans':
      return t('{plan} (every terminal and honor, plus one duplicate)', { plan });
    default:
      return plan;
  }
}

/**
 * Whether to speak of the hand as "the hand you're building". A named hand is only an idea until
 * the tiles are nearly there: said on the first turn, it sounds like a rule. Where the rules demand
 * one of a few hands, a flush is the plan from the start.
 */
function committed(plan: PlanInfo | null, x: Explanation): plan is PlanInfo {
  if (!plan || !NAMED.includes(plan.label)) return false;
  // a flush shows in the tiles held; pairs and pungs are a plan only once most of them are made
  return plan.shanten <= 2 || (!x.freeHand && FLUSHES.includes(plan.label));
}

const NUMBERS: readonly MessageKey[] = ['no', 'one', 'two', 'three', 'four', 'five'];

/** "Madame Fox has declared riichi", "General Tiger has three sets showing, all bamboo". */
function threatWords(view: PlayerView, threats: Threat[], nameOf: (s: Seat) => string): string {
  const riichi = threats.filter((x) => view.players[x.seat]!.riichi).map((x) => nameOf(x.seat));
  const parts: string[] = [];
  if (riichi.length) parts.push(riichi.length > 1 ? t('{names} have declared riichi', { names: both(riichi) }) : t('{name} has declared riichi', { name: riichi[0]! }));
  for (const { seat, flush } of threats) {
    const p = view.players[seat]!;
    if (p.riichi) continue;
    const open = p.melds.filter((m) => m.type !== 'ankan');
    const number = NUMBERS[open.length];
    const sets = { name: nameOf(seat), count: number ? label(number) : open.length };
    // sets in one suit and none in another is how a flush looks from across the table
    const honors = open.some((m) => kindOf(m.tiles[0]!) >= 27);
    parts.push(flush === null ? t('{name} has {count} sets showing', sets)
      : honors ? t('{name} has {count} sets showing, only {suit} and honors', { ...sets, suit: suitWord(flush) })
      : t('{name} has {count} sets showing, all {suit}', { ...sets, suit: suitWord(flush) }));
  }
  return clauses(parts);
}

/** Why safety outweighs the hand, by how far the hand is from ready. */
function riskWords(x: Explanation): string {
  const s = x.plan?.shanten ?? 9;
  if (s <= 0) return t('You can keep a winning wait.');
  if (s === 1) return t('Your hand is not ready yet, so the safer tile is the better trade.');
  return t('Your own hand is too far from ready to be worth the risk.');
}

/** How hard a single tile is to match, next to the other single tiles in the hand. */
function hardestSingle(c: number[], unseen: number[], k: number): 'only' | 'tied' | null {
  const others = c.flatMap((n, kind) => (n === 1 && kind !== k ? [unseen[kind] ?? 0] : []));
  if (!others.length) return null;
  const least = Math.min(...others);
  const mine = unseen[k] ?? 0;
  return mine < least ? 'only' : mine === least ? 'tied' : null;
}

/** Why discard this tile? The first fact that applies, said of "it". */
function discardReason(view: PlayerView, tile: TileId, x: Explanation, nameOf: (s: Seat) => string): string {
  const me = view.seat!;
  const k = kindOf(tile);
  const missing = view.players[me]!.missingSuit;
  if (missing !== null && missing !== undefined && k < 27 && Math.floor(k / 9) === missing) {
    return t('it is in your missing suit, and every one of those must go before you can win.');
  }
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((x) => x < 136);
  const c = countIds(held);
  const all = seenCounts(view).unseen;
  const unseen = all[k] ?? 0;
  const plan = x.plan;

  // safety first, when safety is what decided it
  const threats = x.threats.filter((p) => p.level >= 0.6);
  if (x.defensive && threats.length) {
    const who = threatWords(view, threats, nameOf);
    if (threats.every((p) => p.safe.has(k))) {
      const theirs = threats.every((p) => view.players[p.seat]!.discards.some((d) => kindOf(d.tile) === k));
      const why = !theirs ? t('They already discarded one or let one pass after declaring riichi, so they can’t win on it.')
        : threats.length > 1 ? t('They have each discarded one. Furiten prevents them from winning on it.')
        : t('They have discarded one. Furiten prevents them from winning on it.');
      return para(t('{who}.', { who }), why, riskWords(x));
    }
    if (k >= 27 && unseen === 0) return para(t('{who}, and every other copy of it is already in view, so it is all but certain to be safe.', { who }), riskWords(x));
    if (threats.every((p) => view.players[p.seat]!.missingSuit === Math.floor(k / 9))) {
      return para(t('{who}.', { who }), t('They can’t win on this tile because it’s in their missing suit.'));
    }
    return para(t('{who}.', { who }), t('This discard looks less risky.'), riskWords(x));
  }

  const copies = unseen === 0 ? t('no more copies are unseen') : t('only one more copy is unseen|{n} more copies are unseen', { n: unseen });
  if (committed(plan, x)) {
    if (!plan.allowed[k]) return t('it doesn’t fit the hand you’re building, {plan}.', { plan: planWords(view.variant, plan.label, plan.allowed) });
    if (plan.shape === 'orphans') return t('Thirteen Orphans needs one duplicate. Keep one of each terminal and honor.');
    if (plan.shape === 'knitted') return t('keep the spaced numbers for a knitted hand. Look for 147, 258 and 369 in three different suits.');
    if (plan.shape === 'pairs' && c[k]! >= 3 && !getVariant(view.variant).coreRules(view.config.opts).forms.sevenPairsAllowQuad)
      return t('Seven Pairs needs seven different pairs. The third copy is spare.');
    if ((plan.shape === 'pairs' || plan.shape === 'pungs') && c[k] === 1) {
      const rank = hardestSingle(c, all, k);
      const needs = plan.shape === 'pairs' ? t('Seven Pairs needs a partner for every tile') : t('{plan} needs matching tiles for every set and the pair', { plan: planName(view.variant, plan.label) });
      if (unseen === 0 && !view.wild) return t('{needs}, and this one has none left to find: every other copy is in view.', { needs });
      if (rank === 'only') return t('{needs}, and of your single tiles this is the hardest to match: {copies}.', { needs, copies });
      if (rank === 'tied') return t('{needs}, and none of your single tiles is harder to match: {copies}.', { needs, copies });
    }
  }
  if (plan?.shape !== 'pairs' && plan?.shape !== 'pungs') {
    if (view.wild && k >= 27 && c[k] === 1) return t('it is a lone honor, and can never be part of a run.');
    if (k >= 27 && c[k] === 1) {
      return unseen < 2
        ? t('it is a lone honor that can no longer become a set: {copies}.', { copies })
        : t('it is a lone honor, and becomes a set only if two more turn up.');
    }
    if (k < 27 && c[k] === 1) {
      if (k < 9 && getVariant(view.variant).coreRules(view.config.opts).excludedKinds?.includes(1)) {
        return t('only 1 and 9 Characters are in play. This single cannot form a run.');
      }
      const n = k % 9;
      const near = [-2, -1, 1, 2].some((d) => n + d >= 0 && n + d <= 8 && (c[k + d] ?? 0) > 0);
      if (!near) return t('it has no neighbours to build a run with.');
      if (n === 0 || n === 8) return t('it is an end tile, which fits fewer runs than the tiles beside it.');
    }
  }
  return t('this keeps the strongest groups together.');
}

export function advise(view: PlayerView, nameOf: (s: Seat) => string): Advice | null {
  const o = view.options;
  if (!o || view.seat === null || o.kind === 'continue') return null;
  if (getVariant(view.variant).card) return americanAdvice(view);
  let x: Explanation;
  try {
    x = explain(view, persona('owl'), () => 0.5);
  } catch {
    return null;
  }
  const a = x.action;
  const v = view.variant;
  const rules = getVariant(v).coreRules(view.config.opts);
  const tn = (id: TileId) => `[${tileToString(id, rules.redFives)}]`;
  switch (a.type) {
    case 'kita':
      if (rules.soloKongs) {
        const red = kindOf(a.tile) !== view.wild?.kind;
        return {
          say: red
            ? t('Lay the Red Dragon {tile} down as a kong. You can’t win while you hold it. On the table it is a double, and you draw a replacement.', { tile: tn(a.tile) })
            : t('Lay the wild {tile} down as a kong. It gives up a tile that fits anywhere for two doubles and another draw.', { tile: tn(a.tile) }),
          action: 'kita', callTiles: [a.tile],
        };
      }
      return { say: t('Set North [4z] aside with Kita. You draw a replacement and gain a bonus if you win. You still need a yaku.'), action: 'kita', callTiles: [a.tile] };
    case 'tsumo':
      return { say: t('Your hand is complete. Press the {button} button to win.', { button: callWord(v, 'tsumo') }), action: 'tsumo' };
    case 'ron':
      return { say: t('That tile completes your hand. Press the {button} button to win with it.', { button: callWord(v, 'ron') }), action: 'ron' };
    case 'kyuushu':
      return { say: t('You hold at least nine different terminals and honors. You may call the hand off and redeal.'), action: 'kyuushu' };
    case 'ankan':
    case 'kakan':
    case 'minkan':
    {
      const kong = callWord(v, 'kan').toLowerCase();
      const closed = view.players[view.seat]!.melds.every((m) => m.type === 'ankan');
      const callTiles = a.type === 'ankan'
        ? view.hand.concat(view.drawn === null ? [] : [view.drawn]).filter((x) => kindOf(x) === a.kind)
        : a.type === 'kakan' ? [a.tile] : [];
      const draw = rules.kanDora ? t('You draw a replacement tile and a new dora indicator is turned over.') : t('You draw a replacement tile.');
      // where a ruleset pays for kongs on the spot, that is the best reason to make one
      const pays = getVariant(v).kanTransfers && t('At this table a kong is paid for at once.');
      const selfDrawOnly = getVariant(v).coreRules(view.config.opts).noDiscardWins;
      const safe = view.config.opts['robKong'] === false || (selfDrawOnly && !view.config.opts['robKong']);
      const say = a.type === 'ankan'
        ? para(t('Declare a concealed {kong} of {tile}.', { kong, tile: kn(a.kind) }), closed && !view.players[view.seat]!.reveal && t('Your hand stays closed.'), draw, pays)
        : a.type === 'kakan'
          ? para(
              t('Add {tile} to your {pung} to make a {kong}.', { tile: tn(a.tile), pung: callWord(v, 'pon').toLowerCase(), kong }),
              safe ? draw
                : rules.kanDora ? t('If nobody robs it, you draw a replacement tile and a new dora indicator is turned over.')
                : t('If nobody robs it, you draw a replacement tile.'),
              pays,
            )
          : para(
              rules.kanDora ? t('Take it for a {kong}. Four of a kind count as one set, and you draw a replacement tile and a new dora indicator is turned over.', { kong })
                : t('Take it for a {kong}. Four of a kind count as one set, and you draw a replacement tile.', { kong }),
              pays,
            );
      return { say, action: a.type, callTiles };
    }
    case 'pon':
    case 'chi': {
      const word = callWord(v, a.type);
      const plan = x.plan;
      // name the aim only when a called set can serve it: never Seven Pairs, never a closed hand
      const aims = a.type === 'pon' ? [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs'] : [...FLUSHES, 'All Simples'];
      const toward = committed(plan, x) && aims.includes(plan.label) ? planWords(v, plan.label, plan.allowed) : null;
      const closer = plan && x.before && plan.shanten < x.before.shanten;
      const aim = plan?.shape === 'knitted' ? t('You can call one set alongside the nine concealed tiles of a Knitted Straight.')
        : toward ? t('This helps you build {plan}.', { plan: toward })
        : closer ? t('You can finish a set and get closer to winning.')
        : t('You can complete this set now and discard a spare tile.');
      return { say: para(t('{call} with {tiles}.', { call: word, tiles: shown(a.tiles.map(tn)) }), aim), action: a.type, callTiles: a.tiles };
    }
    case 'pass': {
      if (o.kind !== 'claim') return null;
      const can = o.ron || o.pon.length || o.chi.length || o.minkan;
      if (!can) return null;
      const threats = x.threats.filter((p) => p.level >= 0.6);
      const closed = view.players[view.seat]!.melds.every((m) => m.type === 'ankan');
      const closer = x.plan && x.before && x.plan.shanten < x.before.shanten;
      let why: string;
      if (x.defensive && threats.length) why = t('{who}, so keep more tiles to choose from for defense', { who: threatWords(view, threats, nameOf) });
      else if (x.before?.shanten === 0) why = t('keep your current winning wait');
      else if (x.before?.shape === 'pairs' || x.before?.shape === 'orphans') why = t('calling would rule out {plan}', { plan: planName(v, x.before.label) });
      else if (!closer) why = t('the call doesn’t bring your best plan any closer');
      else if (rules.riichi && closed && view.wall.remaining > view.players.length && view.players[view.seat]!.points >= rules.riichiCost) why = t('keeping your hand closed preserves the option of riichi');
      else if (x.before && committed(x.before, x)) why = t('keep your options open for {plan}', { plan: planWords(v, x.before.label, x.before.allowed) });
      else if (closed) why = t('keep your hand concealed for now');
      else why = t('keep your options open for other groups');
      return { say: t('Let {tile} go: {why}.', { tile: tn(o.tile), why }), action: 'pass' };
    }
    case 'discard': {
      if (o.kind === 'turn' && o.tsumo) {
        const now = previewWin(view, { concealed: view.hand, kind: kindOf(view.drawn!), tsumo: true });
        const float = kindOf(a.tile) === view.wild?.kind;
        return {
          say: para(
            now ? t('You could win now with {title}.', { title: tr(now.title) }) : t('You could win now.'),
            t('Or discard {tile}: any tile you draw next will win, and for more.', { tile: tn(a.tile) }),
            float ? t('The wild tile you throw is another double.') : t('The any-tile wait is a double.'),
            t('The risk is that somebody else wins first.'),
          ),
          tile: a.tile,
        };
      }
      const final = finalDiscardNote(view, a.tile);
      const plainly = t('Discard {tile}.', { tile: tn(a.tile) });
      if (final) return { say: para(plainly, final), tile: a.tile };
      const me = view.players[view.seat]!;
      if (a.riichi) {
        const h = discardHint(view, a.tile, { riichi: true });
        const plain = discardHint(view, a.tile);
        const field = discardField(view, { riichi: true });
        const gives = h?.doubleRiichi
          ? t('Declaring on your first discard before anyone calls earns Double Riichi, worth two han.')
          : h?.furiten
            ? ''
            : plain?.needsRiichi
              ? plain.ways === 'some'
                ? t('Riichi lets every wait win on a discard.')
                : t('Riichi gives the hand its yaku, so a discard can win too.')
              : t('Riichi adds a han and a chance at ura dora.');
        const ready = h?.shanten === 0 ? t('Then {ready}', { ready: readyClause(h, field) }) : distanceText(h);
        return { say: para(t('Declare riichi and discard {tile}.', { tile: tn(a.tile) }), ready, gives), tile: a.tile, action: 'riichi' };
      }
      if (a.reveal) {
        const h = discardHint(view, a.tile, { reveal: true });
        const ready = h?.shanten === 0 ? t('Then {ready}', { ready: readyClause(h, discardField(view, { reveal: true })) }) : distanceText(h);
        return { say: para(t('Reveal your hand and discard {tile}.', { tile: tn(a.tile) }), ready, t('Everything you win or lose this hand is doubled.')), tile: a.tile, action: 'reveal' };
      }
      // a hand laid open waits on tiles everybody can see
      const wanted = openWaits(view);
      const waiting = (ks: number[]) => both(view.players.filter((p) => p.seat !== view.seat && p.reveal?.waits.some((k) => ks.includes(k))).map((p) => nameOf(p.seat)));
      if (me.reveal && o.kind === 'turn' && o.discard.length === 1) {
        return { say: para(t('Your hand is revealed and locked: a tile that does not win goes straight back.'), plainly), tile: a.tile };
      }
      if (wanted.has(kindOf(a.tile))) {
        return { say: para(plainly, t('{names} can win on it, but every other tile you may throw is just as dangerous.', { names: waiting([kindOf(a.tile)]) })), tile: a.tile };
      }
      const held = [...new Set([...view.hand, ...(view.drawn === null ? [] : [view.drawn])].map(kindOf))].filter((k) => wanted.has(k)).sort((x, y) => x - y);
      const keep = held.length > 0 && t('Hold on to {tiles}: {names} revealed a hand that wants it.|Hold on to {tiles}: {names} revealed a hand that wants them.', { n: held.length, tiles: shown(held.map(kn)), names: waiting(held) });
      // after riichi the hand is locked: there is nothing to choose
      if (me.riichi && o.kind === 'turn' && o.discard.length === 1) {
        return { say: para(t('You have declared riichi, so your hand is locked: a tile that does not win goes straight back.'), plainly), tile: a.tile };
      }
      // while folding, the shape of the hand is beside the point
      const h = x.defensive ? null : discardHint(view, a.tile);
      const missing = me.missingSuit !== null && kindOf(a.tile) < 27 && Math.floor(kindOf(a.tile) / 9) === me.missingSuit;
      if (h?.shanten === 0 && !missing) {
        const then = (ready: string) => t('Discard {tile} and {ready}', { tile: tn(a.tile), ready });
        if (rules.forms.knitted) return { say: para(then(readyClause(h, null)), competitionTip(view, a.tile, h)), tile: a.tile };
        const closed = o.kind === 'turn' && !!o.reveal?.includes(a.tile) && t('Keep the hand closed for now. If you revealed it, the others would see what to hold on to.');
        return { say: para(then(readyClause(h, discardField(view))), keep || closed), tile: a.tile };
      }
      const reason = discardReason(view, a.tile, x, nameOf);
      const after = h?.shanten === 0 ? t('Then {ready}', { ready: readyClause(h, discardField(view)) }) : distanceText(h);
      // the Reveal button says another discard would be ready, so say why this one is not it
      const now = h && o.kind === 'turn' && o.reveal?.length ? discardField(view)?.winning : null;
      const wait = !!now && t('That should beat being ready now on a single unseen tile.|That should beat being ready now on at most {n} unseen tiles.', { n: now });
      return { say: para(t('Discard {tile}: {reason}', { tile: tn(a.tile), reason }), after, wait, keep), tile: a.tile };
    }
    case 'exchange': {
      const suit = suitWord(Math.floor(kindOf(a.tiles[0]!) / 9));
      return { say: t('Pass {tiles}. Of the suits you can pass, {suit} has the fewest tiles.', { tiles: shown(a.tiles.map(tn)), suit }), exchange: a.tiles };
    }
    case 'dingque': {
      const counts = [0, 1, 2].map((s) => view.hand.filter((x) => x < 108 && Math.floor(kindOf(x) / 9) === s).length);
      const suit = suitWord(a.suit);
      const n = counts[a.suit]!;
      return {
        dingque: a.suit,
        say: n === 0
          ? t('Give up {suit}. You’re already clear of that suit.', { suit })
          : t('Give up {suit}. You have one tile of that suit to discard first.|Give up {suit}. You have {n} tiles of that suit to discard first.', { suit, n }),
      };
    }
    default:
      return null;
  }
}
