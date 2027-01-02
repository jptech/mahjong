/** Explain the engine's scores and settlements alongside the tiles that earned them. */
import type { PlayerView, ScoreItem, Transfer, VariantId, WinRecord } from '@mahjong/engine';
import { GUIDES } from './content.ts';
import { callWord } from '../state/words.ts';
import { stakesOf } from '../state/match.ts';
import { dollars, pointValueOf, sum } from '../state/money.ts';

export const points = (n: number) => n.toLocaleString('en-US');

const drawNotes: Record<string, string> = {
  'noten penalty': 'Players who were one tile from winning split 3,000 points. The other players share the cost equally.',
  'nagashi mangan': 'Discarding only terminals and honors, with none claimed, earns a mangan payment.',
  'flower pig': 'Players still holding their missing suit pay the maximum hand value to each remaining player who cleared theirs.',
  'not ready': 'Players who cleared their missing suit but were still unready pay each ready player the value of their best wait.',
  'first reveal': 'The first player to reveal pays each opponent 1 point when nobody wins.',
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

type TableView = Pick<PlayerView, 'variant' | 'config' | 'dealer'>;

/**
 * Describe the settled hand. The explanation works in the ruleset's ordinary values, the ones in the
 * rule book, and the last lines turn them into what was really paid at this table.
 */
export function explainWin(view: TableView, w: WinRecord): string[] {
  const stakes = stakesOf(view);
  const transfers = stakes === 1 ? w.transfers : w.transfers.map((t) => ({ ...t, amount: t.amount / stakes }));
  const due = transfers.filter((t) => t.to === w.seat).reduce((a, t) => a + t.amount, 0);
  const each = pointValueOf(view);
  return [
    ...explainValue(view, { ...w, transfers }),
    ...(stakes === 1 ? [] : [`The stakes here multiply every payment by ${stakes}, so the ${points(due)} points due to the winner become ${points(due * stakes)}.`]),
    ...(each ? [`A point is worth ${dollars(each)} at this table, so the winner collects ${sum(view, due * stakes)}.`] : []),
  ];
}

/** The engine supplies the actual caps, base and transfers. */
function explainValue(view: TableView, w: WinRecord): string[] {
  const { basePoints, summary, items, title, fuDetails } = w.evaluation;
  const base = points(basePoints);
  const provider = w.robbedKita ? 'The player who set North aside' : w.robbedKong ? `The player whose ${callWord(view.variant, 'kan').toLowerCase()} was robbed` : 'The discarder';
  const raw = items.reduce((sum, item) => sum + item.value, 0);
  switch (view.variant) {
    case 'american':
      return [
        summary.jokerless ? `The ${summary.card}-point card line doubles to ${base} for a jokerless hand.` : `The card line is worth ${base} points.`,
        w.tsumo ? `Each player pays double for a self-draw, or ${points(2 * basePoints)}.` : `The discarder pays ${points(2 * basePoints)}. Each other opponent pays ${base}.`,
      ];
    case 'mcr':
      return [
        `${summary.fan} fan qualifies before flowers.${summary.flowers ? ` Add ${summary.flowers} for flowers to reach ${base}.` : ''}`,
        w.tsumo ? `Everyone pays 8 plus ${base}, or ${points(8 + basePoints)} each.` : `${provider} pays 8 plus ${base}, or ${points(8 + basePoints)}. The other two pay 8 each.`,
      ];
    case 'taiwan': {
      const extra = Math.max(0, ...w.transfers.map(t => t.amount - basePoints));
      const payer = w.tsumo ? 'Each opponent pays' : `${provider} pays`;
      return [
        `Base ${summary.base} + ${summary.tai} tai = ${base} points.`,
        `${payer} the hand value.` + (extra ? ` Each payment involving East includes another ${extra} for the dealer and any repeats.` : ''),
      ];
    }
    case 'guangdong':
      return [
        `The patterns are worth ${base} ${basePoints === 1 ? 'point' : 'points'} per share.`,
        w.tsumo ? 'Each opponent pays one share. Any kong payments were settled during play.' : 'The player whose kong was robbed pays all three shares.',
      ];
    case 'hangzhou': {
      const { doubles } = summary;
      const shares = w.transfers.map((t) => t.amount / basePoints);
      const factor = Math.max(...shares);
      return [
        doubles ? `${doubles === 1 ? 'One double makes' : `${doubles} doubles make`} the hand worth ${base} points.` : 'With no doubles the hand is worth 1 point.',
        factor === 1 ? 'Each opponent pays that.'
          : shares.every((x) => x === factor) ? `The winner is the dealer, so each opponent pays ${factor} times that.`
          : `Each opponent pays that, and the dealer ${factor} times as much.`,
      ];
    }
    case 'wuhan': {
      const { doubles } = summary;
      const big = summary.base! >= 10;
      const most = Math.max(...w.transfers.map((t) => t.amount));
      const cap = Number(view.config.opts.cap);
      return [
        `${big ? 'A big win' : 'An ordinary win'} worth ${summary.base} ${summary.base === 1 ? 'point' : 'points'}, with the winner’s doubles: ${summary.base} × ${points(2 ** doubles!)} = ${base}.`,
        big
          ? w.tsumo ? 'Each opponent pays half as much again for the self-draw.' : w.robbedKong ? 'The player whose kong was robbed pays for all three.' : `${provider} pays half as much again.`
          : `${w.tsumo ? 'A self-draw doubles every payment.' : w.robbedKong ? 'The player whose kong was robbed pays for all three.' : `${provider} pays double.`} Payments between the dealer and the winner are doubled.`,
        'Each loser’s own calls and kongs double what they pay.',
        ...(most >= cap && !w.robbedKong ? [most > cap ? `All three reached the limit of ${cap}, so each pays ${points(most)}.` : `No payment can pass the limit of ${cap}.`] : []),
      ];
    }
    case 'zungjung': {
      const liable = w.transfers.find(t => t.reason === 'responsibility');
      return [
        (raw > basePoints ? `The combined score stops at ${base}. ` : '') + `Three shares of ${base} give the winner ${points(3 * basePoints)} points.`,
        liable ? `Two players pay 25 each. The responsible player pays the remaining ${points(liable.amount)}.` +
          (liable.from !== w.from ? ' They discarded the same tile earlier this turn.' : '')
          : !w.tsumo && basePoints > 25 ? 'The winner discarded the same tile first this turn, so everyone pays equally.'
          : 'Each opponent pays one share.',
      ];
    }
    case 'classical': {
      const { points: mini, doubles } = summary;
      return [
        mini === undefined || doubles === undefined ? `A limit hand scores ${base} points.` :
          `${mini} points × ${points(2 ** doubles)} = ${points(mini * 2 ** doubles)}` +
          (mini * 2 ** doubles > basePoints ? `, capped at ${base}.` : '.'),
        'Everyone pays the winner. The other three settle the differences between their scores. Double each payment involving East.',
      ];
    }
    case 'hk': {
      const faan = summary.faan!;
      const table = view.config.opts.table === 'full' ? 'full-spicy' : 'half-spicy';
      const cap = raw > faan ? `The table caps ${raw} faan at ${faan}. ` : '';
      return [
        `${cap}On the ${table} table, ${faan} faan is worth ${base} points.`,
        w.transfers.some((t) => t.reason === 'pao')
          ? w.tsumo
            ? 'The player who supplied the fourth meld or third dragon set pays all three half-shares.'
            : 'The player whose kong was robbed pays all three half-shares, as for a self-draw.'
          : w.tsumo ? 'Each opponent pays half the table value for a self-draw.'
          : w.transfers.some((t) => t.reason === 'share') ? `${provider} pays half. The other two players each pay a quarter.`
          : `${provider} pays the full table value.`,
      ];
    }
    case 'shanghai': {
      const { flowers, fan } = summary;
      const value = flowers === undefined || fan === undefined
        ? `A limit hand pays the full fence of ${base} points.`
        : `${flowers} flowers × ${points(2 ** fan)} (${fan} fan) = ${points(flowers * 2 ** fan)} points.` +
          (flowers * 2 ** fan > basePoints ? ` The fence caps this at ${base}.` : '');
      return [
        value,
        w.tsumo ? 'Each opponent pays the hand value.'
          : w.transfers.some((t) => t.reason === 'pao') ? 'The player whose kong was robbed pays three times the hand value.'
          : `${provider} alone pays.`,
      ];
    }
    case 'sichuan': {
      const fan = summary.fan!;
      const extra = (w.transfers.find((t) => t.reason === 'self-drawn')?.amount ?? basePoints) - basePoints;
      return [
        (raw > fan ? `The table caps ${raw} fan at ${fan}. ` : '') + `10 points × ${points(2 ** fan)} (${fan} fan) = ${base} points.`,
        w.tsumo ? `Each remaining opponent pays ${base}${extra ? ` plus ${extra} for the self-draw` : ''}.`
          : w.transfers.some((t) => t.reason === 'call transfer') ? `${provider} also gives up the income from the last kong.` : `${provider} alone pays.`,
      ];
    }
    case 'kawuxing': {
      const { product = basePoints, cap = basePoints } = summary;
      const factors = items.filter((i) => i.value > 1).map((i) => i.value);
      const shares = [...new Set(w.transfers.map((t) => t.amount))].sort((a, b) => a - b);
      const doubled = shares.length > 1 || shares[0]! > basePoints;
      const worth = (n: number) => `${points(n)} ${n === 1 ? 'point' : 'points'}`;
      return [
        (factors.length > 1 ? `${factors.join(' × ')} = ${points(product)}` : `The hand is worth ${worth(product)}`) +
          (product > cap ? `, and the limit stops each payment at ${points(cap)}.` : '.'),
        (w.tsumo ? 'Each opponent pays this amount.' : `${provider} pays this amount.`) +
          (doubled ? ' It is doubled, up to the limit, for a player whose own hand was revealed.' : ''),
        ...(w.transfers.some((t) => t.reason === 'revealed liability')
          ? ['The winner’s hand was revealed and the discarder’s was not, so the discarder also pays the other opponent’s share.'] : []),
      ];
    }
    case 'sanma':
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
        : `${provider} pays ${dealer ? '6× the base for a dealer win' : '4× the base'}`;
      lines.push(`${rule}. Round each payment up to the next 100.`);
      if (view.variant === 'sanma' && w.tsumo) lines.push('Only two opponents pay. The missing share stays unpaid.');
      return lines;
    }
  }
}
