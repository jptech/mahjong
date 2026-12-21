/**
 * Riichi scoring — an independent, rules-first suite.
 *
 * Every expectation below was derived by hand from standard modern riichi rules
 * (Tenhou / Mahjong Soul style: open tanyao, red fives, double yakuman for 13-sided
 * kokushi / suuankou tanki / junsei chuuren / daisuushii, kazoe at 13 han, no kiriage,
 * double-wind pair = 4 fu), not from the engine's own code. The derivation is written
 * next to each case so a failure can be re-checked against the rules quickly.
 *
 * Conventions: `hand` excludes the winning tile; seat wind 0 = East (dealer); unless a
 * case says otherwise the winner sits South (seatWind 1) in the East round, so the only
 * value winds are South (seat) and East (round).
 *
 * Payments (value excludes honba / riichi sticks):
 *   base = fu · 2^(2+han), capped at 2000 (mangan); 6-7 han 3000, 8-10 han 4000,
 *   11-12 han 6000, 13+ / yakuman 8000 per multiple.
 *   ron:   non-dealer ceil100(4·base), dealer ceil100(6·base)
 *   tsumo: non-dealer ceil100(2·base) + 2·ceil100(base), dealer 3·ceil100(2·base)
 */
import { describe, expect, test } from 'bun:test';
import { scoreHand } from '../src/index.ts';
import type { HandSpec } from '../src/testing.ts';

interface Want {
  han?: number;
  fu?: number;
  yakuman?: number;
  value?: number;
  base?: number;
  /** Item keys that must be present. */
  has?: string[];
  /** Item keys that must be absent. */
  not?: string[];
  /** Exact values for specific items (e.g. dora counts). */
  items?: Record<string, number>;
}

const NON_DEALER = { seatWind: 1, roundWind: 0 } as const;

function score(spec: HandSpec) {
  const r = scoreHand(spec);
  if (!r) throw new Error(`not a complete hand: ${spec.hand} + ${spec.win} ${(spec.melds ?? []).join(' ')}`);
  return r;
}

function check(spec: HandSpec, want: Want) {
  const r = score(spec);
  const keys = r.items.map((i) => i.key);
  if (r.summary.fu !== undefined) {
    const subtotal = r.fuDetails!.reduce((n, part) => n + part.value, 0);
    expect(keys.includes('chiitoitsu') ? subtotal : Math.ceil(subtotal / 10) * 10).toBe(r.summary.fu);
  }
  const got: Record<string, unknown> = { valid: r.valid };
  const exp: Record<string, unknown> = { valid: true };
  if (want.han !== undefined) (got.han = r.summary.han), (exp.han = want.han);
  if (want.fu !== undefined) (got.fu = r.summary.fu), (exp.fu = want.fu);
  if (want.yakuman !== undefined) (got.yakuman = r.summary.yakuman), (exp.yakuman = want.yakuman);
  if (want.value !== undefined) (got.value = r.value), (exp.value = want.value);
  if (want.base !== undefined) (got.base = r.basePoints), (exp.base = want.base);
  for (const k of want.has ?? []) (got[`has:${k}`] = keys.includes(k)), (exp[`has:${k}`] = true);
  for (const k of want.not ?? []) (got[`not:${k}`] = !keys.includes(k)), (exp[`not:${k}`] = true);
  for (const [k, v] of Object.entries(want.items ?? {})) {
    got[`item:${k}`] = r.items.find((i) => i.key === k)?.value;
    exp[`item:${k}`] = v;
  }
  // Include the item list in the failure message to make diagnosis easy.
  expect({ ...got, items: r.items.map((i) => `${i.key}=${i.value}`).join(' ') }).toEqual({
    ...exp,
    items: expect.any(String),
  });
}

function invalid(spec: HandSpec) {
  const r = score(spec);
  expect({ valid: r.valid, items: r.items.map((i) => i.key) }).toEqual({ valid: false, items: expect.any(Array) });
}

// A riichi-able closed hand with a kanchan wait and no yaku of its own:
// 234m 678p 456s 1(2)3s 99p — no tanyao (1s/3s/9p), no pinfu (kanchan).
const KANCHAN = { hand: '234m678p456s13s99p', win: '2s' };
// A pinfu shape: 234m 678p 456s (1)23s 99p, ryanmen 1-4s, terminal so no tanyao.
const PINFU = { hand: '234m678p456s23s99p', win: '1s' };
// An open hand with no yaku: chi 234m + 678p 456s (1)23s 99p.
const OPEN_NOYAKU = { hand: '678p456s23s99p', win: '1s', melds: ['chi:234m'] };

// ───────────────────────────── 1-han yaku ─────────────────────────────

describe('1-han yaku', () => {
  test('the result explains the 32 fu before rounding a closed inside wait to 40', () => {
    const hand = score({ ...KANCHAN, ...NON_DEALER, riichi: true });
    expect(hand.fuDetails).toEqual([
      { name: 'Base', value: 20 },
      { name: 'Closed discard win', value: 10 },
      { name: 'Inside wait', value: 2 },
    ]);
    expect(hand.summary.fu).toBe(40);
  });

  test('riichi alone, closed ron kanchan: 20+10+2 = 32 → 40 fu, 1 han 40 fu = 1300', () => {
    check({ ...KANCHAN, ...NON_DEALER, riichi: true }, { han: 1, fu: 40, value: 1300, has: ['riichi'], not: ['pinfu', 'tanyao'] });
  });

  test('ippatsu: riichi + ippatsu, 2 han 40 fu = 2600', () => {
    check({ ...KANCHAN, ...NON_DEALER, riichi: true, ippatsu: true }, { han: 2, fu: 40, value: 2600, has: ['riichi', 'ippatsu'] });
  });

  test('menzen tsumo alone (dealer): 20+2 tsumo+2 kanchan = 24 → 30 fu, 1 han 30 fu = 500 all = 1500', () => {
    check({ ...KANCHAN, seatWind: 0, roundWind: 0, tsumo: true }, { han: 1, fu: 30, value: 1500, has: ['menzen_tsumo'] });
  });

  test('pinfu + riichi ron: 30 fu (20 + 10 menzen ron), 2 han 30 fu = 2000', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true }, { han: 2, fu: 30, value: 2000, has: ['riichi', 'pinfu'] });
  });

  test('pinfu ron alone is a valid 1 han 30 fu = 1000', () => {
    check({ ...PINFU, ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['pinfu'] });
  });

  test('pinfu tsumo is a flat 20 fu: tsumo + pinfu, 2 han 20 fu = 400/700 = 1500', () => {
    check({ ...PINFU, ...NON_DEALER, tsumo: true }, { han: 2, fu: 20, value: 1500, has: ['pinfu', 'menzen_tsumo'] });
  });

  test('dealer riichi pinfu tanyao tsumo: 4 han 20 fu = 2600 all = 7800', () => {
    // 234m 678p 456s 2(3)4s → win 2s on 34s (ryanmen 2-5), pair 88p.
    check(
      { hand: '234m678p456s34s88p', win: '2s', tsumo: true, riichi: true, seatWind: 0, roundWind: 0 },
      { han: 4, fu: 20, value: 7800, has: ['riichi', 'menzen_tsumo', 'pinfu', 'tanyao'] },
    );
  });

  test('pinfu allowed with a non-value (guest) wind pair', () => {
    // North pair for a South seat in the East round is worth nothing → still pinfu.
    check({ hand: '234m678p456s23s44z', win: '1s', ...NON_DEALER, riichi: true }, { han: 2, fu: 30, value: 2000, has: ['pinfu'] });
  });

  test('no pinfu with a dragon pair; pair is 2 fu: 20+10+2 = 32 → 40, riichi 1 han 40 fu = 1300', () => {
    check({ hand: '234m678p456s23s55z', win: '4s', ...NON_DEALER, riichi: true }, { han: 1, fu: 40, value: 1300, not: ['pinfu'] });
  });

  test('iipeikou alone, tanki: 20+10+2 = 32 → 40 fu, 1 han 40 fu = 1300', () => {
    check({ hand: '223344m678p456s9p', win: '9p', ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['iipeikou'], not: ['ryanpeikou'] });
  });

  test('closed tanyao on a shanpon ron (ron triplet counts open: 2 fu): 20+10+2 = 32 → 40, 1300', () => {
    check({ hand: '234m567p345s66s88s', win: '8s', ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['tanyao'], not: ['pinfu'] });
  });

  test('open tanyao (kuitan) with a ron triplet: 20+2 = 22 → 30 fu, 1 han 30 fu = 1000', () => {
    check({ hand: '567p345s66s88s', win: '8s', melds: ['chi:234m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['tanyao'] });
  });

  test('open tanyao is not a yaku when kuitan is off', () => {
    invalid({ hand: '567p345s66s88s', win: '8s', melds: ['chi:234m'], ...NON_DEALER, opts: { kuitan: false } });
  });

  test('white dragon pon: 20+4 = 24 → 30 fu, 1 han 30 fu = 1000', () => {
    check({ hand: '234m678p23s99p', win: '4s', melds: ['pon:555z'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['yakuhai_haku'] });
  });

  test('green dragon concealed triplet, closed ron: 20+10+8 = 38 → 40 fu, 1300', () => {
    check({ hand: '666z234m678p23s99p', win: '1s', ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['yakuhai_hatsu'] });
  });

  test('red dragon pon, open tsumo: 20+2+4 = 26 → 30 fu, 1 han 30 fu tsumo = 300/500 = 1100', () => {
    check(
      { hand: '234m678p23s99p', win: '4s', melds: ['pon:777z'], ...NON_DEALER, tsumo: true },
      { han: 1, fu: 30, value: 1100, has: ['yakuhai_chun'], not: ['menzen_tsumo'] },
    );
  });

  test('seat wind (West seat, East round): 1 han only', () => {
    check(
      { hand: '234m678p23s99p', win: '4s', melds: ['pon:333z'], seatWind: 2, roundWind: 0 },
      { han: 1, fu: 30, value: 1000, has: ['yakuhai_seat'], not: ['yakuhai_round'] },
    );
  });

  test('round wind (South round, West seat): 1 han only', () => {
    check(
      { hand: '234m678p23s99p', win: '4s', melds: ['pon:222z'], seatWind: 2, roundWind: 1 },
      { han: 1, fu: 30, value: 1000, has: ['yakuhai_round'], not: ['yakuhai_seat'] },
    );
  });

  test('double wind triplet (South seat, South round) is 2 han: 2 han 30 fu = 2000', () => {
    check(
      { hand: '234m678p23s99p', win: '4s', melds: ['pon:222z'], seatWind: 1, roundWind: 1 },
      { han: 2, fu: 30, value: 2000, has: ['yakuhai_seat', 'yakuhai_round'] },
    );
  });

  test('haitei (open tsumo on the last tile): 20+2 = 22 → 30 fu, 1100', () => {
    check({ ...OPEN_NOYAKU, ...NON_DEALER, tsumo: true, haitei: true }, { han: 1, fu: 30, value: 1100, has: ['haitei'] });
  });

  test('houtei (ron on the last discard), open no-fu ron → 30 fu, 1000', () => {
    check({ ...OPEN_NOYAKU, ...NON_DEALER, houtei: true }, { han: 1, fu: 30, value: 1000, has: ['houtei'] });
  });

  test('rinshan kaihou with an open kan: 20+2+8 = 30 fu, 1100', () => {
    check(
      { hand: '678p456s23s99p', win: '1s', melds: ['minkan:8888m'], ...NON_DEALER, tsumo: true, rinshan: true },
      { han: 1, fu: 30, value: 1100, has: ['rinshan'] },
    );
  });

  test('chankan (robbing a kan), open hand: 1 han 30 fu = 1000', () => {
    check({ ...OPEN_NOYAKU, ...NON_DEALER, chankan: true }, { han: 1, fu: 30, value: 1000, has: ['chankan'] });
  });
});

// ───────────────────────────── 2-han yaku ─────────────────────────────

describe('2-han yaku', () => {
  test('double riichi replaces riichi: 2 han 40 fu = 2600', () => {
    check({ ...KANCHAN, ...NON_DEALER, doubleRiichi: true }, { han: 2, fu: 40, value: 2600, has: ['double_riichi'], not: ['riichi'] });
  });

  test('chiitoitsu is a fixed 25 fu: 2 han 25 fu = 1600 (no yakuhai for a dragon pair)', () => {
    check({ hand: '1122m3344p5566s7z', win: '7z', ...NON_DEALER }, { han: 2, fu: 25, value: 1600, has: ['chiitoitsu'], not: ['yakuhai_chun'] });
  });

  test('chiitoitsu tsumo: 3 han 25 fu = 800/1600 = 3200', () => {
    check({ hand: '1122m3344p5566s7z', win: '7z', ...NON_DEALER, tsumo: true }, { han: 3, fu: 25, value: 3200, has: ['chiitoitsu', 'menzen_tsumo'] });
  });

  test('sanshoku closed with pinfu: 3 han 30 fu = 3900', () => {
    check({ hand: '123m123p23s789m55p', win: '1s', ...NON_DEALER }, { han: 3, fu: 30, value: 3900, has: ['sanshoku', 'pinfu'] });
  });

  test('sanshoku open is 1 han: open no-fu ron → 30 fu, 1000', () => {
    check({ hand: '123p23s789m55p', win: '1s', melds: ['chi:123m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['sanshoku'] });
  });

  test('ittsuu closed, tanki: 20+10+2 = 32 → 40 fu, 2 han 40 fu = 2600', () => {
    check({ hand: '123456789m234p5s', win: '5s', ...NON_DEALER }, { han: 2, fu: 40, value: 2600, has: ['ittsuu'] });
  });

  test('ittsuu open is 1 han: 20+2 tanki = 22 → 30 fu, 1000', () => {
    check({ hand: '123456m234p5s', win: '5s', melds: ['chi:789m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['ittsuu'] });
  });

  test('chanta closed: 20+10+8 (North triplet) = 38 → 40 fu, 2 han 40 fu = 2600', () => {
    check({ hand: '123m789p78s444z99m', win: '9s', ...NON_DEALER }, { han: 2, fu: 40, value: 2600, has: ['chanta'], not: ['junchan'] });
  });

  test('chanta open is 1 han: 20+8 = 28 → 30 fu, 1000', () => {
    check({ hand: '789p78s444z99m', win: '9s', melds: ['chi:123m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['chanta'] });
  });

  test('toitoi + tanyao: 20 + 2 + 2 (pons) + 4 (ankou) + 2 (ron triplet) = 30 fu, 3 han 30 fu = 3900', () => {
    check(
      { hand: '333s55m66p', win: '6p', melds: ['pon:222m', 'pon:888p'], ...NON_DEALER },
      { han: 3, fu: 30, value: 3900, has: ['toitoi', 'tanyao'], not: ['sanankou'] },
    );
  });

  test('sanankou closed ron on a run: 20+10+8+4+4 = 46 → 50 fu, 2 han 50 fu = 3200', () => {
    check({ hand: '111m444p777s23m99s', win: '4m', ...NON_DEALER }, { han: 2, fu: 50, value: 3200, has: ['sanankou'] });
  });

  test('ron on a shanpon makes that triplet open: only two concealed → no sanankou', () => {
    // 111m 444p concealed, 999s completed by ron (open, 4 fu), 234m, 77s.
    // riichi only: 20+10+8+4+4 = 46 → 50 fu, 1 han 50 fu = 1600.
    check({ hand: '111m444p234m77s99s', win: '9s', ...NON_DEALER, riichi: true }, { han: 1, fu: 50, value: 1600, not: ['sanankou'] });
  });

  test('same hand by tsumo: three concealed triplets → riichi + tsumo + sanankou = 4 han 50 fu → mangan 8000', () => {
    check(
      { hand: '111m444p234m77s99s', win: '9s', ...NON_DEALER, riichi: true, tsumo: true },
      { han: 4, fu: 50, value: 8000, has: ['sanankou'] },
    );
  });

  test('shanpon ron on 4 concealed triplets: toitoi + sanankou (not suuankou), 4 han 60 fu → mangan', () => {
    // 20 + 10 + 8 (111m) + 4 (444p) + 4 (777s) + 4 (999s by ron) + 2 (white pair) = 52 → 60.
    check(
      { hand: '111m444p777s99s55z', win: '9s', ...NON_DEALER },
      { han: 4, fu: 60, value: 8000, has: ['toitoi', 'sanankou'], not: ['suuankou', 'suuankou1'] },
    );
  });

  test('sanshoku doukou + tanyao: 20+2+4+4+2 = 32 → 40 fu, 3 han 40 fu = 5200', () => {
    check({ hand: '222p222s345m8p', win: '8p', melds: ['pon:222m'], ...NON_DEALER }, { han: 3, fu: 40, value: 5200, has: ['sanshoku_doukou', 'tanyao'] });
  });

  test('sankantsu + tanyao: 20 + 8 + 16 + 8 + 2 = 54 → 60 fu, 3 han 60 fu = 7700 (no kiriage)', () => {
    check(
      { hand: '567m8s', win: '8s', melds: ['minkan:2222m', 'ankan:3333p', 'minkan:4444s'], ...NON_DEALER },
      { han: 3, fu: 60, value: 7700, has: ['sankantsu', 'tanyao'] },
    );
  });

  test('shousangen + two dragon triplets: 4 han; 20+4+4+2 = 30 fu → 7700 non-dealer', () => {
    check(
      { hand: '77z234m67p', win: '8p', melds: ['pon:555z', 'pon:666z'], ...NON_DEALER },
      { han: 4, fu: 30, value: 7700, has: ['shousangen', 'yakuhai_haku', 'yakuhai_hatsu'], not: ['yakuhai_chun'] },
    );
  });

  test('same shousangen hand as dealer: 4 han 30 fu = 11600', () => {
    check({ hand: '77z234m67p', win: '8p', melds: ['pon:555z', 'pon:666z'], seatWind: 0, roundWind: 0 }, { han: 4, fu: 30, value: 11600 });
  });

  test('honroutou + toitoi: 20 + 4 + 4 + 8 + 4 = 40 fu, 4 han → mangan 8000', () => {
    check(
      { hand: '111s99s44z', win: '9s', melds: ['pon:111m', 'pon:999p'], ...NON_DEALER },
      { han: 4, fu: 40, value: 8000, has: ['honroutou', 'toitoi'], not: ['chanta'] },
    );
  });

  test('honroutou + chiitoitsu: 4 han 25 fu = 6400', () => {
    check({ hand: '1199m1199p11s22z3z', win: '3z', ...NON_DEALER }, { han: 4, fu: 25, value: 6400, has: ['honroutou', 'chiitoitsu'] });
  });
});

// ───────────────────────────── 3- and 6-han yaku ─────────────────────────────

describe('3-han and 6-han yaku', () => {
  test('junchan closed, penchan: 20+10+2 = 32 → 40 fu, 3 han 40 fu = 5200', () => {
    check({ hand: '123m789p789s11s12p', win: '3p', ...NON_DEALER }, { han: 3, fu: 40, value: 5200, has: ['junchan'], not: ['chanta'] });
  });

  test('junchan open is 2 han: 20+2 = 22 → 30 fu, 2000', () => {
    check({ hand: '789p789s11s12p', win: '3p', melds: ['chi:123m'], ...NON_DEALER }, { han: 2, fu: 30, value: 2000, has: ['junchan'] });
  });

  test('ryanpeikou beats chiitoitsu: 3 han 40 fu (tanki) = 5200, not 2 han 25 fu = 1600', () => {
    check(
      { hand: '112233m778899p5s', win: '5s', ...NON_DEALER },
      { han: 3, fu: 40, value: 5200, has: ['ryanpeikou'], not: ['chiitoitsu', 'iipeikou'] },
    );
  });

  test('ryanpeikou + tanyao reaches mangan (4 han 40 fu)', () => {
    check({ hand: '223344m556677p8s', win: '8s', ...NON_DEALER }, { han: 4, fu: 40, value: 8000, has: ['ryanpeikou', 'tanyao'], not: ['chiitoitsu'] });
  });

  test('honitsu closed: 20+10+8 (North) +4 (111m by ron) = 42 → 50 fu, 3 han 50 fu = 6400', () => {
    check({ hand: '234m678m444z55m11m', win: '1m', ...NON_DEALER }, { han: 3, fu: 50, value: 6400, has: ['honitsu'] });
  });

  test('honitsu open is 2 han: 20+8+4 = 32 → 40 fu, 2 han 40 fu = 2600', () => {
    check({ hand: '678m444z55m11m', win: '1m', melds: ['chi:234m'], ...NON_DEALER }, { han: 2, fu: 40, value: 2600, has: ['honitsu'] });
  });

  test('chinitsu closed: 6 han → haneman 12000 non-dealer, 18000 dealer', () => {
    const h = { hand: '11s234s345s666s79s', win: '8s' };
    check({ ...h, ...NON_DEALER }, { han: 6, fu: 40, value: 12000, base: 3000, has: ['chinitsu'], not: ['honitsu'] });
    check({ ...h, seatWind: 0, roundWind: 0 }, { han: 6, value: 18000 });
  });

  test('chinitsu open is 5 han → mangan 8000; dealer tsumo 4000 all = 12000', () => {
    const h = { hand: '11s345s666s79s', win: '8s', melds: ['chi:234s'] };
    check({ ...h, ...NON_DEALER }, { han: 5, value: 8000, base: 2000, has: ['chinitsu'] });
    check({ ...h, seatWind: 0, roundWind: 0, tsumo: true }, { han: 5, value: 12000 });
  });
});

// ───────────────────────────── Fu edge cases ─────────────────────────────

describe('fu', () => {
  test('closed tsumo +2 fu crosses a rounding boundary: 20+2+8+2 = 32 → 40, 2 han 40 fu tsumo = 700/1300 = 2700', () => {
    check({ hand: '444z13s234m678p99p', win: '2s', ...NON_DEALER, riichi: true, tsumo: true }, { han: 2, fu: 40, value: 2700 });
  });

  test('open hand with no fu (all runs, ryanmen) still scores 30 fu', () => {
    check({ hand: '567p345s66s78s', win: '6s', melds: ['chi:234m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['tanyao'], not: ['pinfu'] });
  });

  test('closed terminal kan (ankan 9999m) = 32 fu: 20+10+32 = 62 → 70, riichi 1 han 70 fu = 2300', () => {
    check({ hand: '234p678s23s55m', win: '4s', melds: ['ankan:9999m'], ...NON_DEALER, riichi: true }, { han: 1, fu: 70, value: 2300, has: ['riichi'], not: ['pinfu'] });
  });

  test('open honor kan (minkan of green dragon) = 16 fu: 20+16 = 36 → 40, 1300', () => {
    check({ hand: '234p678s23s55m', win: '4s', melds: ['minkan:6666z'], ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['yakuhai_hatsu'] });
  });

  test('added kan (kakan) of simples = 8 fu: 20+8+4 (concealed 666s) = 32 → 40, open tanyao 1300', () => {
    check({ hand: '666s23s55m', win: '4s', melds: ['kakan:7777m', 'chi:234p'], ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['tanyao'] });
  });

  test('seat-wind pair = 2 fu: 20+10+8+2 = 40 fu, riichi 1300', () => {
    check({ hand: '999m678p456s23s22z', win: '1s', seatWind: 1, roundWind: 0, riichi: true }, { han: 1, fu: 40, value: 1300 });
  });

  test('round-wind pair = 2 fu: 20+10+8+2 = 40 fu, riichi 1300', () => {
    check({ hand: '999m678p456s23s11z', win: '1s', seatWind: 1, roundWind: 0, riichi: true }, { han: 1, fu: 40, value: 1300 });
  });

  test('double-wind pair = 4 fu by default: 20+10+8+4 = 42 → 50, riichi 1 han 50 fu = 1600', () => {
    check({ hand: '999m678p456s23s22z', win: '1s', seatWind: 1, roundWind: 1, riichi: true }, { han: 1, fu: 50, value: 1600 });
  });

  test('double-wind pair = 2 fu with the option: 40 fu → 1300', () => {
    check({ hand: '999m678p456s23s22z', win: '1s', seatWind: 1, roundWind: 1, riichi: true, opts: { doubleWindFu: 2 } }, { han: 1, fu: 40, value: 1300 });
  });
});

// ───────────────────────────── Interpretation ─────────────────────────────

describe('choosing the best interpretation', () => {
  test('111222333m as triplets (sanankou 2 han 50 fu = 3200) beats runs (iipeikou 1 han 40 fu)', () => {
    // Triplets: 20+10+8+4+4+2 (red pair)+2 (tanki) = 50.
    check({ hand: '111222333m456p7z', win: '7z', ...NON_DEALER }, { han: 2, fu: 50, value: 3200, has: ['sanankou'], not: ['iipeikou'] });
  });

  test('ryanmen reading (pinfu) beats penchan reading: 12345m + 3m → riichi pinfu 2 han 30 fu = 2000', () => {
    check({ hand: '12345m678p234s99s', win: '3m', ...NON_DEALER, riichi: true }, { han: 2, fu: 30, value: 2000, has: ['pinfu'] });
  });

  test('penchan reading (+2 fu) beats ryanmen when there is no pinfu: 56789m + 7m → 50 fu = 1600', () => {
    // Ryanmen: 20+10+4+4+2 = 40. Penchan (89+7): 42 → 50.
    check({ hand: '222p777s55z56789m', win: '7m', ...NON_DEALER, riichi: true }, { han: 1, fu: 50, value: 1600 });
  });
});

// ───────────────────────────── Dora ─────────────────────────────

describe('dora, red fives, ura', () => {
  test('one dora: riichi pinfu + dora 1 = 3 han 30 fu = 3900', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true, dora: '1m' }, { han: 3, fu: 30, value: 3900, items: { dora: 1 } });
  });

  test('two indicators: 4 han 30 fu = 7700 non-dealer; dealer 11600', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true, dora: '1m3m' }, { han: 4, fu: 30, value: 7700, items: { dora: 2 } });
    check({ ...PINFU, seatWind: 0, roundWind: 0, riichi: true, dora: '1m3m' }, { han: 4, fu: 30, value: 11600 });
  });

  test('indicator wrap: 7z → white dragon (×3), 8p → 9p (×2); haku + 5 dora = 6 han = 12000', () => {
    check(
      { hand: '234m678p23s99p', win: '4s', melds: ['pon:555z'], ...NON_DEALER, dora: '7z8p' },
      { han: 6, value: 12000, items: { dora: 5 }, has: ['yakuhai_haku'] },
    );
  });

  test('red five counts as aka and as a regular dora five: pinfu + dora 1 + aka 1 = 3 han 30 fu = 3900', () => {
    check({ hand: '340m678p456s23s99p', win: '1s', ...NON_DEALER, dora: '4m' }, { han: 3, fu: 30, value: 3900, items: { dora: 1, aka: 1 } });
  });

  test('red fives are not counted when the option is off', () => {
    check({ hand: '340m678p456s23s99p', win: '1s', ...NON_DEALER, riichi: true, opts: { redFives: false } }, { han: 2, fu: 30, value: 2000, not: ['aka'] });
  });

  test('ura dora with riichi: riichi pinfu + ura 2 (9p) = 4 han 30 fu = 7700', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true, ura: '8p' }, { han: 4, fu: 30, value: 7700, items: { ura: 2 } });
  });

  test('ura dora is ignored without riichi', () => {
    check({ hand: '567p345s66s78s', win: '6s', melds: ['chi:234m'], ...NON_DEALER, ura: '1m' }, { han: 1, fu: 30, value: 1000, not: ['ura'] });
  });

  test('dora alone is not a yaku (closed ron with 3 dora but no yaku)', () => {
    invalid({ ...KANCHAN, ...NON_DEALER, dora: '8p' });
  });

  test('no yaku at all → invalid (closed ron, open ron)', () => {
    invalid({ ...KANCHAN, ...NON_DEALER });
    invalid({ ...OPEN_NOYAKU, ...NON_DEALER });
    invalid({ ...OPEN_NOYAKU, ...NON_DEALER, dora: '1m' });
  });
});

// ───────────────────────────── Yakuman ─────────────────────────────

describe('yakuman', () => {
  test('kokushi 13-sided wait is a double yakuman: 64000 ron (32000 with doubles off)', () => {
    const h = { hand: '19m19p19s1234567z', win: '1m', ...NON_DEALER };
    check(h, { yakuman: 2, value: 64000, has: ['kokushi13'] });
    check({ ...h, opts: { doubleYakuman: false } }, { yakuman: 1, value: 32000 });
  });

  test('kokushi single wait: 32000 ron', () => {
    check({ hand: '19m19p19s1234566z', win: '7z', ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['kokushi'], not: ['kokushi13'] });
  });

  test('suuankou by tsumo on a shanpon: single yakuman, 8000/16000 = 32000', () => {
    check({ hand: '111m444p777s99s55z', win: '9s', ...NON_DEALER, tsumo: true }, { yakuman: 1, value: 32000, has: ['suuankou'] });
  });

  test('suuankou tanki is a double yakuman even by ron: 64000 (32000 with doubles off)', () => {
    const h = { hand: '111m444p777s999s5z', win: '5z', ...NON_DEALER };
    check(h, { yakuman: 2, value: 64000, has: ['suuankou1'] });
    check({ ...h, opts: { doubleYakuman: false } }, { yakuman: 1, value: 32000 });
  });

  test('daisangen: 32000', () => {
    check({ hand: '777z234m1p', win: '1p', melds: ['pon:555z', 'pon:666z'], ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['daisangen'] });
  });

  test('shousuushii: 32000', () => {
    check({ hand: '333z44z23m', win: '4m', melds: ['pon:111z', 'pon:222z'], ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['shousuushii'] });
  });

  test('daisuushii is a double yakuman: 64000 (32000 with doubles off)', () => {
    const h = { hand: '333z444z5m', win: '5m', melds: ['pon:111z', 'pon:222z'], ...NON_DEALER };
    check(h, { yakuman: 2, value: 64000, has: ['daisuushii'], not: ['shousuushii'] });
    check({ ...h, opts: { doubleYakuman: false } }, { yakuman: 1, value: 32000 });
  });

  test('tsuuiisou (standard shape): 32000', () => {
    check({ hand: '222z555z66z77z', win: '7z', melds: ['pon:111z'], ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['tsuuiisou'] });
  });

  test('tsuuiisou in seven-pairs form: 32000', () => {
    check({ hand: '1122334455667z', win: '7z', ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['tsuuiisou'] });
  });

  test('yakuman stack: daisangen + tsuuiisou = 64000', () => {
    check({ hand: '777z111z2z', win: '2z', melds: ['pon:555z', 'pon:666z'], ...NON_DEALER }, { yakuman: 2, value: 64000, has: ['daisangen', 'tsuuiisou'] });
  });

  test('chinroutou: 32000', () => {
    check({ hand: '999m111p99p11s', win: '9p', melds: ['pon:111m'], ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['chinroutou'] });
  });

  test('ryuuiisou with green dragon: 32000', () => {
    check({ hand: '223344s666s888s6z', win: '6z', ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['ryuuiisou'] });
  });

  test('ryuuiisou without green dragon still counts (Tenhou): 32000', () => {
    check({ hand: '223344s666s888s4s', win: '4s', ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['ryuuiisou'] });
  });

  test('chuuren (not nine-sided): single yakuman 32000', () => {
    check({ hand: '1112345678899m', win: '9m', ...NON_DEALER }, { yakuman: 1, value: 32000, has: ['chuuren'], not: ['chuuren9'] });
  });

  test('junsei chuuren (nine-sided): double yakuman 64000 (32000 with doubles off)', () => {
    const h = { hand: '1112345678999m', win: '5m', ...NON_DEALER };
    check(h, { yakuman: 2, value: 64000, has: ['chuuren9'] });
    check({ ...h, opts: { doubleYakuman: false } }, { yakuman: 1, value: 32000 });
  });

  test('suukantsu: 32000', () => {
    check(
      { hand: '5p', win: '5p', melds: ['ankan:1111m', 'minkan:2222p', 'minkan:3333s', 'kakan:4444s'], ...NON_DEALER },
      { yakuman: 1, value: 32000, has: ['suukantsu'] },
    );
  });

  test('tenhou: dealer yakuman tsumo, 16000 all = 48000', () => {
    check({ hand: '123m456p789s234s5z', win: '5z', seatWind: 0, roundWind: 0, tsumo: true, tenhou: true }, { yakuman: 1, value: 48000, has: ['tenhou'] });
  });

  test('chiihou: non-dealer yakuman tsumo, 8000/16000 = 32000', () => {
    check({ hand: '123m456p789s234s5z', win: '5z', ...NON_DEALER, tsumo: true, chiihou: true }, { yakuman: 1, value: 32000, has: ['chiihou'] });
  });
});

// ───────────────────────────── Limits & payment table ─────────────────────────────

describe('limits and payments', () => {
  // riichi + tsumo + chinitsu = 8 han; 5s indicator → 666s = 3 dora; 3s indicator → 4s ×2.
  const CHIN = { hand: '11s234s345s666s79s', win: '8s', ...NON_DEALER, riichi: true, tsumo: true };

  test('baiman (8 han) non-dealer tsumo: 4000/8000 = 16000', () => {
    check(CHIN, { han: 8, value: 16000, base: 4000 });
  });

  test('sanbaiman (11 han) non-dealer tsumo: 6000/12000 = 24000', () => {
    check({ ...CHIN, dora: '5s' }, { han: 11, value: 24000, base: 6000 });
  });

  test('kazoe yakuman at 13 han: 8000/16000 = 32000; sanbaiman when kazoe is off', () => {
    check({ ...CHIN, dora: '5s3s' }, { value: 32000, base: 8000 });
    check({ ...CHIN, dora: '5s3s', opts: { kazoe: false } }, { value: 24000, base: 6000 });
  });

  test('kiriage off by default; on, 3 han 60 fu and 4 han 30 fu round up to mangan', () => {
    const sankan = { hand: '567m8s', win: '8s', melds: ['minkan:2222m', 'ankan:3333p', 'minkan:4444s'], ...NON_DEALER };
    check({ ...sankan, opts: { kiriage: true } }, { han: 3, fu: 60, value: 8000 });
    const shou = { hand: '77z234m67p', win: '8p', melds: ['pon:555z', 'pon:666z'], ...NON_DEALER };
    check({ ...shou, opts: { kiriage: true } }, { han: 4, fu: 30, value: 8000 });
  });

  test('base points are fu·2^(2+han) below the limit', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true }, { base: 480 }); // 30·16
    check({ hand: '1122m3344p5566s7z', win: '7z', ...NON_DEALER }, { base: 400 }); // 25·16
    check({ ...KANCHAN, ...NON_DEALER, riichi: true }, { base: 320 }); // 40·8
  });
});

// ───────────────────────────── Harder edge cases ─────────────────────────────

describe('edge cases', () => {
  test('ron tile placed in a run keeps the triplet concealed: 11123m + 1m → 111 + 123, sanankou 3200', () => {
    // 111m stays concealed (the ron 1m completes 23m), so 111m 444p 777s are three ankou.
    check({ hand: '111m444p777s23m99s', win: '1m', ...NON_DEALER }, { han: 2, fu: 50, value: 3200, has: ['sanankou'] });
  });

  test('111222333m by tsumo: sanankou + tsumo 3 han 50 fu = 1600/3200 = 6400', () => {
    // 20+2+8+4+4+2 (red pair)+2 (tanki) = 42 → 50.
    check({ hand: '111222333m456p7z', win: '7z', ...NON_DEALER, tsumo: true }, { han: 3, fu: 50, value: 6400, has: ['sanankou', 'menzen_tsumo'] });
  });

  test('222333444m triplets (sanankou + tanyao, 50 fu = 6400) beat runs (pinfu + iipeikou + tanyao, 30 fu = 3900)', () => {
    check({ hand: '222333444m66p67s', win: '5s', ...NON_DEALER }, { han: 3, fu: 50, value: 6400, has: ['sanankou', 'tanyao'], not: ['pinfu'] });
  });

  test('iipeikou does not count in an open hand', () => {
    check({ hand: '234m678p67s55p', win: '5s', melds: ['chi:234m'], ...NON_DEALER }, { han: 1, fu: 30, value: 1000, has: ['tanyao'], not: ['iipeikou'] });
  });

  test('open hand whose only "value" is a dragon pair has no yaku', () => {
    invalid({ hand: '678p456s23s55z', win: '1s', melds: ['chi:234m'], ...NON_DEALER, dora: '4z' });
  });

  test('four of a kind is not two pairs for chiitoitsu', () => {
    const r = scoreHand({ hand: '1111m3344p5566s7z', win: '7z', ...NON_DEALER });
    expect(r === null || r.valid === false).toBe(true);
  });

  test('chiitoitsu + tanyao + dora on a pair: 2+1+2 = 5 han → mangan 8000', () => {
    check({ hand: '2233m4466p5588s7s', win: '7s', ...NON_DEALER, dora: '1m' }, { han: 5, value: 8000, items: { dora: 2 }, has: ['chiitoitsu', 'tanyao'] });
  });

  test('ankan keeps the hand closed: menzen tsumo + rinshan, tsumo fu counted on rinshan (Tenhou)', () => {
    // 20 + 2 (tsumo) + 16 (simple ankan) + 4 (333p ankou) = 42 → 50; 2 han 50 fu tsumo = 800/1600 = 3200.
    check(
      { hand: '333p678s23s99p', win: '4s', melds: ['ankan:2222m'], ...NON_DEALER, tsumo: true, rinshan: true },
      { han: 2, fu: 50, value: 3200, has: ['menzen_tsumo', 'rinshan'] },
    );
  });

  test('suuankou including an ankan, by tsumo: 32000', () => {
    check({ hand: '444p777s99s55z', win: '9s', melds: ['ankan:1111m'], ...NON_DEALER, tsumo: true }, { yakuman: 1, value: 32000, has: ['suuankou'] });
  });

  test('100 fu: riichi + two terminal ankan + double-wind pair: 20+10+32+32+4+2 = 100, 1 han 100 fu = 3200', () => {
    check(
      { hand: '234s13s22z', win: '2s', melds: ['ankan:1111m', 'ankan:9999p'], seatWind: 1, roundWind: 1, riichi: true },
      { han: 1, fu: 100, value: 3200, not: ['sanankou', 'chanta'] },
    );
  });

  test('kan dora: ankan of red-five pins with a 4p indicator → dora 4 + aka 1; riichi 6 han = 12000', () => {
    check(
      { hand: '234m678s23s99p', win: '1s', melds: ['ankan:0555p'], ...NON_DEALER, riichi: true, dora: '4p' },
      { han: 6, value: 12000, items: { dora: 4, aka: 1 } },
    );
  });

  test('red five inside an open pon counts: tanyao + aka = 2 han 30 fu = 2000', () => {
    check({ hand: '234m678p34s88p', win: '2s', melds: ['pon:055s'], ...NON_DEALER }, { han: 2, fu: 30, value: 2000, items: { aka: 1 } });
  });

  test('multiple ura indicators: riichi pinfu + ura 3 = 5 han → mangan 8000', () => {
    check({ ...PINFU, ...NON_DEALER, riichi: true, ura: '8p1m' }, { han: 5, value: 8000, items: { ura: 3 } });
  });

  test('dora does not add to a yakuman', () => {
    check({ hand: '19m19p19s1234566z', win: '7z', ...NON_DEALER, dora: '8m', riichi: true }, { yakuman: 1, value: 32000 });
  });

  test('kokushi by dealer tsumo: 16000 all = 48000', () => {
    check({ hand: '19m19p19s1234566z', win: '7z', seatWind: 0, roundWind: 0, tsumo: true }, { yakuman: 1, value: 48000 });
  });

  test('daisuushii + tsuuiisou = triple yakuman (96000)', () => {
    check(
      { hand: '333z444z5z', win: '5z', melds: ['pon:111z', 'pon:222z'], ...NON_DEALER },
      { yakuman: 3, value: 96000, has: ['daisuushii', 'tsuuiisou'] },
    );
  });

  test('stacked yakuman still stack when double yakuman is off', () => {
    check(
      { hand: '777z111z2z', win: '2z', melds: ['pon:555z', 'pon:666z'], ...NON_DEALER, opts: { doubleYakuman: false } },
      { yakuman: 2, value: 64000 },
    );
  });

  test('junsei chuuren on a terminal: 1112345678999m + 1m is still nine-sided (double)', () => {
    check({ hand: '1112345678999m', win: '1m', ...NON_DEALER }, { yakuman: 2, value: 64000, has: ['chuuren9'] });
  });

  test('chuuren needs a closed hand: the open version is chinitsu (5) + open ittsuu (1) = 6 han', () => {
    // chi 123m + 456m 789m 999m + 11m pair.
    check({ hand: '1145678999m', win: '9m', melds: ['chi:123m'], ...NON_DEALER }, { han: 6, value: 12000, not: ['chuuren', 'chuuren9'], has: ['chinitsu', 'ittsuu'] });
  });

  test('a red (non-green) sou tile breaks ryuuiisou', () => {
    const r = score({ hand: '223344s555s888s6z', win: '6z', ...NON_DEALER });
    expect(r.items.map((i) => i.key)).not.toContain('ryuuiisou');
  });

  test('renhou per option: off → no yaku; yakuman → 32000; mangan → 8000', () => {
    invalid({ ...KANCHAN, ...NON_DEALER, renhou: true });
    check({ ...KANCHAN, ...NON_DEALER, renhou: true, opts: { renhou: 'yakuman' } }, { yakuman: 1, value: 32000, has: ['renhou'] });
    check({ ...KANCHAN, ...NON_DEALER, renhou: true, opts: { renhou: 'mangan' } }, { value: 8000, has: ['renhou'] });
  });

  test('haitei stacks with menzen tsumo on a closed pinfu tsumo: 3 han 20 fu = 700/1300 = 2700', () => {
    check({ ...PINFU, ...NON_DEALER, tsumo: true, haitei: true }, { han: 3, fu: 20, value: 2700, has: ['haitei', 'menzen_tsumo', 'pinfu'] });
  });
});

describe('dealer payment rows', () => {
  test('1 han 30 fu dealer ron = 1500', () => {
    check({ hand: '567p345s66s88s', win: '8s', melds: ['chi:234m'], seatWind: 0, roundWind: 0 }, { han: 1, fu: 30, value: 1500 });
  });
  test('1 han 40 fu dealer ron = 2000', () => {
    check({ ...KANCHAN, seatWind: 0, roundWind: 0, riichi: true }, { han: 1, fu: 40, value: 2000 });
  });
  test('2 han 25 fu dealer ron = 2400', () => {
    check({ hand: '1122m3344p5566s7z', win: '7z', seatWind: 0, roundWind: 0 }, { han: 2, fu: 25, value: 2400 });
  });
  test('3 han 30 fu dealer ron = 5800', () => {
    check({ hand: '123m123p23s789m55p', win: '1s', seatWind: 0, roundWind: 0 }, { han: 3, fu: 30, value: 5800 });
  });
  test('3 han 40 fu dealer ron = 7700', () => {
    check({ hand: '123m789p789s11s12p', win: '3p', seatWind: 0, roundWind: 0 }, { han: 3, fu: 40, value: 7700 });
  });
  test('2 han 30 fu dealer tsumo = 1000 all = 3000', () => {
    check({ ...KANCHAN, seatWind: 0, roundWind: 0, riichi: true, tsumo: true }, { han: 2, fu: 30, value: 3000 });
  });
  test('3 han 30 fu non-dealer tsumo = 1000/2000 = 4000', () => {
    check({ ...KANCHAN, ...NON_DEALER, riichi: true, ippatsu: true, tsumo: true }, { han: 3, fu: 30, value: 4000 });
  });
  test('1 han 100 fu dealer ron = 4800', () => {
    check(
      { hand: '234s13s22z', win: '2s', melds: ['ankan:1111m', 'ankan:9999p'], seatWind: 0, roundWind: 0, riichi: true },
      // East seat/round: 22z (South) is a guest wind pair → 20+10+32+32+2 = 96 → 100.
      { han: 1, fu: 100, value: 4800 },
    );
  });
});

describe('wait classification and more combinations', () => {
  test('shanpon ron on a dragon makes that triplet open (4 fu): 20+10+4 (222p) +4 = 38 → 40, haku 1300', () => {
    // Counting it concealed (8 fu) would give 42 → 50.
    check({ hand: '222p678p456s55z99m', win: '5z', ...NON_DEALER }, { han: 1, fu: 40, value: 1300, has: ['yakuhai_haku'] });
  });

  test('89 + 7 is penchan (no pinfu): riichi 1 han 40 fu = 1300', () => {
    check({ hand: '123m456p234s89m55p', win: '7m', ...NON_DEALER, riichi: true }, { han: 1, fu: 40, value: 1300, not: ['pinfu'] });
  });

  test('78 + 9 is ryanmen (pinfu): riichi pinfu 2000', () => {
    check({ hand: '234m678p456s78s99p', win: '9s', ...NON_DEALER, riichi: true }, { han: 2, fu: 30, value: 2000, has: ['pinfu'] });
  });

  test('chiitoitsu + honitsu: 5 han 25 fu → mangan 8000', () => {
    check({ hand: '1133m5577m99m11z2z', win: '2z', ...NON_DEALER }, { han: 5, fu: 25, value: 8000, has: ['chiitoitsu', 'honitsu'] });
  });

  test('chiitoitsu + chinitsu: 8 han → baiman 16000', () => {
    // 11 22 33 44 55 77 99 m — no standard reading exists.
    check({ hand: '1122334455779m', win: '9m', ...NON_DEALER }, { han: 8, fu: 25, value: 16000, has: ['chiitoitsu', 'chinitsu'] });
  });

  test('riichi ippatsu tsumo pinfu tanyao iipeikou + dora 1 = 7 han → haneman 3000/6000 = 12000', () => {
    // 234m 234m 678p (3)45s 88p; indicator 5p → 6p, one in 678p.
    check(
      { hand: '223344m678p45s88p', win: '3s', ...NON_DEALER, riichi: true, ippatsu: true, tsumo: true, dora: '5p' },
      { han: 7, fu: 20, value: 12000, has: ['riichi', 'ippatsu', 'menzen_tsumo', 'pinfu', 'tanyao', 'iipeikou'], items: { dora: 1 } },
    );
  });

  test('dealer yakuman rows: kokushi ron 48000; 13-sided kokushi tsumo 96000', () => {
    check({ hand: '19m19p19s1234566z', win: '7z', seatWind: 0, roundWind: 0 }, { yakuman: 1, value: 48000 });
    check({ hand: '19m19p19s1234567z', win: '7z', seatWind: 0, roundWind: 0, tsumo: true }, { yakuman: 2, value: 96000 });
  });

  test('double east triplet for the dealer in the East round: 2 han 30 fu dealer ron = 2900', () => {
    // open: 20 + 4 (open honor triplet) + 2 (kanchan) = 26 → 30.
    check({ hand: '678p456s13s99p', win: '2s', melds: ['pon:111z'], seatWind: 0, roundWind: 0 }, { han: 2, fu: 30, value: 2900, has: ['yakuhai_seat', 'yakuhai_round'] });
  });
});

describe('yakuman vs counted yakuman', () => {
  test('a true yakuman reading is preferred over an equal-paying kazoe reading', () => {
    // 111222333m 444p 55p by tsumo: triplets → suuankou (single, shanpon).
    // Runs (123m×3) → riichi + tsumo + iipeikou + 12 dora = 15 han → kazoe; both pay 8000 base.
    const spec = { hand: '111222333m44p55p', win: '4p', ...NON_DEALER, riichi: true, tsumo: true, dora: '9m1m2m3p' };
    check(spec, { yakuman: 1, value: 32000, base: 8000, has: ['suuankou'], not: ['dora', 'iipeikou'] });
    expect(score(spec).title).toBe('Yakuman');
  });
});
