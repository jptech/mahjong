/**
 * Per-seat projection of the authoritative state. This is the information boundary for multiplayer:
 * a client only ever receives `projectView(game, seat)` and `redactEvent(event, seat)`, never the
 * raw state, so it cannot learn other players' tiles or the wall.
 *
 * Hidden tiles are represented by `HIDDEN` (-1).
 */
import type { Kind, Suit, TileId } from '../tiles.ts';
import { kindOf, sortTiles } from '../tiles.ts';
import { doraPosition, type Game } from './game.ts';
import { wildPosition } from './wild.ts';
import type {
  ClaimOptions,
  DiscardRecord,
  GameEvent,
  HandResult,
  Meld,
  Options,
  RulesetConfig,
  Seat,
  Standing,
  VariantId,
} from './types.ts';

export const HIDDEN = -1;

export interface PublicPlayer {
  seat: Seat;
  /** Seat wind this hand: 0 = East. */
  wind: number;
  points: number;
  /** Number of concealed tiles (including a drawn tile). */
  handCount: number;
  /** Holding a freshly drawn tile. */
  hasDrawn: boolean;
  melds: Meld[];
  flowers: TileId[];
  discards: DiscardRecord[];
  riichi: { discardIndex: number; double: boolean; accepted: boolean } | null;
  missingSuit: Suit | null;
  /** The hand lies face up for everyone. A tile drawn since is not part of it, and stays hidden. */
  reveal?: {
    discardIndex: number;
    /** Concealed tiles, sorted. */
    tiles: TileId[];
    /** What completes them. */
    waits: Kind[];
  };
  won: boolean;
  /**
   * The tile a player who has already won this hand won with. It lies face up beside their hand
   * while the others play on; their concealed tiles stay hidden until the hand ends.
   */
  winTile: TileId | null;
  /** Has submitted the current simultaneous choice (exchange / missing suit / continue). */
  ready: boolean;
}

export interface WallView {
  size: number;
  dice: [number, number];
  dealer: Seat;
  /** Ring positions below `head` have been drawn. */
  head: number;
  /** Ring positions taken from the tail. */
  tailTaken: number[];
  /** Live tiles left to draw. */
  remaining: number;
  /** Ring positions of revealed dora indicators. */
  doraPositions: number[];
  deadWall: number;
}

export type PhaseName = 'exchange' | 'dingque' | 'turn' | 'claim' | 'handEnd' | 'gameEnd';

export interface PlayerView {
  /** Viewer's seat, or null for a spectator. */
  seat: Seat | null;
  variant: VariantId;
  config: RulesetConfig;
  handLabel: string;
  roundWind: number;
  handNumber: number;
  handsPlayed: number;
  dealer: Seat;
  honba: number;
  pot: number;
  wall: WallView;
  /** Four completed kans by several players leave only the replacement win or Ron. */
  fourKansAbort?: boolean;
  doraIndicators: TileId[];
  /** The wild kind, with the face-up tile that set it where one is turned over each hand. */
  wild?: { kind: Kind; indicator?: { tile: TileId; position: number } };
  players: PublicPlayer[];
  /** Viewer's concealed tiles, sorted, excluding the drawn tile. */
  hand: TileId[];
  /** Viewer's drawn tile, shown apart from the hand. */
  drawn: TileId | null;
  phase: PhaseName;
  /** The seat to act in a turn, or the discarder during a claim window. */
  turn: Seat | null;
  /** The tile up for claiming. */
  claimTile: TileId | null;
  claimSource: ClaimOptions['source'] | null;
  /** Seats that still owe a decision (visible so clients can show "waiting for…"). */
  waitingOn: Seat[];
  /** The viewer's pending decision. */
  options: Options | null;
  /** The viewer cannot win on a discard just now, whatever their hand (furiten). */
  furiten: boolean;
  /**
   * Why: one of their waits is among their own `discards`; they `passed` a completing tile and
   * must wait a turn; or they passed one after `riichi`, for the rest of the hand.
   */
  furitenWhy: 'discards' | 'passed' | 'riichi' | null;
  lastResult: HandResult | null;
  standings: Standing[] | null;
  over: boolean;
}

/** The tiles of a hand laid open, without one just drawn. */
function openHand(game: Game, seat: Seat): PublicPlayer['reveal'] {
  const p = game.hand.players[seat]!;
  const tiles = sortTiles(p.hand.filter((t) => t !== p.drawn));
  return { discardIndex: p.reveal!.discardIndex, tiles, waits: game.waitsFor(seat, tiles) };
}

/** A hand as its player sees it. Wild tiles belong to no suit: they stand at the left end. */
export function arrangeHand(tiles: TileId[], wild?: Kind): TileId[] {
  const hand = sortTiles(tiles);
  return wild === undefined ? hand : [...hand.filter((t) => kindOf(t) === wild), ...hand.filter((t) => kindOf(t) !== wild)];
}

export function projectView(game: Game, seat: Seat | null): PlayerView {
  const s = game.state;
  const h = s.hand;
  if (!h) throw new Error('game not started');
  const ph = h.phase;
  const decisions = game.decisions();
  const players: PublicPlayer[] = h.players.map((p, i) => ({
    seat: i,
    wind: game.seatWind(i),
    points: s.points[i]!,
    handCount: p.hand.length,
    hasDrawn: p.drawn !== null,
    melds: s.rules.hiddenKongs && i !== seat && ph.t !== 'handEnd' && ph.t !== 'gameEnd'
      ? p.melds.map((m) => m.type === 'ankan' ? { ...m, tiles: hide(m.tiles) } : structuredClone(m))
      : structuredClone(p.melds),
    flowers: p.flowers.slice(),
    discards: p.discards.map((d) => ({ ...d })),
    riichi: p.riichi ? { discardIndex: p.riichi.discardIndex, double: p.riichi.double, accepted: p.riichi.accepted } : null,
    missingSuit: ph.t === 'dingque' ? null : p.missingSuit,
    ...(p.reveal ? { reveal: openHand(game, i) } : {}),
    won: p.won,
    winTile: h.wins.find((w) => w.seat === i)?.tile ?? null,
    ready:
      (ph.t === 'exchange' && ph.picks[i] !== null) ||
      (ph.t === 'dingque' && ph.picks[i] !== null) ||
      (ph.t === 'handEnd' && ph.acks[i] === true),
  }));
  const me = seat === null ? null : h.players[seat]!;
  const hand = me ? arrangeHand(me.hand.filter((t) => t !== me.drawn), h.wild) : [];
  let furitenWhy: PlayerView['furitenWhy'] = null;
  if (me && seat !== null && s.rules.furiten !== 'none' && ph.t !== 'handEnd' && ph.t !== 'gameEnd') {
    if (me.furitenRiichi) furitenWhy = 'riichi';
    else if (s.rules.furiten === 'full' && me.discards.length) {
      const waits = game.waitsFor(seat, hand);
      const discarded = new Set(me.discards.map((d) => d.tile >> 2));
      if (waits.some((k) => discarded.has(k))) furitenWhy = 'discards';
    }
    // Passing on a tile cannot shorten an existing, longer-lasting restriction.
    if (!furitenWhy && me.furitenTemp) furitenWhy = 'passed';
  }
  const furiten = furitenWhy !== null;
  const doraPositions: number[] = [];
  for (let i = 0; i < h.doraRevealed; i++) doraPositions.push(doraPosition(h.wall.length, i, s.rules.kita));
  return {
    seat,
    variant: s.config.variant,
    config: { variant: s.config.variant, opts: { ...s.config.opts } },
    // The final acknowledgement increments the completed count without dealing again.
    handLabel: game.variant.handLabel({ roundWind: h.roundWind, lap: h.lap, handNumber: h.handNumber, handsPlayed: s.handsPlayed - Number(s.over) }),
    roundWind: h.roundWind,
    handNumber: h.handNumber,
    handsPlayed: s.handsPlayed,
    dealer: h.dealer,
    honba: h.honba,
    pot: s.pot,
    ...((ph.t === 'turn' || (ph.t === 'claim' && ph.source === 'discard')) && game.fourKansAbort()
      ? { fourKansAbort: true } : {}),
    wall: {
      size: h.wall.length,
      dice: [...h.dice],
      dealer: h.dealer,
      head: h.head,
      tailTaken: h.tailTaken.slice(),
      remaining: Math.max(0, game.remainingLive()),
      doraPositions,
      deadWall: s.rules.deadWall,
    },
    doraIndicators: game.doraIndicators(),
    ...(h.wild === undefined ? {} : {
      wild: {
        kind: h.wild,
        ...(s.rules.wild === 'flipped' ? { indicator: { tile: h.wall[wildPosition(h.wall.length)]!, position: wildPosition(h.wall.length) } } : {}),
      },
    }),
    players,
    hand,
    drawn: me?.drawn ?? null,
    phase: ph.t,
    turn: ph.t === 'turn' ? ph.seat : ph.t === 'claim' ? ph.from : null,
    claimTile: ph.t === 'claim' ? ph.tile : null,
    claimSource: ph.t === 'claim' ? ph.source : null,
    // Never reveal who holds a claim option: during a claim window only the viewer's own status shows.
    waitingOn: ph.t === 'claim' ? decisions.filter((d) => d.seat === seat).map((d) => d.seat) : decisions.map((d) => d.seat),
    options: seat === null ? null : (decisions.find((d) => d.seat === seat)?.options ?? null),
    furiten,
    furitenWhy,
    lastResult: ph.t === 'handEnd' || ph.t === 'gameEnd' ? structuredClone(s.lastResult) : null,
    standings: s.standings?.map(row => ({ ...row })) ?? null,
    over: s.over,
  };
}

const hide = (tiles: TileId[]): TileId[] => tiles.map(() => HIDDEN);

/** Remove information the viewer must not see from an event. */
export function redactEvent(e: GameEvent, seat: Seat | null): GameEvent {
  switch (e.type) {
    case 'handStart':
      return { ...e, hands: e.hands.map((h, i) => (i === seat ? h.slice() : hide(h))) };
    case 'draw':
      return e.seat === seat ? e : { ...e, tile: HIDDEN };
    case 'kan':
      return e.hidden && e.seat !== seat ? { ...e, meld: { ...e.meld, tiles: hide(e.meld.tiles) } } : e;
    case 'exchangeDone':
      return {
        ...e,
        given: e.given.map((g, i) => (i === seat ? g : hide(g))),
        received: e.received.map((r, i) => (i === seat ? r : hide(r))),
      };
    case 'win': {
      // A winner's concealed tiles stay hidden while the hand plays on (bloody battle). When the
      // hand ends, the result that follows reveals every hand to everyone.
      if (e.win.seat === seat) return e;
      // the scored split names the concealed tiles, so it goes with them
      const { groups: _split, ...evaluation } = e.win.evaluation;
      return { ...e, win: { ...e.win, hand: hide(e.win.hand), evaluation } };
    }
    default:
      return e;
  }
}
