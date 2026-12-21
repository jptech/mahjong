/** Explain the engine's scores and settlements alongside the tiles that earned them. */
import type { PlayerView, ScoreItem, Transfer, VariantId, WinRecord } from '@mahjong/engine';
import { GUIDES } from './content.ts';

export const points = (n: number) => n.toLocaleString('en-US');

const drawNotes: Record<string, string> = {
  'noten penalty': 'Players who were one tile from winning split 3,000 points. The other players share the cost equally.',
  'nagashi mangan': 'Discarding only terminals and honors, with none claimed, earns a mangan payment.',
  'flower pig': 'Players still holding their missing suit pay the maximum hand value to each remaining player who cleared theirs.',
  'not ready': 'Players who cleared their missing suit but were still unready pay each ready player the value of their best wait.',
  'kong refund': 'Players who finished unready return any kong payments they kept.',
};

export function explainDraw(transfers: Transfer[]): string[] {
  const reasons = new Set(transfers.map((t) => t.reason));
  return Array.from(reasons).flatMap((reason) => drawNotes[reason] ?? []);
}

export function patternDescription(variant: VariantId, item: ScoreItem): string | undefined {
  const patterns = GUIDES[variant].scoring.flatMap((group) => group.items);
  // Some names include the number of matching tiles. Prefer the name where
  // two patterns share a native label (e.g. Seat Flower and Seat Season).
  const name = item.name.replace(/ ×\d+$/, '');
  const match = patterns.find((p) => p.name === name) ?? patterns.find((p) => item.native && p.native === item.native);
  return match?.description;
}

/** Describe the settled hand. The engine supplies the actual caps, base and transfers. */
export function explainWin(view: Pick<PlayerView, 'variant' | 'config' | 'dealer'>, w: WinRecord): string[] {
  const { basePoints, summary, items, title, fuDetails } = w.evaluation;
  const base = points(basePoints);
  const raw = items.reduce((sum, item) => sum + item.value, 0);
  switch (view.variant) {
    case 'hk': {
      const faan = summary.faan!;
      const table = view.config.opts.table === 'full' ? 'full-spicy' : 'half-spicy';
      const cap = raw > faan ? `The table caps ${raw} faan at ${faan}. ` : '';
      return [
        `${cap}On the ${table} table, ${faan} faan is worth ${base} points.`,
        w.tsumo ? 'Each opponent pays half the table value for a self-draw.'
          : w.transfers.some((t) => t.reason === 'share') ? 'The discarder pays half. The other two players each pay a quarter.'
          : 'The discarder pays the full table value.',
      ];
    }
    case 'shanghai': {
      const { flowers, fan } = summary;
      const value = flowers === undefined || fan === undefined
        ? `A limit hand pays the full fence of ${base} points.`
        : `${flowers} flowers × ${points(2 ** fan)} (${fan} fan) = ${points(flowers * 2 ** fan)} points.` +
          (flowers * 2 ** fan > basePoints ? ` The fence caps this at ${base}.` : '');
      return [value, w.tsumo ? 'Each opponent pays the hand value.' : 'The discarder alone pays.'];
    }
    case 'sichuan': {
      const fan = summary.fan!;
      const extra = (w.transfers.find((t) => t.reason === 'self-drawn')?.amount ?? basePoints) - basePoints;
      return [
        (raw > fan ? `The table caps ${raw} fan at ${fan}. ` : '') + `10 points × ${points(2 ** fan)} (${fan} fan) = ${base} points.`,
        w.tsumo ? `Each remaining opponent pays ${base}${extra ? ` plus ${extra} for the self-draw` : ''}.`
          : w.transfers.some((t) => t.reason === 'call transfer') ? 'The discarder also gives up the income from the last kong.' : 'The discarder alone pays.',
      ];
    }
    case 'riichi': {
      const lines: string[] = [];
      const { han, fu } = summary;
      if (fuDetails && fu !== undefined) {
        const sum = fuDetails.reduce((n, part) => n + part.value, 0);
        const parts = fuDetails.map((part) => `${part.name.toLowerCase()} ${part.value}`).join(' + ');
        lines.push(`${fu} fu from ${parts}${sum !== fu ? ` (${sum} rounded up)` : ''}.`);
      }
      lines.push(fu !== undefined && han !== undefined && han < 5 && basePoints === fu * 2 ** (han + 2)
        ? `Start with 4 × ${fu} fu and double for each han. At ${han} han that gives ${base} base points.`
        : `${han !== undefined ? `${han} han reaches ${title}, which` : title} sets the base at ${base} points.`);
      const dealer = w.seat === view.dealer;
      const rule = w.evaluation.extra?.paoSeat !== undefined ? 'Liability shifts part or all of the payment to the responsible player'
        : w.tsumo ? (dealer ? 'Each opponent pays twice the base because the dealer won' : 'The dealer pays double the base and the others pay the base')
        : `The discarder pays ${dealer ? '6× the base for a dealer win' : '4× the base'}`;
      lines.push(`${rule}. Round each payment up to the next 100.`);
      return lines;
    }
  }
}
