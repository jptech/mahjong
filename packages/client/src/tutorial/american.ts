/** The coach for American Mahjong: the house player's reading of the rack and the card, in words. */
import { americanCounsel, rulesOf, seenCounts } from '@mahjong/ai';
import {
  isBonusId, isJoker, JOKER, kindOf, kindToString, previewWin, tileToString, waitOutlook,
  type AmericanPlan, type PlayerView, type TileId,
} from '@mahjong/engine';
import { both, label, pack, para, patternName, t, type MessageKey } from '../i18n/index.ts';
import type { Advice } from './coach.ts';

const ck = (id: TileId) => (isBonusId(id) ? 34 : kindOf(id));
const tile = (id: TileId) => `[${tileToString(id, false)}]`;
const tiles = (ids: readonly TileId[]) => ids.map(tile).join(pack() ? '' : ' ');
const rack = (v: PlayerView) => (v.drawn === null ? v.hand : [...v.hand, v.drawn]);

const SIZES: Record<number, MessageKey> = { 3: 'pung', 4: 'kong', 5: 'quint', 6: 'sextet' };

function waitsText(view: PlayerView, discard: TileId): string {
  const rest = rack(view).filter((x) => x !== discard);
  const unseen = seenCounts(view).unseen;
  const wins = waitOutlook(view, rest).filter((w) => (w.ron || w.tsumo) && unseen[w.kind]);
  if (!wins.length) return '';
  const names = wins.map(({ kind }) => (kind === 34 ? t('any flower') : kind === JOKER ? t('a self-drawn joker') : `[${kindToString(kind)}]`));
  return t('Win on {tiles}.', { tiles: names.join(t(' or ')) });
}

/** Point to concrete gaps in this rack, giving natural-only groups priority. */
function target(view: PlayerView, plan: AmericanPlan | null): string {
  if (!plan) return t('Check the Garden card for a compatible line.');
  if (plan.blocked) return t('The visible tiles block every compatible line. Watch for a joker trade.');
  const gaps = plan.groups.filter(({ kind, count }) => plan.keep.filter((x) => ck(x) === kind).length < count);
  const fixed = gaps.filter((g) => g.count < 3);
  const unseen = seenCounts(view).unseen;
  const needs = fixed.length ? fixed : gaps.filter((g) => unseen[g.kind]);
  const names = needs.map(({ kind }) => (kind === 34 ? t('flowers') : `[${kindToString(kind)}]`));
  if (!fixed.length && plan.neededJokers) names.push(t('one more joker|{n} more jokers', { n: plan.neededJokers }));
  const line = patternName(plan);
  if (!names.length) return t('Keep the tiles for {line}.', { line });
  const needed = { line, tiles: both(names) };
  if (fixed.length) return para(t('For {line}, look for {tiles}.', needed), t('Jokers cannot fill singles or pairs.'));
  if (plan.neededJokers) return t('For {line}, look for {tiles}.', needed);
  return para(t('Build up {tiles} for {line}.', needed), !!unseen[JOKER] && t('Jokers can help here.'));
}

export function americanAdvice(view: PlayerView): Advice {
  const { plan, move, next } = americanCounsel(view);
  const action = move.type;
  const line = plan ? patternName(plan) : t('your card line');
  switch (move.type) {
    case 'ron':
    case 'tsumo': {
      const tsumo = action === 'tsumo';
      const kind = ck(tsumo ? view.drawn! : view.claimTile!);
      const score = previewWin(view, { concealed: view.hand, kind, tsumo });
      return {
        say: para(
          score
            ? t('Declare Mahjong for {line} and collect {points} points.', { line: patternName(score.items[0]!), points: (score.value * (rulesOf(view).stakes ?? 1)).toLocaleString('en-US') })
            : t('Declare Mahjong for this line.'),
          tsumo ? t('Everyone pays double for a self-draw.') : t('The discarder pays double.'),
        ),
        action,
      };
    }
    case 'exchange': {
      const c = view.options?.kind === 'exchange' ? view.options.charleston : undefined;
      const { count, tiles: sent } = move;
      if (c?.stage === 'vote') return {
        count, action,
        say: count ? t('Vote for a second round. You can still pass three spares while building {line}.', { line })
          : t('Stop here. Another round would break into the tiles you need for {line}.', { line }),
      };
      if (c?.stage === 'offer') return {
        count, action,
        say: count ? t('Offer {count} across. The smaller offer decides how many tiles you both pass.', { count })
          : t('Offer zero. Keep your tiles for {line}.', { line }),
      };
      const blind = c?.blind ? c.blind - sent.length : 0;
      const why = blind ? t('Forward {count} unseen to protect {line}.', { count: blind, line })
        : sent.some((x) => plan?.keep.includes(x)) ? t('This pass is required. Recheck {line} after you receive the next tiles.', { line })
        : target(view, plan);
      return { say: para(sent.length > 0 && t('Pass {tiles}.', { tiles: tiles(sent) }), why), exchange: sent };
    }
    case 'redeem':
      return {
        say: t('Swap {tile} for the exposed joker. You can use a joker in any matching group of three or more.', { tile: tile(move.tile) }),
        action, callTiles: [move.tile, move.joker],
      };
    case 'expose':
      return {
        say: t('Expose a {group} with {tiles} for {line}. Discard next without drawing.', {
          group: label(SIZES[move.tiles.length + 1]!), tiles: tiles(move.tiles), line: patternName(next!),
        }),
        action, callTiles: move.tiles,
      };
    case 'pass':
      return {
        say: plan?.concealed ? t('Pass. {line} must stay concealed until you win.', { line })
          : t('Pass. Keep your options open for {line} instead of locking in this group.', { line }),
        action,
      };
    case 'discard': {
      const out = t('Discard {tile}.', { tile: tile(move.tile) });
      if (!view.wall.remaining) {
        return { say: para(out, t('The wall is empty.'), isJoker(move.tile) ? t('Nobody can claim a joker.') : t('Only a win can claim the last discard.')), tile: move.tile };
      }
      const finish = plan && plan.distance <= 0 ? waitsText(view, move.tile) : '';
      return { say: finish ? para(out, t('Aim for {line}.', { line }), finish) : para(out, target(view, plan)), tile: move.tile };
    }
    default:
      return { say: t('Continue to the next hand.'), action };
  }
}
