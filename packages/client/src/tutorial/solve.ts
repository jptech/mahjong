/** The moves that satisfy a lesson's current beat, given the decision the player was shown. */
import { decide, persona } from '@mahjong/ai';
import { bestMoves } from './judge.ts';
import { kindOf, kindToString, parseKinds, type Action, type PlayerView, type Suit, type TileId } from '@mahjong/engine';
import type { Expect } from './types.ts';

export function solve(e: Expect, view: PlayerView, exchange: TileId[] | null): Action | null {
  const o = view.options;
  if (!o) return null;
  const ks = (s?: string) => (s ? parseKinds(s) : []);
  switch (e.do) {
    case 'next':
    case 'ask':
      return null;
    case 'play':
      return bestMoves(view)[0] ?? null;
    case 'decide':
      return solutions(e, view, exchange)[0] ?? null;
    case 'discard':
    case 'riichi':
    case 'reveal': {
      if (o.kind !== 'turn') return null;
      const pool = e.do === 'riichi' ? o.riichi : e.do === 'reveal' ? o.reveal ?? [] : o.discard;
      const want = ks(e.tile);
      // prefer the drawn tile when it is the one asked for (keeps the hand display steady)
      const t = (view.drawn !== null && pool.includes(view.drawn) && (!want.length || want.includes(kindOf(view.drawn))) ? view.drawn : null) ??
        pool.find((x) => !want.length || want.includes(kindOf(x)));
      return t === undefined ? null : { type: 'discard', tile: t, ...(e.do === 'riichi' ? { riichi: true } : e.do === 'reveal' ? { reveal: true } : {}) };
    }
    case 'tsumo':
      return o.kind === 'turn' && o.tsumo ? { type: 'tsumo' } : null;
    case 'kita': {
      const want = ks(e.tile);
      const tile = o.kind === 'turn' ? o.kita?.find((t) => !want.length || want.includes(kindOf(t))) : undefined;
      return tile === undefined ? null : { type: 'kita', tile };
    }
    case 'expose':
      return o.kind === 'claim' && o.expose?.[0] ? { type: 'expose', tiles: o.expose[0] } : null;
    case 'redeem':
      return o.kind === 'turn' && o.redeem?.[0] ? { type: 'redeem', ...o.redeem[0] } : null;
    case 'ron':
      return o.kind === 'claim' && o.ron ? { type: 'ron' } : null;
    case 'pass':
      return o.kind === 'claim' ? { type: 'pass' } : null;
    case 'pon':
      return o.kind === 'claim' && o.pon[0] ? { type: 'pon', tiles: o.pon[0] } : null;
    case 'chi':
      return o.kind === 'claim' && o.chi[0] ? { type: 'chi', tiles: o.chi[0] } : null;
    case 'kan':
      if (o.kind === 'claim') return o.minkan ? { type: 'minkan' } : null;
      if (o.kind === 'turn') {
        if (o.ankan[0] !== undefined) return { type: 'ankan', kind: o.ankan[0] };
        if (o.kakan[0] !== undefined) return { type: 'kakan', tile: o.kakan[0] };
      }
      return null;
    case 'exchange': {
      if (o.kind !== 'exchange') return null;
      if (e.count !== undefined) return { type: 'exchange', tiles: [], count: e.count };
      if (exchange) return { type: 'exchange', tiles: exchange };
      return decide(view, persona('owl'), () => 0.5);
    }
    case 'dingque':
      if (o.kind !== 'dingque') return null;
      return { type: 'dingque', suit: (e.suit ?? o.suggested) as Suit };
  }
}

/** Every right answer: one for an ordinary beat, several where the learner decides. */
export function solutions(e: Expect, view: PlayerView, exchange: TileId[] | null): Action[] {
  if (e.do === 'play') return bestMoves(view);
  const moves = e.do === 'decide'
    ? e.choices.flatMap(({ right, move }): Expect[] =>
        !right ? [] : move.do === 'discard' && move.tile ? parseKinds(move.tile).map((k) => ({ do: 'discard', tile: kindToString(k) })) : [move])
    : [e];
  return moves.map((m) => solve(m, view, exchange)).filter((a) => a !== null);
}
