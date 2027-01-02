/**
 * Practice coach: during an ordinary game, suggests what the strongest house player would do and
 * explains why in a sentence. The move comes from the AI; the explanation from the same public
 * facts a player can see (what the hand needs, what is still unseen, who is threatening to win).
 */
import { americanAdvice, explain, openWaits, persona, seenCounts, type Explanation, type PlanInfo, type Threat } from '@mahjong/ai';
import { countIds, getVariant, kindOf, previewWin, tileToString, type PlayerView, type Seat, type Suit, type TileId } from '@mahjong/engine';
import { discardField, discardHint, distanceWords, finalDiscardNote, readyDrawWords, waysNote, winningLeft, type DiscardField, type DiscardHint } from '../state/hints.ts';
import { kindNotation, SUIT_NAMES } from '../tiles/names.ts';
import { callWord } from '../state/words.ts';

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

const waitsText = (waits: { kind: number }[]) => waits.map((w) => kn(w.kind)).join(' ');

/** What a discard leaves when it does not leave the hand ready to win. */
function distanceText(h: DiscardHint | null): string {
  if (!h) return '';
  const progress = h.improving > 0
    ? ` That leaves you ${distanceWords(h.shanten)}. ${readyDrawWords(h.improving)}.`
    : '';
  if (h.waits.length && h.ways === 'none') {
    // complete in shape, but the rules would not accept the win
    return ` That leaves the hand one tile from complete on ${waitsText(h.waits)}, but ${noWinWords(h.reason)}, so it still has to change.${progress}`;
  }
  if (h.waits.length && h.shanten > 0) return ` Every winning copy is already in view.${progress}`;
  return progress;
}

/** "you are ready, waiting on ▢ ▢ (5 unseen)", with whatever limits the win. */
function readyClause(h: DiscardHint, field: DiscardField | null): string {
  const left = winningLeft(h);
  if (h.anyTile) return `any tile you draw will win (${left} unseen).`;
  const live = h.waits.filter((w) => w.left && (w.ron || w.tsumo));
  const onlyDraw = live.filter((w) => !w.ron);
  const onlyDiscard = live.filter((w) => !w.tsumo);
  const note = h.ways === 'some'
    ? [
        onlyDraw.length ? `You must draw ${waitsText(onlyDraw)} yourself.` : '',
        onlyDiscard.length ? `You can win on ${waitsText(onlyDiscard)} only from a discard.` : '',
      ].filter(Boolean).join(' ')
    : waysNote(h);
  // only worth saying when another discard would also be ready, and none of them does better
  const best = field && field.readyChoices > 1 && (field.winning ?? 0) <= left ? ' No other discard leaves more winning tiles.' : '';
  return `you are ready, waiting on ${waitsText(live)} (${left} unseen).${note ? ` ${note}` : best}`;
}

/** Tie the eight-fan gate to a live wait. The preview reads the same proposed discard as the
 * wait card, so a fourth copy can qualify without assuming anything about hidden hands. */
function competitionTip(view: PlayerView, discard: TileId, h: DiscardHint): string {
  const wait = h.waits.find(w => w.left && (w.ron || w.tsumo));
  if (!wait) return '';
  const result = previewWin(view, {
    concealed: [...view.hand, ...(view.drawn === null ? [] : [view.drawn])].filter(t => t !== discard),
    kind: wait.kind, tsumo: !wait.ron, proposedDiscards: [kindOf(discard)],
  });
  if (!result?.valid) return '';
  const main = result.items.find(i => i.key !== 'flowers');
  const finish = wait.ron ? 'Taking' : 'Drawing';
  const pattern = main && main.value >= 8 ? ` ${main.name} alone clears the minimum.` : '';
  return ` ${finish} ${kn(wait.kind)} earns ${result.summary.fan} fan before flowers.${pattern}`;
}

/** Why a complete shape would not be a win, as a clause. */
function noWinWords(reason: string | undefined): string {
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

/** Plain words for the hand the house player would aim for. */
function planWords(label: string, allowed: boolean[]): string {
  const suit = [0, 1, 2].find((s) => allowed[s * 9]);
  const name = suit === undefined ? '' : SUIT_NAMES[suit]!.plural.toLowerCase();
  switch (label) {
    case 'Half Flush':
    case 'Mixed One Suit':
      return `${label} (${name} and honors only)`;
    case 'Full Flush':
    case 'All One Suit':
    case 'Pure One Suit':
      return `${label} (${name} only)`;
    case 'All Simples':
      return `${label} (only tiles 2 to 8)`;
    case 'All 2-5-8':
      return `${label} (no other numbers, and no sets needed)`;
    case 'All Honors':
      return `${label} (winds and dragons only, and no sets needed)`;
    case 'Thirteen Orphans':
      return `${label} (every terminal and honor, plus one duplicate)`;
    default:
      return label;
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

const list = (parts: string[]) => (parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** "Madame Fox has declared riichi", "General Tiger has three sets showing, all bamboo". */
function threatWords(view: PlayerView, threats: Threat[], nameOf: (s: Seat) => string): string {
  const number = ['no', 'one', 'two', 'three', 'four', 'five'];
  const riichi = threats.filter((t) => view.players[t.seat]!.riichi).map((t) => nameOf(t.seat));
  const parts: string[] = [];
  if (riichi.length) parts.push(`${list(riichi)} ${riichi.length > 1 ? 'have' : 'has'} declared riichi`);
  for (const t of threats) {
    const p = view.players[t.seat]!;
    if (p.riichi) continue;
    const open = p.melds.filter((m) => m.type !== 'ankan');
    const n = number[open.length] ?? `${open.length}`;
    // sets in one suit and none in another is how a flush looks from across the table
    const honors = open.some((m) => kindOf(m.tiles[0]!) >= 27);
    const flush = t.flush !== null ? `, ${honors ? 'only' : 'all'} ${SUIT_NAMES[t.flush]!.plural.toLowerCase()}${honors ? ' and honors' : ''}` : '';
    parts.push(`${nameOf(t.seat)} has ${n} sets showing${flush}`);
  }
  return list(parts);
}

/** Why safety outweighs the hand, by how far the hand is from ready. */
function riskWords(x: Explanation): string {
  const s = x.plan?.shanten ?? 9;
  if (s <= 0) return 'You can keep a winning wait.';
  if (s === 1) return 'Your hand is not ready yet, so the safer tile is the better trade.';
  return 'Your own hand is too far from ready to be worth the risk.';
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
    return `it is in your missing suit, and every one of those must go before you can win.`;
  }
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const c = countIds(held);
  const all = seenCounts(view).unseen;
  const unseen = all[k] ?? 0;
  const plan = x.plan;

  // safety first, when safety is what decided it
  const threats = x.threats.filter((t) => t.level >= 0.6);
  if (x.defensive && threats.length) {
    const who = threatWords(view, threats, nameOf);
    if (threats.every((t) => t.safe.has(k))) {
      const theirs = threats.every((t) => view.players[t.seat]!.discards.some((d) => kindOf(d.tile) === k));
      const many = threats.length > 1;
      const why = theirs
        ? `${many ? 'They have each' : 'They have'} discarded one. Furiten prevents them from winning on it.`
        : 'They already discarded one or let one pass after declaring riichi, so they can’t win on it.';
      return `${who}. ${why} ${riskWords(x)}`;
    }
    if (k >= 27 && unseen === 0) return `${who}, and every other copy of it is already in view, so it is all but certain to be safe. ${riskWords(x)}`;
    if (threats.every((t) => view.players[t.seat]!.missingSuit === Math.floor(k / 9))) {
      return `${who}. They can’t win on this tile because it’s in their missing suit.`;
    }
    return `${who}. This discard looks less risky. ${riskWords(x)}`;
  }

  const copies = unseen === 0 ? 'no more copies are' : unseen === 1 ? 'only one more copy is' : `${unseen} more copies are`;
  if (committed(plan, x)) {
    if (!plan.allowed[k]) return `it doesn’t fit the hand you’re building, ${planWords(plan.label, plan.allowed)}.`;
    if (plan.shape === 'orphans') return 'Thirteen Orphans needs one duplicate. Keep one of each terminal and honor.';
    if (plan.shape === 'knitted') return 'keep the spaced numbers for a knitted hand. Look for 147, 258 and 369 in three different suits.';
    if (plan.shape === 'pairs' && c[k]! >= 3 && !getVariant(view.variant).coreRules(view.config.opts).forms.sevenPairsAllowQuad)
      return 'Seven Pairs needs seven different pairs. The third copy is spare.';
    if ((plan.shape === 'pairs' || plan.shape === 'pungs') && c[k] === 1) {
      const rank = hardestSingle(c, all, k);
      const needs = plan.shape === 'pairs' ? 'Seven Pairs needs a partner for every tile' : `${plan.label} needs matching tiles for every set and the pair`;
      if (unseen === 0 && !view.wild) return `${needs}, and this one has none left to find: every other copy is in view.`;
      if (rank === 'only') return `${needs}, and of your single tiles this is the hardest to match: ${copies} unseen.`;
      if (rank === 'tied') return `${needs}, and none of your single tiles is harder to match: ${copies} unseen.`;
    }
  }
  if (plan?.shape !== 'pairs' && plan?.shape !== 'pungs') {
    if (view.wild && k >= 27 && c[k] === 1) return 'it is a lone honor, and can never be part of a run.';
    if (k >= 27 && c[k] === 1) {
      return unseen < 2
        ? `it is a lone honor that can no longer become a set: ${copies} unseen.`
        : `it is a lone honor, and becomes a set only if two more turn up.`;
    }
    if (k < 27 && c[k] === 1) {
      if (k < 9 && getVariant(view.variant).coreRules(view.config.opts).excludedKinds?.includes(1)) {
        return 'only 1 and 9 Characters are in play. This single cannot form a run.';
      }
      const n = k % 9;
      const near = [-2, -1, 1, 2].some((d) => n + d >= 0 && n + d <= 8 && (c[k + d] ?? 0) > 0);
      if (!near) return `it has no neighbours to build a run with.`;
      if (n === 0 || n === 8) return `it is an end tile, which fits fewer runs than the tiles beside it.`;
    }
  }
  return 'this keeps the strongest groups together.';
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
  const tn = (t: TileId) => `[${tileToString(t, rules.redFives)}]`;
  switch (a.type) {
    case 'kita':
      if (rules.soloKongs) {
        const red = kindOf(a.tile) !== view.wild?.kind;
        return {
          say: red
            ? `Lay the Red Dragon ${tn(a.tile)} down as a kong. You can’t win while you hold it. On the table it is a double, and you draw a replacement.`
            : `Lay the wild ${tn(a.tile)} down as a kong. It gives up a tile that fits anywhere for two doubles and another draw.`,
          action: 'kita', callTiles: [a.tile],
        };
      }
      return { say: 'Set North [4z] aside with Kita. You draw a replacement and gain a bonus if you win. You still need a yaku.', action: 'kita', callTiles: [a.tile] };
    case 'tsumo':
      return { say: `Your hand is complete. Press the ${callWord(v, 'tsumo')} button to win.`, action: 'tsumo' };
    case 'ron':
      return { say: `That tile completes your hand. Press the ${callWord(v, 'ron')} button to win with it.`, action: 'ron' };
    case 'kyuushu':
      return { say: 'You hold at least nine different terminals and honors. You may call the hand off and redeal.', action: 'kyuushu' };
    case 'ankan':
    case 'kakan':
    case 'minkan':
    {
      const kong = callWord(v, 'kan').toLowerCase();
      const closed = view.players[view.seat]!.melds.every((m) => m.type === 'ankan');
      const callTiles = a.type === 'ankan'
        ? view.hand.concat(view.drawn === null ? [] : [view.drawn]).filter((t) => kindOf(t) === a.kind)
        : a.type === 'kakan' ? [a.tile] : [];
      const dora = rules.kanDora ? ' and a new dora indicator is turned over' : '';
      // where a ruleset pays for kongs on the spot, that is the best reason to make one
      const pays = getVariant(v).kanTransfers ? ' At this table a kong is paid for at once.' : '';
      const selfDrawOnly = getVariant(v).coreRules(view.config.opts).noDiscardWins;
      const say =
        (a.type === 'ankan'
          ? `Declare a concealed ${kong} of ${kn(a.kind)}.${closed && !view.players[view.seat]!.reveal ? ' Your hand stays closed.' : ''} You draw a replacement tile${dora}.`
          : a.type === 'kakan'
            ? `Add ${tn(a.tile)} to your ${callWord(v, 'pon').toLowerCase()} to make a ${kong}. ${view.config.opts['robKong'] === false || (selfDrawOnly && !view.config.opts['robKong']) ? 'You' : 'If nobody robs it, you'} draw a replacement tile${dora}.`
            : `Take it for a ${kong}. Four of a kind count as one set, and you draw a replacement tile${dora}.`) + pays;
      return { say, action: a.type, callTiles };
    }
    case 'pon':
    case 'chi': {
      const word = callWord(v, a.type);
      const plan = x.plan;
      // name the aim only when a called set can serve it: never Seven Pairs, never a closed hand
      const aims = a.type === 'pon' ? [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs'] : [...FLUSHES, 'All Simples'];
      const toward = committed(plan, x) && aims.includes(plan.label) ? planWords(plan.label, plan.allowed) : null;
      const closer = plan && x.before && plan.shanten < x.before.shanten;
      const aim = plan?.shape === 'knitted' ? 'You can call one set alongside the nine concealed tiles of a Knitted Straight.'
        : toward ? `This helps you build ${toward}.`
        : closer ? 'You can finish a set and get closer to winning.'
        : 'You can complete this set now and discard a spare tile.';
      return { say: `${word} with ${a.tiles.map(tn).join(' ')}. ${aim}`, action: a.type, callTiles: a.tiles };
    }
    case 'pass': {
      if (o.kind !== 'claim') return null;
      const can = o.ron || o.pon.length || o.chi.length || o.minkan;
      if (!can) return null;
      const threats = x.threats.filter((t) => t.level >= 0.6);
      const closed = view.players[view.seat]!.melds.every((m) => m.type === 'ankan');
      const closer = x.plan && x.before && x.plan.shanten < x.before.shanten;
      let why: string;
      if (x.defensive && threats.length) why = `${threatWords(view, threats, nameOf)}, so keep more tiles to choose from for defense`;
      else if (x.before?.shanten === 0) why = 'keep your current winning wait';
      else if (x.before?.shape === 'pairs' || x.before?.shape === 'orphans') why = `calling would rule out ${x.before.label}`;
      else if (!closer) why = 'the call doesn’t bring your best plan any closer';
      else if (rules.riichi && closed && view.wall.remaining > view.players.length && view.players[view.seat]!.points >= rules.riichiCost) why = 'keeping your hand closed preserves the option of riichi';
      else if (x.before && committed(x.before, x)) why = `keep your options open for ${planWords(x.before.label, x.before.allowed)}`;
      else if (closed) why = 'keep your hand concealed for now';
      else why = 'keep your options open for other groups';
      return { say: `Let ${tn(o.tile)} go: ${why}.`, action: 'pass' };
    }
    case 'discard': {
      if (o.kind === 'turn' && o.tsumo) {
        const now = previewWin(view, { concealed: view.hand, kind: kindOf(view.drawn!), tsumo: true });
        const float = kindOf(a.tile) === view.wild?.kind;
        return {
          say: `You could win now${now ? ` with ${now.title}` : ''}. Or discard ${tn(a.tile)}: any tile you draw next will win, and for more. ${float ? 'The wild tile you throw is another double.' : 'The any-tile wait is a double.'} The risk is that somebody else wins first.`,
          tile: a.tile,
        };
      }
      const final = finalDiscardNote(view, a.tile);
      if (final) return { say: `Discard ${tn(a.tile)}. ${final}`, tile: a.tile };
      const me = view.players[view.seat]!;
      if (a.riichi) {
        const h = discardHint(view, a.tile, { riichi: true });
        const plain = discardHint(view, a.tile);
        const field = discardField(view, { riichi: true });
        const gives = h?.doubleRiichi
          ? ' Declaring on your first discard before anyone calls earns Double Riichi, worth two han.'
          : h?.furiten
            ? ''
            : plain?.needsRiichi
              ? plain.ways === 'some'
                ? ' Riichi lets every wait win on a discard.'
                : ' Riichi gives the hand its yaku, so a discard can win too.'
              : ' Riichi adds a han and a chance at ura dora.';
        const ready = h?.shanten === 0 ? ` Then ${readyClause(h, field)}` : distanceText(h);
        return { say: `Declare riichi and discard ${tn(a.tile)}.${ready}${gives}`, tile: a.tile, action: 'riichi' };
      }
      if (a.reveal) {
        const h = discardHint(view, a.tile, { reveal: true });
        const ready = h?.shanten === 0 ? ` Then ${readyClause(h, discardField(view, { reveal: true }))}` : distanceText(h);
        return { say: `Reveal your hand and discard ${tn(a.tile)}.${ready} Everything you win or lose this hand is doubled.`, tile: a.tile, action: 'reveal' };
      }
      // a hand laid open waits on tiles everybody can see
      const wanted = openWaits(view);
      const waiting = (ks: number[]) => list(view.players.filter((p) => p.seat !== view.seat && p.reveal?.waits.some((k) => ks.includes(k))).map((p) => nameOf(p.seat)));
      if (me.reveal && o.kind === 'turn' && o.discard.length === 1) {
        return { say: `Your hand is revealed and locked: a tile that does not win goes straight back. Discard ${tn(a.tile)}.`, tile: a.tile };
      }
      if (wanted.has(kindOf(a.tile))) {
        return { say: `Discard ${tn(a.tile)}. ${waiting([kindOf(a.tile)])} can win on it, but every other tile you may throw is just as dangerous.`, tile: a.tile };
      }
      const held = [...new Set([...view.hand, ...(view.drawn === null ? [] : [view.drawn])].map(kindOf))].filter((k) => wanted.has(k)).sort((x, y) => x - y);
      const keep = held.length ? ` Hold on to ${held.map(kn).join(' ')}: ${waiting(held)} revealed a hand that wants ${held.length > 1 ? 'them' : 'it'}.` : '';
      // after riichi the hand is locked: there is nothing to choose
      if (me.riichi && o.kind === 'turn' && o.discard.length === 1) {
        return { say: `You have declared riichi, so your hand is locked: a tile that does not win goes straight back. Discard ${tn(a.tile)}.`, tile: a.tile };
      }
      // while folding, the shape of the hand is beside the point
      const h = x.defensive ? null : discardHint(view, a.tile);
      const missing = me.missingSuit !== null && kindOf(a.tile) < 27 && Math.floor(kindOf(a.tile) / 9) === me.missingSuit;
      if (h?.shanten === 0 && !missing) {
        if (rules.forms.knitted) return { say: `Discard ${tn(a.tile)} and ${readyClause(h, null)}${competitionTip(view, a.tile, h)}`, tile: a.tile };
        const closed = o.kind === 'turn' && o.reveal?.includes(a.tile) ? ' Keep the hand closed for now. If you revealed it, the others would see what to hold on to.' : '';
        return { say: `Discard ${tn(a.tile)} and ${readyClause(h, discardField(view))}${keep || closed}`, tile: a.tile };
      }
      const reason = discardReason(view, a.tile, x, nameOf);
      const after = h?.shanten === 0 ? ` Then ${readyClause(h, discardField(view))}` : distanceText(h);
      // the Reveal button says another discard would be ready, so say why this one is not it
      const now = h && o.kind === 'turn' && o.reveal?.length ? discardField(view)?.winning : null;
      const wait = now ? ` That should beat being ready now on ${now > 1 ? `at most ${now} unseen tiles` : 'a single unseen tile'}.` : '';
      return { say: `Discard ${tn(a.tile)}: ${reason}${after}${wait}${keep}`, tile: a.tile };
    }
    case 'exchange': {
      const suit = SUIT_NAMES[Math.floor(kindOf(a.tiles[0]!) / 9)]!.plural.toLowerCase();
      return { say: `Pass ${a.tiles.map(tn).join(' ')}. Of the suits you can pass, ${suit} has the fewest tiles.`, exchange: a.tiles };
    }
    case 'dingque': {
      const counts = [0, 1, 2].map((s) => view.hand.filter((t) => t < 108 && Math.floor(kindOf(t) / 9) === s).length);
      const name = SUIT_NAMES[a.suit]!.plural.toLowerCase();
      const n = counts[a.suit]!;
      return {
        dingque: a.suit,
        say: n === 0
          ? `Give up ${name}. You’re already clear of that suit.`
          : `Give up ${name}. You have ${n === 1 ? 'one tile' : `${n} tiles`} of that suit to discard first.`,
      };
    }
    default:
      return null;
  }
}
