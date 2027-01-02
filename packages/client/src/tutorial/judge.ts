/**
 * How good a discard or a call is for building a hand, counted from tiles the player can see.
 * Lessons where the learner picks every move and the discard drill share this, and the sentences
 * it says, so they can never disagree. Distances and waits come from the engine's hand analysis.
 */
import { seenCounts } from '@mahjong/ai';
import { countIds, formsOf, kindOf, shanten, type Action, type HandForms, type Kind, type PlayerView } from '@mahjong/engine';
import { pack, para, t } from '../i18n/index.ts';
import { callWord } from '../state/words.ts';
import { kindNotation } from '../tiles/names.ts';

export interface DiscardRank {
  kind: Kind;
  /** Steps from ready after this discard; 0 is ready. */
  shanten: number;
  /** Kinds with an unseen copy that bring the hand a step closer, or complete it when ready. */
  helps: Kind[];
  /** Unseen copies of those kinds. */
  live: number;
}

export interface Verdict {
  ok: boolean;
  say: string;
}

/** The unseen tiles that bring a hand between turns one step closer. */
export function helping(c: number[], melds: number, forms: HandForms, unseen: readonly number[]): Omit<DiscardRank, 'kind'> {
  const now = shanten(c, melds, forms);
  const helps: Kind[] = [];
  let live = 0;
  for (let k = 0; k < 34; k++) {
    if (!unseen[k]) continue;
    c[k]!++;
    if (shanten(c, melds, forms) < now) {
      helps.push(k);
      live += unseen[k]!;
    }
    c[k]!--;
  }
  return { shanten: now, helps, live };
}

/** Every kind the hand could throw, best first: nearest to ready, then most tiles that help. */
export function rankDiscards(c: number[], melds: number, forms: HandForms, unseen: readonly number[], allowed?: ReadonlySet<Kind>): DiscardRank[] {
  const out: DiscardRank[] = [];
  for (let kind = 0; kind < 34; kind++) {
    if (!c[kind] || (allowed && !allowed.has(kind))) continue;
    c[kind]!--;
    out.push({ kind, ...helping(c, melds, forms, unseen) });
    c[kind]!++;
  }
  return out.sort((a, b) => a.shanten - b.shanten || b.live - a.live || a.kind - b.kind);
}

/** The discards nothing beats. */
export const bestOf = (ranks: readonly DiscardRank[]): DiscardRank[] =>
  ranks.filter((r) => r.shanten === ranks[0]!.shanten && r.live === ranks[0]!.live);

export const kinds = (ks: readonly Kind[]): string => ks.map(kindNotation).join(pack() ? '' : ' ');

/** What a discard leaves, in the same words everywhere. */
export function leaves(r: DiscardRank): string {
  const tile = kindNotation(r.kind);
  if (!r.live) return t('{tile} leaves nothing unseen that helps.', { tile });
  return r.shanten === 0
    ? t('{tile} leaves you ready on {waits}, {n} unseen tile.|{tile} leaves you ready on {waits}, {n} unseen tiles.', { tile, waits: kinds(r.helps), n: r.live })
    : t('{tile} leaves {n} unseen tile that helps.|{tile} leaves {n} unseen tiles that help.', { tile, n: r.live });
}

/** Is this discard as good as any, and how does it compare? */
export function judgeDiscard(ranks: readonly DiscardRank[], kind: Kind): Verdict {
  const best = bestOf(ranks);
  const mine = ranks.find((r) => r.kind === kind);
  const top = best[0]!;
  if (!mine) return { ok: false, say: t('You can’t discard that tile now.') };
  if (best.includes(mine)) {
    const others = best.filter((r) => r !== mine);
    return {
      ok: true,
      say: para(leaves(mine), others.length ? t('{tiles} would do just as well.', { tiles: kinds(others.map((r) => r.kind)) }) : t('No other discard leaves as many.')),
    };
  }
  if (mine.shanten > top.shanten) {
    return {
      ok: false,
      say: para(
        t('{tile} is doing a job, and throwing it sets you back.', { tile: kindNotation(kind) }),
        top.shanten === 0 ? t('Another tile keeps the hand ready.') : t('Another tile keeps the hand {n} step from ready.|Another tile keeps the hand {n} steps from ready.', { n: top.shanten }),
      ),
    };
  }
  return { ok: false, say: para(leaves(mine), t('Another discard leaves {count}.', { count: top.live })) };
}

/** Judge any move in a lesson where the learner plays the hand alone. */
export function judgeMove(view: PlayerView, a: Action): Verdict {
  const o = view.options;
  if (view.seat === null || (o?.kind !== 'turn' && o?.kind !== 'claim')) return { ok: true, say: '' };
  const canWin = o.kind === 'turn' ? o.tsumo : o.ron;
  if (canWin) {
    const ok = a.type === 'tsumo' || a.type === 'ron';
    return { ok, say: ok ? '' : t('That tile completes your hand. Take the win.') };
  }
  const forms = formsOf(view);
  const melds = view.players[view.seat]!.melds.length;
  const { unseen } = seenCounts(view);
  const ids = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  const c = countIds(ids);
  if (o.kind === 'turn') {
    const ranks = rankDiscards(c, melds, forms, unseen, new Set(o.discard.map(kindOf)));
    if (a.type === 'discard') return judgeDiscard(ranks, kindOf(a.tile));
    const kind = a.type === 'ankan' ? a.kind : a.type === 'kakan' ? kindOf(a.tile) : null;
    if (kind === null) return { ok: true, say: '' };
    const after = c.slice();
    after[kind] = 0;
    const ok = shanten(after, melds + (a.type === 'ankan' ? 1 : 0), forms) <= ranks[0]!.shanten;
    return { ok, say: ok ? t('The kong keeps your set and earns an extra draw.') : t('One of those four tiles is needed elsewhere in your hand.') };
  }
  const now = shanten(c, melds, forms);
  const after = (used: readonly number[]) => {
    const left = countIds(ids.filter((x) => !used.includes(x)));
    return rankDiscards(left, melds + 1, forms, unseen)[0]!.shanten;
  };
  const closer = [...o.pon, ...o.chi].filter((pair) => after(pair) < now);
  const word = (x: Action) => callWord(view.variant, x.type === 'chi' ? 'chi' : x.type === 'pon' ? 'pon' : 'kan').toLowerCase();
  if (a.type === 'pass') {
    return closer.length
      ? { ok: false, say: t('{tile} finishes a set you need and brings you a step closer. Any complete hand wins here, so take it.', { tile: kindNotation(kindOf(o.tile)) }) }
      : { ok: true, say: t('Right to pass. That tile would not have brought you closer.') };
  }
  const ok = (a.type === 'chi' || a.type === 'pon') && closer.some((pair) => pair.every((t) => a.tiles.includes(t)));
  return { ok, say: ok ? t('That {call} finishes a set and brings you a step closer.', { call: word(a) }) : t('That {call} uses tiles you already had plans for. It brings you no closer.', { call: word(a) }) };
}

/** A move `judgeMove` accepts, for tests and the lesson driver. */
export function bestMoves(view: PlayerView): Action[] {
  const o = view.options;
  const all: Action[] = o?.kind === 'turn'
    ? [...(o.tsumo ? [{ type: 'tsumo' } as const] : []), ...o.discard.filter((t, i) => o.discard.findIndex((u) => kindOf(u) === kindOf(t)) === i).map((tile) => ({ type: 'discard' as const, tile }))]
    : o?.kind === 'claim'
      ? [...(o.ron ? [{ type: 'ron' } as const] : []), ...o.pon.map((t) => ({ type: 'pon' as const, tiles: t })), ...o.chi.map((t) => ({ type: 'chi' as const, tiles: t })), { type: 'pass' }]
      : [];
  return all.filter((a) => judgeMove(view, a).ok);
}
