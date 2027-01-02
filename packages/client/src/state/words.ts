import type { VariantId } from '@mahjong/engine';

export type CallKind = 'pon' | 'chi' | 'kan' | 'ron' | 'tsumo' | 'riichi' | 'reveal' | 'pass' | 'kyuushu';

const WORDS: Record<'riichi' | 'chinese', Record<CallKind, string>> = {
  riichi: { pon: 'Pon', chi: 'Chi', kan: 'Kan', ron: 'Ron', tsumo: 'Tsumo', riichi: 'Riichi', reveal: 'Reveal', pass: 'Pass', kyuushu: 'Nine terminals' },
  chinese: { pon: 'Pung', chi: 'Chow', kan: 'Kong', ron: 'Win', tsumo: 'Self-drawn', riichi: 'Ready', reveal: 'Reveal', pass: 'Pass', kyuushu: 'Nine terminals' },
};

export function callWord(variant: VariantId, kind: CallKind): string {
  if (variant === 'sichuan' && (kind === 'ron' || kind === 'tsumo')) return kind === 'ron' ? 'Hu' : 'Self-drawn hu';
  if (variant === 'american' && (kind === 'ron' || kind === 'tsumo')) return 'Mahjong';
  return WORDS[variant === 'riichi' || variant === 'sanma' ? 'riichi' : 'chinese'][kind];
}

export const CALL_GLYPH: Record<CallKind, string> = {
  pon: '碰',
  chi: '吃',
  kan: '槓',
  ron: '和',
  tsumo: '自摸',
  riichi: '立直',
  reveal: '亮倒',
  pass: '',
  kyuushu: '流',
};
