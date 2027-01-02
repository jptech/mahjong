/** Calls and wild tiles as Chinese players of each game name them. */
import type { VariantId } from '@mahjong/engine';
import type { CallKind } from '../../state/words.ts';

const CALLS: Record<CallKind, string> = {
  pon: '碰', chi: '吃', kan: '杠', ron: '胡', tsumo: '自摸', riichi: '立直', reveal: '亮倒', pass: '过', kyuushu: '九种九牌',
};

export function call(variant: VariantId, kind: CallKind): string {
  if (kind === 'ron' && (variant === 'riichi' || variant === 'sanma')) return '荣和';
  // the American card has one word for a win, however it came
  if (variant === 'american' && (kind === 'ron' || kind === 'tsumo')) return '胡牌';
  return CALLS[kind];
}

export const wild = (variant: VariantId): string => (variant === 'wuhan' ? '赖子' : variant === 'american' ? '百搭' : '财神');
