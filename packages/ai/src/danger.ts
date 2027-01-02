/**
 * Deal-in danger estimation from public information: genbutsu (safe tiles), suji, kabe (walls of
 * visible tiles), honor counting and dora. Values are relative scores where 0 is perfectly safe.
 */
import { doraFromIndicator, kindOf, type Kind, type PlayerView, type Seat } from '@mahjong/engine';
import { rulesOf, type Seen } from './analysis.ts';

export interface Threat {
  seat: Seat;
  /** 0..1 weight of how dangerous this player is right now. */
  level: number;
  /** Kinds certainly safe against this player. */
  safe: Set<Kind>;
  /** The suit their open sets point to, when they look like a flush in the making. */
  flush: number | null;
}

export function assessThreats(view: PlayerView, me: Seat): Threat[] {
  const threats: Threat[] = [];
  // Only an added kong can be robbed here. Discarding into an open hand is harmless.
  const rules = rulesOf(view);
  if (rules.noDiscardWins) return threats;
  // only where a player may not win on their own discards is a discarded tile proof of safety
  const furiten = rules.furiten === 'full';
  for (const p of view.players) {
    // an open hand is no guesswork: `openWaits` names the tiles to keep
    if (p.seat === me || p.won || p.reveal) continue;
    let level = 0;
    const openMelds = p.melds.filter((m) => m.type !== 'ankan').length;
    if (p.riichi) level = 1;
    else if (openMelds >= 3) level = 0.6;
    else if (openMelds === 2) level = 0.25;
    // A flush in the making: at least two open sets in one suit, nothing in another, and they
    // are not throwing that suit away. One suited set beside an honor set says too little.
    let flush: number | null = null;
    if (!p.riichi && openMelds >= 2) {
      const open = p.melds.filter((m) => m.type !== 'ankan');
      const suited = open.map((m) => kindOf(m.tiles[0]!)).filter((k) => k < 27).map((k) => Math.floor(k / 9));
      const suit = suited[0];
      if (suit !== undefined && suited.length >= 2 && suited.every((s) => s === suit)) {
        const shed = p.discards.filter((d) => kindOf(d.tile) < 27 && Math.floor(kindOf(d.tile) / 9) === suit).length;
        if (shed <= 1) {
          flush = suit;
          level = Math.max(level, 0.6);
        }
      }
    }
    // open sets in the first few turns are seldom a ready hand yet
    if (!p.riichi && p.discards.length < 6) level *= 0.5;
    // On the last discard even a closed hand can win, including on the last-discard bonus.
    if (!view.wall.remaining || view.fourKansAbort) level = Math.max(level, 0.25);
    if (p.wind === 0) level *= 1.15;
    // everyone pays for every win here, and a hand with no calls cannot win
    if (view.variant === 'wuhan') level *= openMelds ? 0.4 : 0;
    if (level <= 0) continue;
    const safe = new Set<Kind>();
    if (furiten) {
      for (const d of p.discards) safe.add(kindOf(d.tile));
      // tiles passed by everyone after the riichi declaration
      if (p.riichi) {
        const declaredSeq = p.discards[p.riichi.discardIndex]?.seq ?? Infinity;
        for (const q of view.players) {
          if (q.seat === p.seat) continue;
          for (const d of q.discards) if (d.seq > declaredSeq) safe.add(kindOf(d.tile));
        }
      }
    }
    threats.push({ seat: p.seat, level: Math.min(1.2, level), safe, flush });
  }
  return threats;
}

/** Danger of discarding kind `k` against one threat. */
export function tileDanger(view: PlayerView, k: Kind, threat: Threat, seen: Seen): number {
  if (threat.safe.has(k)) return 0;
  const unseen = seen.unseen[k]!;
  let d: number;
  if (k >= 27) {
    // honors: only tanki / shanpon waits
    d = unseen === 0 ? 0 : unseen === 1 ? 0.6 : unseen === 2 ? 1.6 : 2.4;
  } else {
    const n = k % 9; // 0..8
    const base = k - n;
    const safe = (x: number) => x < 0 || x > 8 || threat.safe.has(base + x);
    const gone = (x: number) => x < 0 || x > 8 || seen.unseen[base + x] === 0;
    // ryanmen shapes that could be waiting on k: (n-2,n-1) also waits n-3 ; (n+1,n+2) also waits n+3
    let ryanmen = 0;
    if (n >= 3 && !safe(n - 3) && !gone(n - 1) && !gone(n - 2)) ryanmen++;
    if (n <= 5 && !safe(n + 3) && !gone(n + 1) && !gone(n + 2)) ryanmen++;
    // penchan shapes: 1-2 waiting 3, 8-9 waiting 7
    if (n === 2 && !gone(0) && !gone(1)) ryanmen += 0.35;
    if (n === 6 && !gone(7) && !gone(8)) ryanmen += 0.35;
    const kanchan = n >= 1 && n <= 7 && !gone(n - 1) && !gone(n + 1) ? 0.5 : 0;
    const pairWait = unseen >= 2 ? 0.6 : unseen === 1 ? 0.25 : 0;
    d = 3.2 * ryanmen + 1.2 * kanchan + pairWait;
    if (n >= 3 && n <= 5) d *= 1.08;
  }
  // Suit information is especially strong in a missing-suit game. An opponent may
  // change plans, but can never win with a tile from their declared missing suit.
  if (k < 27 && view.players[threat.seat]!.missingSuit === Math.floor(k / 9)) return 0;
  if (threat.flush !== null && k < 27) d *= Math.floor(k / 9) === threat.flush ? 1.4 : 0.7;
  // dora are expensive to deal in with
  if (view.doraIndicators.some((ind) => doraFromIndicator(kindOf(ind), view.players.length === 3) === k)) d *= 1.35;
  return d;
}

export function totalDanger(view: PlayerView, k: Kind, threats: Threat[], seen: Seen): number {
  let sum = 0;
  for (const t of threats) sum += t.level * tileDanger(view, k, t, seen);
  return sum;
}
