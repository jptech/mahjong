/** Explain the engine's scores and settlements alongside the tiles that earned them. */
import type { PlayerView, Transfer, VariantId, WinRecord } from '@mahjong/engine';
import { label, para, t, tr, type MessageKey } from '../i18n/index.ts';
import { GUIDES } from './content.ts';
import { guide } from './local.ts';
import { callWord } from '../state/words.ts';
import { stakesOf } from '../state/match.ts';
import { dollars, pointValueOf, sum } from '../state/money.ts';

export const points = (n: number) => n.toLocaleString('en-US');

const drawNotes: Record<string, MessageKey> = {
  'noten penalty': 'Players who were one tile from winning split 3,000 points. The other players share the cost equally.',
  'nagashi mangan': 'Discarding only terminals and honors, with none claimed, earns a mangan payment.',
  'flower pig': 'Players still holding their missing suit pay the maximum hand value to each remaining player who cleared theirs.',
  'not ready': 'Players who cleared their missing suit but were still unready pay each ready player the value of their best wait.',
  'first reveal': 'The first player to reveal pays each opponent 1 point when nobody wins.',
  'kong refund': 'Players who finished unready return any kong payments they kept.',
};

export function explainDraw(transfers: Transfer[]): string[] {
  const notes = new Set(transfers.map((x) => drawNotes[x.reason]));
  return [...notes].flatMap((note) => (note ? label(note) : []));
}

/** What a payment was for, by the engine's reason for it. */
const reasons: Record<string, MessageKey> = {
  tsumo: 'Self-draw', ron: 'Discard', 'self-drawn': 'Self-draw', discard: 'Discard', share: 'Shared payment',
  base: 'Base payment', pao: 'Liability', honba: 'Repeat bonus', 'riichi sticks': 'Riichi sticks', 'call transfer': 'Kong income',
  'noten penalty': 'Not ready', 'nagashi mangan': 'Nagashi mangan', 'flower pig': 'Missing suit penalty',
  'not ready': 'Not ready', 'kong refund': 'Kong refund', kong: 'Kong', 'robbed kong': 'Robbed kong',
  'everyone pays': 'Everyone pays', 'score difference': 'Score difference', 'hand value': 'Hand value', responsibility: 'Responsibility',
  'revealed liability': 'For the other opponent', 'first reveal': 'Revealed first',
};

export function paymentReason(reason: string): string {
  const known = reasons[reason];
  return known ? label(known) : tr(reason.charAt(0).toUpperCase() + reason.slice(1));
}

/** What the rule book says about a pattern the engine scored. */
export function patternDescription(variant: VariantId, item: { name: string; native?: string }): string | undefined {
  // Some names include the number of matching tiles. Prefer the name where
  // two patterns share a native label (e.g. Seat Flower and Seat Season).
  const name = item.name.replace(/ ×\d+$/, '');
  // found in the original, where the engine's names are, and read at the same place in the player's language
  const flat = GUIDES[variant].scoring.flatMap((group) => group.items);
  let at = flat.findIndex((p) => p.name === name);
  if (at < 0 && item.native) at = flat.findIndex((p) => p.native === item.native);
  return guide(variant).scoring.flatMap((group) => group.items)[at]?.description;
}

type TableView = Pick<PlayerView, 'variant' | 'config' | 'dealer'>;

/**
 * Describe the settled hand. The explanation works in the ruleset's ordinary values, the ones in the
 * rule book, and the last lines turn them into what was really paid at this table.
 */
export function explainWin(view: TableView, w: WinRecord): string[] {
  const stakes = stakesOf(view);
  const transfers = stakes === 1 ? w.transfers : w.transfers.map((x) => ({ ...x, amount: x.amount / stakes }));
  const due = transfers.filter((x) => x.to === w.seat).reduce((a, x) => a + x.amount, 0);
  const each = pointValueOf(view);
  return [
    ...explainValue(view, { ...w, transfers }),
    ...(stakes === 1 ? [] : [t('The stakes here multiply every payment by {stakes}, so the {due} points due to the winner become {total}.', { stakes, due: points(due), total: points(due * stakes) })]),
    ...(each ? [t('A point is worth {value} at this table, so the winner collects {sum}.', { value: dollars(each), sum: sum(view, due * stakes) })] : []),
  ];
}

/** Whoever pays for a win that was not self-drawn. */
function payerOf(view: TableView, w: WinRecord): string {
  if (w.robbedKita) return t('The player who set North aside');
  const riichi = view.variant === 'riichi' || view.variant === 'sanma';
  if (w.robbedKong) return t('The player whose {kong} was robbed', { kong: callWord(view.variant, 'kan').toLowerCase() });
  return riichi ? t('The discarder##riichi') : t('The discarder');
}

/** The engine supplies the actual caps, base and transfers. */
function explainValue(view: TableView, w: WinRecord): string[] {
  const { basePoints, summary, items, title, fuDetails } = w.evaluation;
  const base = points(basePoints);
  const payer = payerOf(view, w);
  const raw = items.reduce((sum, item) => sum + item.value, 0);
  switch (view.variant) {
    case 'american':
      return [
        summary.jokerless ? t('The {value}-point card line doubles to {base} for a jokerless hand.', { value: summary.card!, base }) : t('The card line is worth {base} points.', { base }),
        w.tsumo ? t('Each player pays double for a self-draw, or {sum}.', { sum: points(2 * basePoints) }) : t('The discarder pays {sum}. Each other opponent pays {base}.', { sum: points(2 * basePoints), base }),
      ];
    case 'mcr':
      return [
        para(t('{fan} fan qualifies before flowers.', { fan: summary.fan! }), !!summary.flowers && t('Add {flowers} for flowers to reach {base}.', { flowers: summary.flowers, base })),
        w.tsumo ? t('Everyone pays 8 plus {base}, or {sum} each.', { base, sum: points(8 + basePoints) }) : t('{payer} pays 8 plus {base}, or {sum}. The other two pay 8 each.', { payer, base, sum: points(8 + basePoints) }),
      ];
    case 'taiwan': {
      const extra = Math.max(0, ...w.transfers.map((x) => x.amount - basePoints));
      return [
        t('Base {start} + {tai} tai = {base} points.', { start: summary.base!, tai: summary.tai!, base }),
        para(
          w.tsumo ? t('Each opponent pays the hand value.') : t('{payer} pays the hand value.', { payer }),
          extra > 0 && t('Each payment involving East includes another {extra} for the dealer and any repeats.', { extra }),
        ),
      ];
    }
    case 'guangdong':
      return [
        t('The patterns are worth {base} point per share.|The patterns are worth {base} points per share.', { n: basePoints, base }),
        w.tsumo ? t('Each opponent pays one share. Any kong payments were settled during play.') : t('The player whose kong was robbed pays all three shares.'),
      ];
    case 'hangzhou': {
      const doubles = summary.doubles ?? 0;
      const shares = w.transfers.map((x) => x.amount / basePoints);
      const factor = Math.max(...shares);
      return [
        !doubles ? t('With no doubles the hand is worth 1 point.')
          : doubles === 1 ? t('One double makes the hand worth {base} points.', { base })
          : t('{doubles} doubles make the hand worth {base} points.', { doubles, base }),
        factor === 1 ? t('Each opponent pays that.')
          : shares.every((x) => x === factor) ? t('The winner is the dealer, so each opponent pays {factor} times that.', { factor })
          : t('Each opponent pays that, and the dealer {factor} times as much.', { factor }),
      ];
    }
    case 'wuhan': {
      const big = summary.base! >= 10;
      const most = Math.max(...w.transfers.map((x) => x.amount));
      const cap = Number(view.config.opts.cap);
      const worth = { n: summary.base!, factor: points(2 ** summary.doubles!), base };
      const robbed = w.robbedKong && t('The player whose kong was robbed pays for all three.');
      return [
        big ? t('A big win worth {n} points, with the winner’s doubles: {n} × {factor} = {base}.', worth)
          : t('An ordinary win worth {n} point, with the winner’s doubles: {n} × {factor} = {base}.|An ordinary win worth {n} points, with the winner’s doubles: {n} × {factor} = {base}.', worth),
        big
          ? w.tsumo ? t('Each opponent pays half as much again for the self-draw.') : robbed || t('{payer} pays half as much again.', { payer })
          : para(w.tsumo ? t('A self-draw doubles every payment.') : robbed || t('{payer} pays double.', { payer }), t('Payments between the dealer and the winner are doubled.')),
        t('Each loser’s own calls and kongs double what they pay.'),
        ...(most >= cap && !w.robbedKong ? [most > cap ? t('All three reached the limit of {cap}, so each pays {most}.', { cap, most: points(most) }) : t('No payment can pass the limit of {cap}.', { cap })] : []),
      ];
    }
    case 'zungjung': {
      const liable = w.transfers.find((x) => x.reason === 'responsibility');
      return [
        para(raw > basePoints && t('The combined score stops at {base}.', { base }), t('Three shares of {base} give the winner {sum} points.', { base, sum: points(3 * basePoints) })),
        liable
          ? para(
              t('Two players pay 25 each. The responsible player pays the remaining {sum}.', { sum: points(liable.amount) }),
              liable.from !== w.from && t('They discarded the same tile earlier this turn.'),
            )
          : !w.tsumo && basePoints > 25 ? t('The winner discarded the same tile first this turn, so everyone pays equally.')
          : t('Each opponent pays one share.'),
      ];
    }
    case 'classical': {
      const { points: mini, doubles } = summary;
      const sum = mini === undefined || doubles === undefined ? null : { points: mini, factor: points(2 ** doubles), total: points(mini * 2 ** doubles) };
      return [
        !sum ? t('A limit hand scores {base} points.', { base })
          : mini! * 2 ** doubles! > basePoints ? t('{points} points × {factor} = {total}, capped at {base}.', { ...sum, base })
          : t('{points} points × {factor} = {total}.', sum),
        t('Everyone pays the winner. The other three settle the differences between their scores. Double each payment involving East.'),
      ];
    }
    case 'hk': {
      const faan = summary.faan!;
      return [
        para(
          raw > faan && t('The table caps {raw} faan at {faan}.', { raw, faan }),
          view.config.opts.table === 'full'
            ? t('On the full-spicy table, {faan} faan is worth {base} points.', { faan, base })
            : t('On the half-spicy table, {faan} faan is worth {base} points.', { faan, base }),
        ),
        w.transfers.some((x) => x.reason === 'pao')
          ? w.tsumo
            ? t('The player who supplied the fourth meld or third dragon set pays all three half-shares.')
            : t('The player whose kong was robbed pays all three half-shares, as for a self-draw.')
          : w.tsumo ? t('Each opponent pays half the table value for a self-draw.')
          : w.transfers.some((x) => x.reason === 'share') ? t('{payer} pays half. The other two players each pay a quarter.', { payer })
          : t('{payer} pays the full table value.', { payer }),
      ];
    }
    case 'shanghai': {
      const { flowers, fan } = summary;
      return [
        flowers === undefined || fan === undefined
          ? t('A limit hand pays the full fence of {base} points.', { base })
          : para(
              t('{flowers} flowers × {factor} ({fan} fan) = {total} points.', { flowers, factor: points(2 ** fan), fan, total: points(flowers * 2 ** fan) }),
              flowers * 2 ** fan > basePoints && t('The fence caps this at {base}.', { base }),
            ),
        w.tsumo ? t('Each opponent pays the hand value.')
          : w.transfers.some((x) => x.reason === 'pao') ? t('The player whose kong was robbed pays three times the hand value.')
          : t('{payer} alone pays.', { payer }),
      ];
    }
    case 'sichuan': {
      const fan = summary.fan!;
      const extra = (w.transfers.find((x) => x.reason === 'self-drawn')?.amount ?? basePoints) - basePoints;
      return [
        para(raw > fan && t('The table caps {raw} fan at {fan}.', { raw, fan }), t('10 points × {factor} ({fan} fan) = {base} points.', { factor: points(2 ** fan), fan, base })),
        w.tsumo ? (extra ? t('Each remaining opponent pays {base} plus {extra} for the self-draw.', { base, extra }) : t('Each remaining opponent pays {base}.', { base }))
          : w.transfers.some((x) => x.reason === 'call transfer') ? t('{payer} also gives up the income from the last kong.', { payer }) : t('{payer} alone pays.', { payer }),
      ];
    }
    case 'kawuxing': {
      const { product = basePoints, cap = basePoints } = summary;
      const factors = items.filter((i) => i.value > 1).map((i) => i.value);
      const shares = [...new Set(w.transfers.map((x) => x.amount))].sort((a, b) => a - b);
      const doubled = shares.length > 1 || shares[0]! > basePoints;
      const factored = { factors: factors.join(' × '), total: points(product), cap: points(cap) };
      const whole = { n: product, total: points(product), cap: points(cap) };
      return [
        factors.length > 1
          ? product > cap ? t('{factors} = {total}, and the limit stops each payment at {cap}.', factored) : t('{factors} = {total}.', factored)
          : product > cap ? t('The hand is worth {total} point, and the limit stops each payment at {cap}.|The hand is worth {total} points, and the limit stops each payment at {cap}.', whole)
          : t('The hand is worth {total} point.|The hand is worth {total} points.', whole),
        para(
          w.tsumo ? t('Each opponent pays this amount.') : t('{payer} pays this amount.', { payer }),
          doubled && t('It is doubled, up to the limit, for a player whose own hand was revealed.'),
        ),
        ...(w.transfers.some((x) => x.reason === 'revealed liability')
          ? [t('The winner’s hand was revealed and the discarder’s was not, so the discarder also pays the other opponent’s share.')] : []),
      ];
    }
    case 'sanma':
    case 'riichi': {
      const lines: string[] = [];
      const { han, fu } = summary;
      if (fuDetails && fu !== undefined) {
        const sum = fuDetails.reduce((n, part) => n + part.value, 0);
        const parts = fuDetails.map((part) => `${tr(part.name).toLowerCase()} ${part.value}`).join(' + ');
        lines.push(sum !== fu ? t('{fu} fu from {parts} ({sum} rounded up).', { fu, parts, sum }) : t('{fu} fu from {parts}.', { fu, parts }));
      }
      const limit = tr(title);
      lines.push(fu !== undefined && han !== undefined && han < 5 && basePoints === fu * 2 ** (han + 2)
        ? t('Start with 4 × {fu} fu and double for each han. At {han} han that gives {base} base points.', { fu, han, base })
        : han !== undefined ? t('{han} han reaches {limit}, which sets the base at {base} points.', { han, limit, base })
        : t('{limit} sets the base at {base} points.', { limit, base }));
      const dealer = w.seat === view.dealer;
      lines.push(para(
        w.evaluation.extra?.paoSeat !== undefined ? t('Liability shifts part or all of the payment to the responsible player.')
          : w.tsumo ? (dealer ? t('Each opponent pays twice the base because the dealer won.') : t('The dealer pays double the base and the others pay the base.'))
          : dealer ? t('{payer} pays 6× the base for a dealer win.', { payer }) : t('{payer} pays 4× the base.', { payer }),
        t('Round each payment up to the next 100.'),
      ));
      if (view.variant === 'sanma' && w.tsumo) lines.push(t('Only two opponents pay. The missing share stays unpaid.'));
      return lines;
    }
  }
}
