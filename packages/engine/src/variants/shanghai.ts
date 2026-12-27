/**
 * Shanghai (上海麻将) — flower-and-fence scoring.
 *
 * Shanghai rules vary from table to table; this implements a well-defined, commonly played form:
 *  - 144 tiles. Chi, pon and kong allowed.
 *  - Flowers (花) are counted: every bonus tile, honor pungs/kongs and kongs add flowers.
 *    Winning with no bonus tiles at all counts as 10 flowers (无花果).
 *  - Fan double the score: Pure One Suit, Mixed One Suit, All Pungs, Concealed Hand, Seven Pairs,
 *    Big Hanging (大吊车), win on a kong, last tile, robbing a kong, full flower sets...
 *  - Score = (base flowers + flowers) × 2^fan, capped at the fence (勒子). Limit hands score the fence.
 *  - Optional "Qing-Hun-Peng" requirement (清混碰): a win must be Pure One Suit, Mixed One Suit,
 *    All Pungs, Seven Pairs or a limit hand.
 */
import type { GameState } from '../core/state.ts';
import type { CoreRules, OptionDef, OptionValue, ScoreItem, Transfer, WinEvaluation } from '../core/types.ts';
import type { DrawSettlement, Variant, WinContext, WinSettlement } from '../core/variant.ts';
import { isDragon, isFlowerKind, isHonor, isSeasonKind, isWind, kindOf } from '../tiles.ts';
import { simpleStandings, windRoundAdvance } from './hk.ts';
import { countAll, isClosedHand, isSetLike, item, nineGates, readings, suitProfile, withGroups, type Reading, type SuitProfile } from './shared.ts';

interface ShanghaiOpts {
  length: 'east' | 'full';
  base: number;
  fence: number;
  requirement: 'qhp' | 'strict' | 'any';
  noFlowerBonus: boolean;
  robKongPaysAll: boolean;
  dealerRepeatsOnDraw: boolean;
  startingPoints: number;
}

const o = (g: GameState) => g.config.opts as unknown as ShanghaiOpts;

function limitItem(ctx: WinContext, r: Reading, fence: number, prof: SuitProfile): ScoreItem | null {
  const lim = (key: string, name: string, native: string) => item(key, name, native, fence, 'pts', true);
  if (r.form === 'thirteenOrphans') return lim('thirteen_orphans', 'Thirteen Orphans', '十三幺');
  if (ctx.tenhou) return lim('heavenly', 'Heavenly Hand', '天和');
  if (ctx.chiihou) return lim('earthly', 'Earthly Hand', '地和');
  if (prof.allHonors) return lim('all_honors', 'All Honors', '字一色');
  if (ctx.flowers.length === 8) return lim('all_flowers', 'All Eight Bonus Tiles', '八仙过海');
  if (r.form === 'standard') {
    const sets = r.sets;
    if (sets.filter((s) => isSetLike(s) && isDragon(s.kind)).length === 3) return lim('great_dragons', 'Big Three Dragons', '大三元');
    if (sets.filter((s) => isSetLike(s) && isWind(s.kind)).length === 4) return lim('great_winds', 'Big Four Winds', '大四喜');
    if (prof.allTerminals) return lim('all_terminals', 'All Terminals', '清幺九');
    if (sets.filter((s) => s.type === 'kan').length === 4) return lim('four_kongs', 'Four Kongs', '十八罗汉');
    if (isClosedHand(ctx) && sets.filter((s) => isSetLike(s) && !s.open).length === 4) return lim('four_concealed', 'Four Concealed Pungs', '四暗刻');
  }
  if (prof.pure && nineGates(ctx).yes) return lim('nine_gates', 'Nine Gates', '九莲宝灯');
  return null;
}

interface Tally {
  flowerItems: ScoreItem[];
  fanItems: ScoreItem[];
  flowers: number;
  fan: number;
  qhp: boolean;
}

function tally(game: GameState, ctx: WinContext, r: Reading, prof: SuitProfile): Tally {
  const op = o(game);
  const flowerItems: ScoreItem[] = [];
  const fanItems: ScoreItem[] = [];
  const fl = (key: string, name: string, native: string, v: number) => flowerItems.push(item(key, name, native, v, 'flowers'));
  const fan = (key: string, name: string, native: string, v: number) => fanItems.push(item(key, name, native, v, 'fan'));
  let qhp = false;

  // flowers
  if (ctx.flowers.length) fl('bonus', `Bonus tiles ×${ctx.flowers.length}`, '花牌', ctx.flowers.length);
  else if (op.noFlowerBonus) fl('no_flowers', 'No Bonus Tiles', '无花果', 10);
  if (r.form === 'standard') {
    for (const s of r.sets) {
      if (s.type === 'run') continue;
      const honor = isHonor(s.kind);
      if (s.type === 'kan') {
        const v = (s.open ? 1 : 2) + (honor ? 1 : 0);
        fl(`kan_${s.kind}`, s.open ? 'Exposed kong' : 'Concealed kong', s.open ? '明杠' : '暗杠', v);
      } else if (honor) {
        fl(`honor_${s.kind}`, s.open ? 'Honor pung' : 'Concealed honor pung', s.open ? '字碰' : '字暗刻', s.open ? 1 : 2);
      }
    }
  }
  const fk = ctx.flowers.map(kindOf);
  if (fk.filter(isFlowerKind).length === 4) fan('flower_set', 'Full Set of Flowers', '梅兰竹菊', 1);
  if (fk.filter(isSeasonKind).length === 4) fan('season_set', 'Full Set of Seasons', '春夏秋冬', 1);

  // fan
  if (prof.pure) {
    fan('pure_suit', 'Pure One Suit', '清一色', 3);
    qhp = true;
  } else if (prof.mixed) {
    fan('mixed_suit', 'Mixed One Suit', '混一色', 1);
    qhp = true;
  }
  if (r.form === 'sevenPairs') {
    fan('seven_pairs', 'Seven Pairs', '七对子', 2);
    qhp = true;
  }
  if (r.form === 'standard') {
    const setLikes = r.sets.filter(isSetLike);
    if (setLikes.length === 4) {
      fan('all_pungs', 'All Pungs', '碰碰和', 1);
      qhp = true;
    }
    if (setLikes.filter((s) => isDragon(s.kind)).length === 2 && isDragon(r.pair)) fan('small_dragons', 'Little Three Dragons', '小三元', 2);
    if (setLikes.filter((s) => isWind(s.kind)).length === 3 && isWind(r.pair)) fan('small_winds', 'Little Four Winds', '小四喜', 2);
    if (ctx.melds.length === 4) fan('big_hanging', 'Big Hanging (single wait)', '大吊车', 1);
  }
  if (isClosedHand(ctx)) fan('concealed', 'Concealed Hand', '门前清', 1);
  if (ctx.rinshan || ctx.flowerReplacement) fan('kong_bloom', 'Win on a Replacement Tile', '杠开', 1);
  if (ctx.haitei) fan('sea_moon', 'Moon from the Seabed', '海底捞月', 1);
  if (ctx.chankan) fan('rob_kong', 'Robbing the Kong', '抢杠', 1);

  return {
    flowerItems,
    fanItems,
    flowers: flowerItems.reduce((a, b) => a + b.value, 0),
    fan: fanItems.reduce((a, b) => a + b.value, 0),
    qhp,
  };
}

function evaluate(game: GameState, ctx: WinContext): WinEvaluation | null {
  const op = o(game);
  const rs = readings(ctx, game.rules.forms);
  if (!rs.length) return null;
  const prof = suitProfile(countAll(ctx));
  const shares = ctx.tsumo || (ctx.chankan && op.robKongPaysAll) ? 3 : 1;
  let best: WinEvaluation | null = null;
  let bestRaw = -1;
  for (const r of rs) {
    const lim = limitItem(ctx, r, op.fence, prof);
    if (lim) {
      return { valid: true, items: [lim], ...withGroups(ctx, r), summary: { points: op.fence }, title: 'Limit Hand', grade: 3, basePoints: op.fence, value: shares * op.fence };
    }
    const t = tally(game, ctx, r, prof);
    const raw = (op.base + t.flowers) * 2 ** t.fan;
    const valid = op.requirement === 'any' || t.qhp;
    // Prefer a legal reading, then the highest score before the fence is applied.
    if (best && (best.valid === valid ? bestRaw >= raw : best.valid)) continue;
    const pts = Math.min(op.fence, raw);
    bestRaw = raw;
    best = {
      valid,
      ...(valid ? {} : { invalidReason: op.requirement === 'strict' ? 'Needs a flush or All Pungs' : 'Needs a flush, All Pungs or Seven Pairs' }),
      items: [item('base', 'Base', '底花', op.base, 'flowers'), ...t.flowerItems, ...t.fanItems],
      ...withGroups(ctx, r),
      summary: { flowers: op.base + t.flowers, fan: t.fan, points: pts },
      title: pts >= op.fence ? 'Fence (Limit)' : `${pts} points`,
      grade: pts >= op.fence ? 2 : pts * 2 >= op.fence ? 1 : 0,
      basePoints: pts,
      value: pts * shares,
    };
  }
  return best;
}

function winTransfers(game: GameState, w: WinSettlement): Transfer[] {
  const v = w.evaluation.basePoints;
  if (w.tsumo) return [0, 1, 2, 3].filter((s) => s !== w.seat).map((s) => ({ from: s, to: w.seat, amount: v, reason: 'self-drawn' }));
  return [{ from: w.from!, to: w.seat, amount: w.evaluation.value, reason: w.evaluation.value > v ? 'pao' : 'discard' }];
}

function exhaustiveDraw(game: GameState): DrawSettlement {
  return { transfers: [], notes: [], tenpai: [], reveal: [], dealerRepeats: o(game).dealerRepeatsOnDraw };
}

const WINDS = ['East', 'South', 'West', 'North'];

const optionDefs: OptionDef[] = [
  {
    key: 'length',
    label: 'Match length',
    type: 'select',
    default: 'full',
    choices: [
      { value: 'east', label: 'East round only' },
      { value: 'full', label: 'Full game (four winds)' },
    ],
  },
  { key: 'base', label: 'Base flowers (底花)', type: 'select', default: 2, choices: [1, 2, 5].map((v) => ({ value: v, label: `${v}` })) },
  { key: 'fence', label: 'Fence / limit (勒子)', type: 'select', default: 100, choices: [50, 100, 200].map((v) => ({ value: v, label: `${v} points` })) },
  {
    key: 'requirement',
    label: 'Winning requirement',
    type: 'select',
    default: 'qhp',
    choices: [
      { value: 'qhp', label: 'Qing-Hun-Peng: flush, All Pungs or Seven Pairs (清混碰)' },
      { value: 'strict', label: 'Strict Qing-Hun-Peng (four sets and a pair)' },
      { value: 'any', label: 'Any complete hand' },
    ],
  },
  { key: 'noFlowerBonus', label: 'No bonus tiles counts as 10 flowers (无花果)', type: 'bool', default: true },
  { key: 'robKongPaysAll', label: 'Robbed kong costs three shares', description: 'The player whose kong was robbed pays the full self-draw amount.', type: 'bool', default: false },
  { key: 'dealerRepeatsOnDraw', label: 'Dealer keeps the deal on a draw', type: 'bool', default: true },
  { key: 'startingPoints', label: 'Starting points', type: 'select', default: 1000, choices: [500, 1000, 2000].map((v) => ({ value: v, label: v.toLocaleString('en-US') })) },
];

export const shanghai: Variant = {
  id: 'shanghai',
  name: 'Shanghai',
  native: '上海麻将',
  tagline: 'Flowers and fences; win with a flush or all pungs',
  description:
    'Count flowers for bonus tiles, honor pungs and kongs. Each fan doubles your points up to the fence. By default, aim for one suit, All Pungs, Seven Pairs or a limit hand.',
  optionDefs,
  pointsLabel: 'pts',
  presets: [
    { id: 'standard', name: 'Qing-Hun-Peng (Full game)', description: 'Four wind rounds; flush, All Pungs or Seven Pairs required.', opts: {} },
    { id: 'quick', name: 'Quick (East round)', description: 'A single wind round.', opts: { length: 'east' } },
    { id: 'strict', name: 'Strict', description: 'No Seven Pairs or Thirteen Orphans. A robbed kong costs three shares.', opts: { requirement: 'strict', robKongPaysAll: true } },
    { id: 'open', name: 'Open hands', description: 'Any complete hand may win.', opts: { requirement: 'any', length: 'east' } },
  ],
  coreRules(opts: Record<string, OptionValue>): CoreRules {
    const op = opts as unknown as ShanghaiOpts;
    return {
      honors: true,
      bonusTiles: true,
      redFives: false,
      deadWall: 0,
      forms: { sevenPairs: op.requirement !== 'strict', thirteenOrphans: op.requirement !== 'strict' },
      chi: true,
      pon: true,
      kan: true,
      maxKans: 16,
      multiWin: 'headBump',
      tripleRonAbort: false,
      furiten: 'none',
      riichi: false,
      riichiCost: 0,
      kuikae: false,
      abortiveDraws: false,
      dora: false,
      kanDora: false,
      uraDora: false,
      kokushiRobsAnkan: false,
      bloodyBattle: false,
      missingSuit: false,
      exchangeThree: false,
      startingPoints: Number(op.startingPoints),
    };
  },
  evaluate,
  winTransfers,
  exhaustiveDraw,
  advance: (game, result) => windRoundAdvance(game, result, o(game).length === 'east' ? 1 : 4),
  standings: simpleStandings,
  handLabel: (g) => `${WINDS[g.roundWind % 4]} ${g.handNumber + 1}`,
};
