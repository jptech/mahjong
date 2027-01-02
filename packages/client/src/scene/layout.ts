/**
 * Pure layout: PlayerView → keyed tile placements in world space.
 *
 * Keys identify physical tiles across updates so the animator can move them:
 *   w:<ringPos>   a tile still in the wall (face down unless it is a revealed indicator)
 *   id:<tileId>   a tile whose identity the viewer knows (own hand, ponds, melds, flowers, reveals)
 *   h:<seat>:<i>  the i-th hidden tile of another player's hand (the last is the drawn tile, if any)
 *
 * Seats are laid out relative to the viewer: rel 0 = viewer (near the camera, +z), 1 = right (+x),
 * 2 = across (−z), 3 = left (−x). Each seat has a local frame: the player sits at +z_local, facing
 * −z_local; their right hand is +x_local.
 */
import { Euler, Quaternion, Vector3 } from 'three';
import { getVariant, HIDDEN, isRedId, kindOf, type PlayerView, type Meld, type Seat, type VariantId } from '@mahjong/engine';
import { cellOf } from '../art/atlas.ts';
import { scoredSplit } from '../rules/split.ts';

export const TW = 1; // tile width
export const TH = 1.34; // tile height
export const TD = 0.78; // tile depth
const GAP = 0.025;

export const CONSOLE_HALF = 2.85;
export const CONSOLE_TOP = 0.34;
export const TABLE_HALF = 15.2;

const HAND_Z = 12.35;
const OWN_HAND_Z = 14.5;
const OWN_HAND_Y = 1.45;
const OWN_TILT = -0.62; // radians, lean back toward the camera
const OWN_SCALE = 1.42;
/** Flowers lie a little smaller than playing tiles, in a row in front of the hand. */
const FLOWER_Z = 11.05;
const FLOWER_SCALE = 0.82;
const WALL_Z = 9.85;
/** The first row of discards. The gap to the console leaves a riichi stick in sight behind them. */
const POND_Z0 = 3.75;
/** Discards are what you read most, so they lie a little larger than the tiles in the wall. */
export const POND_SCALE = 1.15;
const POND_TW = TW * POND_SCALE;
const POND_TH = TH * POND_SCALE;
const POND_ROW = POND_TH + 0.015;
/** Larger tiles leave room for three rows in front of the wall. A longer third row runs on, as at a real table. */
const POND_ROWS = 3;
/**
 * Tiles per row and where a row starts. Long rows start further left so that their right end stops
 * short of the next player's: the four sets of discards lie like a pinwheel around the console.
 */
const POND_SHAPE: Record<VariantId, { cols: number; left: number }> = {
  sanma: { cols: 7, left: -4.94 },
  kawuxing: { cols: 7, left: -4.94 },
  mcr: { cols: 8, left: -5.72 },
  american: { cols: 8, left: -5.72 },
  riichi: { cols: 6, left: -3.72 },
  sichuan: { cols: 7, left: -4.55 },
  hk: { cols: 8, left: -5.72 },
  shanghai: { cols: 8, left: -5.72 },
  taiwan: { cols: 6, left: -3.72 },
  guangdong: { cols: 6, left: -3.72 },
  zungjung: { cols: 7, left: -4.55 },
  classical: { cols: 7, left: -4.55 },
  hangzhou: { cols: 7, left: -4.55 },
  wuhan: { cols: 7, left: -4.55 },
};
/** Where a riichi stick lies: against the console, in front of its owner's discards. */
export const STICK_Z = CONSOLE_HALF + 0.22;
/** Your own hand laid open: larger than the others' and clear of your bonus tiles. */
const OWN_OPEN_Z = 12.95;
const OWN_OPEN_SCALE = 1.2;
/** Space between the sets of a winning hand. */
const SET_GAP = 0.3;

export type Region = 'wall' | 'hand' | 'drawn' | 'pond' | 'meld' | 'flower' | 'reveal' | 'win';

export interface Placement {
  key: string;
  /** Atlas cell, or −1 for an unknown face. */
  cell: number;
  pos: Vector3;
  quat: Quaternion;
  /** Seat (absolute) this tile belongs to, if any. */
  seat: Seat | null;
  region: Region;
  /** Tile id when known. */
  id: number | null;
  /** Uniform scale (own hand can be enlarged). */
  scale: number;
}

/** A place for a tile of your hand on the rack of a phone. */
export type RackSlot = (row: number, column: number, last: boolean) => { pos: Vector3; quat: Quaternion; scale: number };

export interface LayoutInput {
  view: PlayerView;
  /** Own tiles lifted (exchange selection). */
  selected?: ReadonlySet<number>;
  /** Your hand stands on a rack in front of the table, in rows of so many. */
  rack?: { columns: number; slot: RackSlot; lift: Vector3 } | null;
}

// ───────────────────────────── orientation helpers ─────────────────────────────

const Y = new Vector3(0, 1, 0);
const seatQuat = (rel: number) => new Quaternion().setFromAxisAngle(Y, (rel * Math.PI) / 2);
const SEAT_Q = [0, 1, 2, 3].map(seatQuat);

/** Standing, face toward the owner. */
const Q_STAND = new Quaternion();
/** Lying face up, readable by the owner. */
const Q_UP = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0));
/** Lying face up, turned sideways (called / riichi tile). */
const Q_UP_SIDE = new Quaternion().setFromAxisAngle(Y, Math.PI / 2).multiply(Q_UP);
/** Lying face down. */
const Q_DOWN = new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0));
/** Standing, face away from the owner (hidden hand seen from behind is just Q_STAND). */
const Q_OWN = new Quaternion().setFromEuler(new Euler(OWN_TILT, 0, 0));
/** Face-down sideways (ankan ends are not sideways; kept for completeness). */

function toWorld(rel: number, local: Vector3, q: Quaternion): { pos: Vector3; quat: Quaternion } {
  const sq = SEAT_Q[rel]!;
  return { pos: local.clone().applyQuaternion(sq), quat: sq.clone().multiply(q) };
}

let redFives = true;
const cellFor = (id: number) => (id === HIDDEN ? -1 : cellOf(kindOf(id), isRedId(id, redFives)));
const redCache = new Map<string, boolean>();
function redFivesOf(view: PlayerView): boolean {
  const k = JSON.stringify(view.config);
  let r = redCache.get(k);
  if (r === undefined) redCache.set(k, (r = getVariant(view.variant).coreRules(view.config.opts).redFives));
  return r;
}
/** Atlas cell of a tile id under the view's rules. */
export function cellOfId(view: PlayerView, id: number): number {
  redFives = redFivesOf(view);
  return cellFor(id);
}

// ───────────────────────────── wall geometry ─────────────────────────────

export interface WallGeometry {
  /** Stacks per absolute seat side. */
  sides: number[];
  stacks: number;
  /** Absolute seat whose wall is broken. */
  owner: Seat;
  /** Stacks counted from the owner's right end before the break. */
  breakAt: number;
}

export function wallGeometry(size: number, dealer: Seat, dice: [number, number]): WallGeometry {
  const stacks = size / 2;
  const base = Math.floor(stacks / 4);
  const extra = stacks - base * 4; // 0 or 2 (108 tiles → 54 stacks)
  const sides = [0, 1, 2, 3].map((s) => base + (extra === 2 ? (s % 2 === 0 ? 1 : 0) : s < extra ? 1 : 0));
  const sum = dice[0] + dice[1];
  const owner = ((dealer + sum - 1) % 4) as Seat;
  return { sides, stacks, owner, breakAt: Math.min(sum, sides[owner]! - 1) };
}

/** Local transform (in the owning seat's frame) of a ring position. */
export function wallSlot(g: WallGeometry, ringPos: number): { seat: Seat; local: Vector3 } {
  const stack = ringPos >> 1;
  const layer = ringPos & 1; // 0 = top
  // clockwise index counted from the owner's right end
  let idx = (stack + g.breakAt) % g.stacks;
  let seat = g.owner;
  for (let guard = 0; guard < 4; guard++) {
    const n = g.sides[seat]!;
    if (idx < n) break;
    idx -= n;
    seat = ((seat + 3) % 4) as Seat; // next wall clockwise belongs to the player on the left
  }
  const n = g.sides[seat]!;
  const scale = wallScale(g);
  const x = ((n - 1) / 2 - idx) * (TW + 0.012) * scale;
  const y = layer === 0 ? TD * 1.5 + 0.004 : TD * 0.5;
  // a little gap at the break, so the end of the wall reads as separate from the start
  const breakGap = seat === g.owner && idx < g.breakAt ? 0.18 : 0;
  return { seat, local: new Vector3(x + breakGap, y * scale, WALL_Z) };
}

// ───────────────────────────── main layout ─────────────────────────────

const wallScale = (g: WallGeometry) => g.stacks > 72 ? 0.94 : 1;

export function relSeat(view: PlayerView, seat: Seat): number {
  const n = view.players.length;
  const relative = (seat - (view.seat ?? 0) + n) % n;
  return n === 3 && relative === 2 ? 3 : relative;
}

// Even a three-player table has four sides of wall.
function wallSide(view: PlayerView, seat: Seat): number {
  return (seat - (view.seat ?? 0) + 4) % 4;
}

interface Ctx {
  out: Placement[];
  keys: Set<string>;
  view: PlayerView;
}

function push(ctx: Ctx, p: Omit<Placement, 'scale'> & { scale?: number }) {
  if (ctx.keys.has(p.key)) return; // a tile can only be in one place
  ctx.keys.add(p.key);
  ctx.out.push({ scale: 1, ...p });
}

/** Meld tiles in display order with the called tile placed toward its source. */
function meldOrder(m: Meld, ownerRel: number, fromRel: number | null): { id: number; side: boolean; down: boolean; stacked?: boolean }[] {
  const tiles = m.tiles.slice();
  if (m.type === 'ankan') {
    const sorted = tiles.slice().sort((a, b) => a - b);
    return sorted.map((id, i) => ({ id, side: false, down: id === HIDDEN || i === 0 || i === 3 }));
  }
  const called = m.called;
  const rest = tiles.filter((t) => t !== called && t !== m.added).sort((a, b) => a - b);
  const result: { id: number; side: boolean; down: boolean; stacked?: boolean }[] = rest.map((id) => ({ id, side: false, down: false }));
  if (called === undefined) return result;
  const rel = fromRel === null ? 3 : (fromRel - ownerRel + 4) % 4;
  const at = rel === 3 ? 0 : rel === 2 ? 1 : result.length;
  result.splice(at, 0, { id: called, side: true, down: false });
  if (m.added !== undefined) result.splice(at + 1, 0, { id: m.added, side: true, down: false, stacked: true });
  return result;
}

/** A hand laid open at the end of the hand: a winner's in the sets it was scored as, else one row. */
function openHand(view: PlayerView, seat: Seat): number[][] | null {
  const win = view.lastResult?.wins.find((w) => w.seat === seat);
  const shown = view.lastResult?.revealed.find((r) => r.seat === seat);
  if (!win) return shown ? [shown.tiles] : null;
  const sets = scoredSplit(win)?.map((set) => set.map((t) => t.id));
  return sets ?? [win.hand.filter((t) => t !== win.tile).sort((a, b) => a - b), [win.tile]];
}

export function layout(input: LayoutInput): Placement[] {
  const { view } = input;
  const ctx: Ctx = { out: [], keys: new Set(), view };
  redFives = redFivesOf(view);
  const g = wallGeometry(view.wall.size, view.wall.dealer, view.wall.dice);
  const own = view.seat;

  // wall
  const taken = new Set(view.wall.tailTaken);
  const dora = new Map<number, number>();
  const flipped = view.wild?.indicator;
  if (flipped) dora.set(flipped.position, flipped.tile);
  view.wall.doraPositions.forEach((p, i) => dora.set(p, view.doraIndicators[i] ?? HIDDEN));
  for (let pos = view.wall.head; pos < view.wall.size; pos++) {
    if (taken.has(pos)) continue;
    const { seat, local } = wallSlot(g, pos);
    const ind = dora.get(pos);
    const rel = wallSide(view, seat);
    const faceUp = ind !== undefined && ind !== HIDDEN;
    const { pos: p, quat } = toWorld(rel, local, faceUp ? Q_UP : Q_DOWN);
    push(ctx, { key: `w:${pos}`, cell: faceUp ? cellFor(ind) : -1, pos: p, quat, seat: null, region: 'wall', scale: wallScale(g), id: faceUp ? ind : null });
  }

  const winTiles = new Set<number>();
  for (const p of view.players) if (p.winTile !== null) winTiles.add(p.winTile);
  const pond = POND_SHAPE[view.variant];

  for (const pl of view.players) {
    const rel = relSeat(view, pl.seat);
    const isOwn = own !== null && pl.seat === own;
    const over = view.phase === 'handEnd' || view.phase === 'gameEnd';
    // a hand revealed during play lies open too, with the tile drawn since still standing beside it
    const shown = over ? null : pl.reveal;
    const open = over ? openHand(view, pl.seat) : shown ? [shown.tiles] : null;
    // bloody battle: a player who has won waits, tiles down, while the others play on
    const winTile = open ? null : pl.winTile;

    // ── melds (right end of the hand row, lying face up) ──
    // your own stay inside what a narrow screen shows of the near edge
    let meldX = rel === 0 ? 12.2 : 13.4;
    const meldZ = rel === 0 ? 12.3 : HAND_Z + 0.1;
    for (const [mi, m] of pl.melds.entries()) {
      const order = meldOrder(m, rel, m.from === undefined ? null : relSeat(view, m.from));
      // lay right to left
      for (let i = order.length - 1; i >= 0; i--) {
        const t = order[i]!;
        if (t.stacked) continue;
        const w = t.side ? TH : TW;
        const cx = meldX - w / 2;
        const z = t.side ? meldZ + (TH - TW) / 2 : meldZ;
        const local = new Vector3(cx, TD / 2, z);
        const q = t.down ? Q_DOWN : t.side ? Q_UP_SIDE : Q_UP;
        const { pos, quat } = toWorld(rel, local, q);
        const key = t.id === HIDDEN ? `k:${pl.seat}:${mi}:${i}` : `id:${t.id}`;
        push(ctx, { key, cell: t.down ? -1 : cellFor(t.id), pos, quat, seat: pl.seat, region: 'meld', id: t.id === HIDDEN ? null : t.id });
        // added (kakan) tile stacked toward the centre on the sideways tile
        const added = order[i + 1];
        if (t.side && added?.stacked) {
          const l2 = new Vector3(cx, TD / 2, z - TW - GAP);
          const w2 = toWorld(rel, l2, Q_UP_SIDE);
          push(ctx, { key: `id:${added.id}`, cell: cellFor(added.id), pos: w2.pos, quat: w2.quat, seat: pl.seat, region: 'meld', id: added.id });
        }
        meldX -= w + GAP;
      }
      meldX -= 0.22;
    }

    // ── winning tiles kept aside (bloody battle) ──
    if (winTile !== null) {
      let x = meldX - 0.3;
      const local = new Vector3(x - TW / 2, TD / 2, meldZ);
      const { pos, quat } = toWorld(rel, local, Q_UP);
      push(ctx, { key: `id:${winTile}`, cell: cellFor(winTile), pos, quat, seat: pl.seat, region: 'win', id: winTile });
      x -= TW + 0.3;
      meldX = x;
    }

    // ── concealed hand ──
    const handRight = meldX - 0.45;
    if (open) {
      // face up for everyone to read, a winning hand in its sets
      const scale = isOwn ? Math.min(OWN_OPEN_SCALE, 16 / open.flat().length) : 1;
      // two players can win on one tile: it lies with the first of them
      const sets = open.map((set) => set.filter((id) => !ctx.keys.has(`id:${id}`))).filter((set) => set.length);
      const count = sets.reduce((a, set) => a + set.length, 0);
      const span = count * (TW * scale + GAP) + (sets.length - 1) * SET_GAP;
      let x0 = Math.min(-span / 2, handRight - span);
      for (const set of sets) {
        for (const id of set) {
          const local = new Vector3(x0 + (TW * scale) / 2, (TD * scale) / 2, isOwn ? OWN_OPEN_Z : HAND_Z);
          const { pos, quat } = toWorld(rel, local, Q_UP);
          push(ctx, { key: `id:${id}`, cell: cellFor(id), pos, quat, seat: pl.seat, region: 'reveal', id, scale });
          x0 += TW * scale + GAP;
        }
        x0 += SET_GAP;
      }
      if (shown && isOwn && view.drawn !== null && input.rack) {
        push(ctx, { key: `id:${view.drawn}`, cell: cellFor(view.drawn), ...input.rack.slot(0, 0, true), seat: pl.seat, region: 'drawn', id: view.drawn });
      } else if (shown && isOwn && view.drawn !== null) {
        // the rack is nearer the eye than the open row, so it needs a wider gap to stay clear of it
        const local = new Vector3(x0 + 0.5 + (TW * OWN_SCALE) / 2, OWN_HAND_Y, OWN_HAND_Z);
        const { pos, quat } = toWorld(0, local, Q_OWN);
        push(ctx, { key: `id:${view.drawn}`, cell: cellFor(view.drawn), pos, quat, seat: pl.seat, region: 'drawn', id: view.drawn, scale: OWN_SCALE });
      } else if (shown && !isOwn && pl.hasDrawn) {
        const { pos, quat } = toWorld(rel, new Vector3(x0 + TW / 2, TH / 2, HAND_Z), Q_STAND);
        push(ctx, { key: `h:${pl.seat}:${pl.handCount - 1}`, cell: -1, pos, quat, seat: pl.seat, region: 'drawn', id: null });
      }
    } else if (isOwn && input.rack) {
      const { columns, slot, lift } = input.rack;
      const place = (id: number, i: number, region: Region) => {
        const at = slot(Math.floor(i / columns), i % columns, region === 'drawn');
        if (input.selected?.has(id)) at.pos.add(lift);
        push(ctx, { key: `id:${id}`, cell: cellFor(id), ...at, seat: pl.seat, region, id });
      };
      const tiles = view.hand.filter((t) => t !== winTile);
      tiles.forEach((id, i) => place(id, i, 'hand'));
      if (view.drawn !== null) place(view.drawn, tiles.length, 'drawn');
    } else if (isOwn) {
      // the winning tile lies beside the hand, not in it
      const tiles = winTile === null ? view.hand : view.hand.filter((t) => t !== winTile);
      const drawn = view.drawn;
      const n = tiles.length + (drawn !== null ? 1 : 0);
      // Keep long hands within the camera's near edge. Melds sit in a separate
      // row beyond the player's tiles, so they needn't push the rack off screen.
      const scale = Math.min(OWN_SCALE, (20 - n * GAP) / n);
      const span = n * (TW * scale + GAP) + (drawn !== null ? 0.4 : 0);
      let x0 = -span / 2;
      const stand = (id: number, region: Region) => {
        const lift = input.selected?.has(id) ? 0.42 : 0;
        const local = new Vector3(x0 + (TW * scale) / 2, OWN_HAND_Y + lift, OWN_HAND_Z - lift * 0.4);
        const { pos, quat } = toWorld(0, local, Q_OWN);
        push(ctx, { key: `id:${id}`, cell: cellFor(id), pos, quat, seat: pl.seat, region, id, scale });
        x0 += TW * scale + GAP;
      };
      for (const id of tiles) stand(id, 'hand');
      if (drawn !== null) {
        x0 += 0.4;
        stand(drawn, 'drawn');
      }
    } else {
      // a winner's count includes the winning tile, which already lies face up beside them
      const n = pl.handCount - (winTile !== null ? 1 : 0);
      const span = n * (TW + GAP) + (pl.hasDrawn ? 0.35 : 0);
      let x0 = Math.min(-span / 2 + 0.6, handRight - span);
      for (let i = 0; i < n; i++) {
        const drawn = pl.hasDrawn && i === n - 1;
        if (drawn) x0 += 0.35;
        const down = winTile !== null;
        const local = new Vector3(x0 + TW / 2, (down ? TD : TH) / 2, HAND_Z);
        const { pos, quat } = toWorld(rel, local, down ? Q_DOWN : Q_STAND);
        push(ctx, { key: `h:${pl.seat}:${i}`, cell: -1, pos, quat, seat: pl.seat, region: drawn ? 'drawn' : 'hand', id: null });
        x0 += TW + GAP;
      }
    }

    // ── flowers: a small row in front of the hand's left end, between hand and wall. (The
    //    corners are taken: each holds one player's melds.) ──
    if (pl.flowers.length) {
      let fx = -9.6;
      for (const id of pl.flowers) {
        const local = new Vector3(fx + (TW * FLOWER_SCALE) / 2, (TD * FLOWER_SCALE) / 2, FLOWER_Z);
        const { pos, quat } = toWorld(rel, local, Q_UP);
        push(ctx, { key: `id:${id}`, cell: cellFor(id), pos, quat, seat: pl.seat, region: 'flower', id, scale: FLOWER_SCALE });
        fx += TW * FLOWER_SCALE + GAP;
      }
    }

    // ── pond ──
    let col = 0;
    let row = 0;
    let x = pond.left;
    let sideNext = false;
    for (const [i, d] of pl.discards.entries()) {
      if (d.riichi || pl.reveal?.discardIndex === i) sideNext = true;
      if (d.claimed || winTiles.has(d.tile)) continue;
      if (col >= pond.cols && row < POND_ROWS - 1) {
        col = 0;
        row++;
        x = pond.left;
      }
      const side = sideNext;
      sideNext = false;
      const w = side ? POND_TH : POND_TW;
      const z = POND_Z0 + POND_TH / 2 + row * POND_ROW + (side ? -(POND_TH - POND_TW) / 2 : 0);
      const local = new Vector3(x + w / 2, (TD * POND_SCALE) / 2, z);
      const { pos, quat } = toWorld(rel, local, side ? Q_UP_SIDE : Q_UP);
      push(ctx, { key: `id:${d.tile}`, cell: cellFor(d.tile), pos, quat, seat: pl.seat, region: 'pond', id: d.tile, scale: POND_SCALE });
      x += w + GAP;
      col++;
    }
  }
  return ctx.out;
}

/** World transform of a wall ring position (for animating tiles that left the wall). */
export function wallSlotWorld(view: PlayerView, ringPos: number): { pos: Vector3; quat: Quaternion } {
  const g = wallGeometry(view.wall.size, view.wall.dealer, view.wall.dice);
  const { seat, local } = wallSlot(g, ringPos);
  return toWorld(wallSide(view, seat), local, Q_DOWN);
}

/** World transform of the middle of a seat's concealed hand (for exchange animations). */
export function seatHandWorld(view: PlayerView, seat: Seat): { pos: Vector3; quat: Quaternion } {
  const rel = relSeat(view, seat);
  if (rel === 0) return toWorld(0, new Vector3(0, OWN_HAND_Y, OWN_HAND_Z), Q_OWN);
  return toWorld(rel, new Vector3(0, TH / 2, HAND_Z), Q_STAND);
}

export { toWorld, SEAT_Q };
