/**
 * Stage: owns the WebGL renderer, camera, table and tiles; turns (view, events) updates into
 * choreographed tile motion; handles pointer picking of the viewer's own tiles.
 */
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  LinearMipmapLinearFilter,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { dealOrder, HIDDEN, kindOf, WIND_KANJI, type GameEvent, type PlayerView, type Seat, type TileId, type WinRecord } from '@mahjong/engine';
import type { Atlas } from '../art/atlas.ts';
import { Celebration } from './celebrate.ts';
import { Dice } from './dice.ts';
import { HOLD_MS, TilePress } from './press.ts';
import { layout, relSeat, seatHandWorld, wallSlotWorld, type Placement, type Region } from './layout.ts';
import { roomEnvironment } from './room.ts';
import { roomById } from './rooms.ts';
import { FrameBudget, frameDue, openingLevel, QUALITY, renderRatio, savedLevel, saveLevel } from './quality.ts';
import { loadDisplayFont } from '../i18n/fonts.ts';
import { tr, type Lang } from '../i18n/index.ts';
import { LONG, pointValueOf, sum } from '../state/money.ts';
import { Table, FELTS, type FeltTheme } from './table.ts';
import { TileField, THEMES, type TileTheme } from './tiles.ts';

export interface StageSettings {
  room: string;
  felt: string;
  tiles: string;
  /** Animation speed multiplier (1 = normal). */
  speed: number;
  reducedMotion: boolean;
  quality: 'high' | 'low';
  /** Shade discards that were drawn and thrown straight back. */
  discardMarks: boolean;
  /** The console at the centre has words on it. */
  lang: Lang;
}

export interface Interaction {
  /** Own tiles that may be clicked right now. */
  clickable: ReadonlySet<number>;
  /** Own tiles that are shown dimmed (cannot be discarded). */
  dimmed: ReadonlySet<number>;
  /** Raised (selected) own tiles. */
  selected: ReadonlySet<number>;
  /** Tile kinds to softly highlight across the table. */
  highlightKinds: ReadonlySet<number>;
  /** The wild kind, marked wherever it is face up. */
  wild: number | null;
  /** Tile ids to emphasise (claimable tile, winning tile). */
  emphasis: ReadonlySet<number>;
}

export interface StageCallbacks {
  /** A tile is under the pointer (or was tapped): `own` for the viewer's hand, else a face on the table. */
  onHover(tile: number | null, anchor: { x: number; y: number } | null, own: boolean): void;
  onClick(tile: number): void;
}

const EMPTY = new Set<number>();
/** How long a winning tile takes to reach the winner (ms). */
const WIN_FLIGHT = 460;
/** The deal starts as the dice settle. Flower replacements overlap the last few tiles. */
const DICE_MS = 680;
const DEAL_CHUNK_MS = 56;
const TINT_HOVER: [number, number, number] = [0.16, 0.11, 0.03];
const TINT_KIND: [number, number, number] = [0.1, 0.075, 0.015];
/** A wild tile keeps a thin gold edge all hand, lighter than any hint. */
const TINT_WILD: [number, number, number] = [0.062, 0.046, 0.008];
const THROWN_BACK_DIM = 0.82;
const TINT_INSPECT: [number, number, number] = [0.13, 0.1, 0.035];
const OWN = (region: string | null) => region === 'hand' || region === 'drawn';

/** Per-update choreography derived from events. */
interface Plan {
  renames: Map<string, string>;
  origins: Map<string, { pos: Vector3; quat: Quaternion }>;
  exits: Map<string, { pos: Vector3; quat: Quaternion }>;
  delays: Map<string, number>;
  /** Tiles that move in their own way rather than by distance (a winning tile, a hand laid open). */
  moves: Map<string, { dur: number; arc: number }>;
  dealing: boolean;
  /** Timeline of sound cues (ms offset). */
  cues: { at: number; event: GameEvent }[];
}

/** How long the camera takes to lean in to a winner, and to sit back (ms). */
const LEAN_MS = 1500;
const SIT_BACK_MS = 700;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Compose simultaneous key renames across a sequence of events. */
class RenameTracker {
  /** original key → current key */
  private cur = new Map<string, string>();
  /** current key → original key */
  private rev = new Map<string, string>();
  apply(batch: [string, string][]): void {
    const updates: [string, string][] = batch.map(([a, b]) => [this.rev.get(a) ?? a, b]);
    for (const [a] of batch) this.rev.delete(a);
    for (const [orig, b] of updates) {
      this.cur.set(orig, b);
      this.rev.set(b, orig);
    }
  }
  result(): Map<string, string> {
    const m = new Map<string, string>();
    for (const [o, c] of this.cur) if (o !== c) m.set(o, c);
    return m;
  }
}

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  readonly scene = new Scene();
  private table: Table;
  private tiles: TileField;
  private environment: WebGLRenderTarget;
  private atlasTex: CanvasTexture;
  private view: PlayerView | null = null;
  private placements: Placement[] = [];
  private interaction: Interaction = { clickable: EMPTY, dimmed: EMPTY, selected: EMPTY, highlightKinds: EMPTY, wild: null, emphasis: EMPTY };
  private hoverKey: string | null = null;
  private hoverOwn = false;
  private pointer = new Vector2();
  private pointerInside = false;
  private raf = 0;
  private last = 0;
  /** When the last frame was drawn. */
  private drawn = 0;
  /** Resolves once the shaders are built, so the first deal is not held up by them. */
  readonly ready: Promise<void>;
  private warm = false;
  private budget: FrameBudget;
  private pulseUntil = 0;
  private relit = false;
  private settings: StageSettings;
  private resizeObs: ResizeObserver;
  private disposed = false;
  private lastDiscardKey: string | null = null;
  /** Discards thrown straight back as they were drawn. */
  private thrownBack: ReadonlySet<number> = EMPTY;
  private celebration = new Celebration();
  private dice = new Dice();
  /** Where the camera sits to frame the whole table. */
  private seatPose = { pos: new Vector3(), target: new Vector3(0, 0, 2.4) };
  /** The winner the camera leans toward, and how far along it is (0 = whole table, 1 = right in). */
  private lean: { rel: number; from: number; to: number; at: number; start: number; dur: number } | null = null;

  constructor(
    private container: HTMLElement,
    atlas: Atlas,
    settings: StageSettings,
    private cb: StageCallbacks,
  ) {
    this.settings = settings;
    this.budget = new FrameBudget(openingLevel(settings.quality, savedLevel(), Date.now()));
    // A table that steps down keeps its antialiasing until the next one. The browser picks the graphics chip: this scene need not wake a laptop's second one.
    this.renderer = new WebGLRenderer({ antialias: QUALITY[this.budget.level].smooth, alpha: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.domElement.className = 'stage-canvas';
    container.appendChild(this.renderer.domElement);

    this.environment = this.furnish(settings.room);

    this.camera = new PerspectiveCamera(40, 1, 0.5, 200);
    this.atlasTex = this.makeAtlasTexture(atlas);
    this.table = new Table(FELTS.find((f) => f.id === settings.felt) ?? FELTS[0]!, roomById(settings.room));
    this.scene.add(this.table.group);
    this.tiles = new TileField(this.atlasTex, THEMES[settings.tiles] ?? THEMES['jade']!);
    this.scene.add(this.tiles.mesh, this.tiles.contacts, this.dice.mesh, this.celebration.group);

    const el = this.renderer.domElement;
    el.addEventListener('webglcontextrestored', this.requestFrame);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.cancelPress);
    el.addEventListener('pointerleave', this.onPointerLeave);
    el.addEventListener('click', this.onClick);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    // Where the browser can build shaders in the background, wait for them; elsewhere the first frame does.
    const background = this.renderer.extensions.has('KHR_parallel_shader_compile');
    this.ready = (background ? this.renderer.compileAsync(this.scene, this.camera) : Promise.resolve()).then(() => {
      this.warm = true;
      this.requestFrame();
    });
  }

  /** What the room gives the table to reflect. */
  private furnish(id: string): WebGLRenderTarget {
    const room = roomById(id);
    const target = roomEnvironment(this.renderer, room);
    this.scene.environment = target.texture;
    this.scene.environmentIntensity = room.reflections;
    return target;
  }

  private makeAtlasTexture(atlas: Atlas): CanvasTexture {
    const t = new CanvasTexture(atlas.canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    return t;
  }

  setAtlas(atlas: Atlas): void {
    if (atlas.canvas === this.atlasTex.image) return;
    const old = this.atlasTex;
    this.atlasTex = this.makeAtlasTexture(atlas);
    this.tiles.setAtlas(this.atlasTex);
    old.dispose();
    this.requestFrame();
  }

  /** Everything but `quality`, which takes a new stage: a canvas keeps the antialiasing it was made with. */
  applySettings(s: StageSettings): void {
    if (s.room !== this.settings.room) {
      const old = this.environment;
      this.environment = this.furnish(s.room);
      old.dispose();
      this.table.setRoom(roomById(s.room));
      // the light has moved, so its shadows must be drawn again
      this.relit = true;
    }
    if (s.felt !== this.settings.felt) this.table.setFelt(FELTS.find((f) => f.id === s.felt) ?? FELTS[0]!);
    if (s.tiles !== this.settings.tiles) this.tiles.setTheme(THEMES[s.tiles] ?? THEMES['jade']!);
    const translated = s.lang !== this.settings.lang;
    this.settings = s;
    this.requestFrame();
    if (translated) void loadDisplayFont().then(() => {
      if (this.disposed) return;
      this.updateConsole(true);
      this.requestFrame();
    });
  }

  static felts(): FeltTheme[] {
    return FELTS;
  }
  static tileThemes(): Record<string, TileTheme> {
    return THEMES;
  }

  // ───────────────────────────── updates ─────────────────────────────

  /** Apply a new view. `events` are the events since the previous view (empty for snapshots). */
  update(view: PlayerView, events: GameEvent[], snapshot: boolean): { duration: number; cues: { at: number; event: GameEvent }[] } {
    const prev = this.view;
    if (snapshot || events.some(e => e.type === 'handStart')) this.cancelPress();
    const instant = snapshot || this.settings.reducedMotion;
    const plan = Stage.plan(prev, view, events, instant);
    if (plan.exits.size) this.tiles.exitTo(plan.exits, performance.now(), this.settings.speed);
    this.view = view;
    const landing = this.relayout(plan, instant);
    this.updateConsole();
    this.flourish(view, events, plan, snapshot);
    if (instant) return { duration: 0, cues: snapshot ? [] : events.map(event => ({ at: 0, event })) };
    const cues = plan.cues.map(c => ({ at: c.at / this.settings.speed, event: c.event }));
    return { duration: Math.max(landing, ...cues.map(c => c.at)), cues };
  }

  /** Everything around the tiles that marks a moment: the dice at the deal, and a win. */
  private flourish(view: PlayerView, events: GameEvent[], plan: Plan, snapshot: boolean): void {
    const now = performance.now();
    const still = snapshot || this.settings.reducedMotion;
    const speed = this.settings.speed;
    if (snapshot || plan.dealing) this.dice.show(view.wall.dice, relSeat(view, view.wall.dealer), now, still ? 0 : DICE_MS / speed);
    const over = view.phase === 'handEnd' || view.phase === 'gameEnd';
    if (still) {
      this.celebration.stop();
      this.lean = null;
      this.placeCamera();
      return;
    }
    if (plan.dealing) this.celebration.stop();
    if (!over) this.sitBack(now);
    const wins = events.filter((e) => e.type === 'win').map((e) => e.win);
    // of several winners on one tile, look at the viewer, else at the first
    const w: WinRecord | undefined = wins.find((x) => x.seat === view.seat) ?? wins[0];
    if (!w) return;
    const cue = plan.cues.find((c) => c.event.type === 'win' && c.event.win === w)?.at ?? 0;
    const rel = relSeat(view, w.seat);
    this.celebration.play({
      rel,
      grade: w.evaluation.grade,
      // blossom for your own wins, and for anyone's great hand; never at the cost of a slow machine
      petals: this.budget.level !== 'saver' && (w.seat === view.seat || w.evaluation.grade >= 2),
      money: pointValueOf(view) > 0,
      at: now + (cue + WIN_FLIGHT) / speed,
    });
    // while others play on the table must stay in view
    // your own win, or a great hand, is worth leaning right in for; an everyday one is a glance
    if (over) this.leanTo(rel, w.seat === view.seat ? 1 : 0.4 + 0.2 * w.evaluation.grade, LEAN_MS / speed, now + cue / speed);
  }

  private leanTo(rel: number, to: number, dur: number, start: number): void {
    this.lean = { rel, from: 0, to, at: 0, start, dur };
    this.requestFrame();
  }

  private sitBack(now: number): void {
    const l = this.lean;
    if (!l || l.to === 0) return;
    this.lean = { ...l, from: l.at, to: 0, start: now, dur: SIT_BACK_MS };
    this.requestFrame();
  }

  setInteraction(i: Partial<Interaction>): void {
    this.requestFrame();
    if (i.emphasis && !sameSet(i.emphasis, this.interaction.emphasis)) {
      this.pulseUntil = performance.now() + 3200;
    }
    const sel = i.selected && !sameSet(i.selected, this.interaction.selected);
    this.interaction = { ...this.interaction, ...i };
    if (sel && this.view) this.relayout(null, this.settings.reducedMotion);
    if (this.hoverKey) {
      const clickable = this.isClickableKey(this.hoverKey);
      if (this.hoverOwn) this.tiles.setLift(this.hoverKey, clickable ? 0.5 : 0.18);
      this.renderer.domElement.style.cursor = clickable ? 'pointer' : '';
    }
  }

  private relayout(plan: Plan | null, instant: boolean): number {
    if (!this.view) return 0;
    this.requestFrame();
    this.placements = layout({ view: this.view, selected: this.interaction.selected });
    const now = performance.now();
    const duration = this.tiles.reconcile(this.placements, {
      now,
      instant,
      reset: !!plan && (plan.dealing || instant),
      speed: this.settings.speed,
      renames: plan?.renames,
      origins: plan?.origins,
      motion: (key, p) => {
        if (!plan) return { delay: 0, dur: 220 };
        const d = plan.delays.get(key);
        if (plan.dealing) {
          if (p.region === 'wall') {
            const pos = Number(key.slice(2));
            return { delay: 250 + (pos / (this.view!.wall.size || 1)) * 520, dur: 520, arc: 0 };
          }
          if (d !== undefined) return { delay: d, dur: 380, arc: 0.9 };
        }
        if (d !== undefined) return { delay: d, ...plan.moves.get(key) };
        // tiles nudged by others moving (re-sorting, pond rows) follow shortly after
        return { delay: plan.cues.length ? 140 : 0, dur: 260, arc: 0 };
      },
    });
    this.thrownBack = new Set(this.view.players.flatMap((pl) => pl.discards.filter((d) => d.tsumogiri).map((d) => d.tile)));
    // last discard marker
    let best = -1;
    this.lastDiscardKey = null;
    if (this.view.phase === 'turn' || this.view.phase === 'claim') {
      for (const pl of this.view.players) {
        const d = pl.discards[pl.discards.length - 1];
        if (d && !d.claimed && d.seq > best) {
          best = d.seq;
          this.lastDiscardKey = `id:${d.tile}`;
        }
      }
    }
    for (const pl of this.view.players) this.table.setRiichi(relSeat(this.view, pl.seat), !!pl.riichi);
    // Tiles may have moved, flipped or left: re-anchor (or drop) the hovered one.
    if (this.hoverKey) this.applyHover();
    return duration;
  }

  /** Build the tile choreography before touching the renderer. */
  static plan(prev: PlayerView | null, view: PlayerView, events: GameEvent[], instant: boolean): Plan {
    const plan: Plan = { renames: new Map(), origins: new Map(), exits: new Map(), delays: new Map(), moves: new Map(), dealing: false, cues: [] };
    plan.dealing = events.some(e => e.type === 'handStart');
    if (instant || (!prev && !plan.dealing)) return plan;
    const me = view.seat;
    const tr = new RenameTracker();
    const count = prev?.players.map(p => p.handCount) ?? [0, 0, 0, 0];
    let head = prev?.wall.head ?? 0;
    const prevTail = new Set(plan.dealing ? [] : prev?.wall.tailTaken);
    const newTail = view.wall.tailTaken.filter((p) => !prevTail.has(p));
    let tailIdx = 0;
    let t = 0; // timeline (ms)
    const STEP = 300;
    const mark = (key: string) => plan.delays.set(key, t);
    const hidden = (seat: Seat, i: number) => `h:${seat}:${i}`;
    const takeHidden = (seat: Seat, ids: number[], preferLast: boolean, mask?: string) => {
      // move `ids.length` hidden tiles of `seat` into known ids, compacting the rest
      const n = count[seat]!;
      const k = Math.min(ids.length, n);
      const pick: number[] = [];
      if (preferLast) for (let i = 0; i < k; i++) pick.push(n - 1 - i);
      else {
        const pool = Array.from({ length: n }, (_, i) => i);
        for (let i = 0; i < k; i++) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!);
      }
      const batch: [string, string][] = pick.map((idx, j) => [hidden(seat, idx), mask ? `${mask}:${j}` : `id:${ids[j]}`]);
      // During the deal the flower's hidden key has not yet appeared on the table.
      if (plan.dealing) for (const [old, key] of batch) {
        const origin = plan.origins.get(old);
        if (origin) plan.origins.set(key, origin);
      }
      const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !pick.includes(i));
      rest.forEach((old, ni) => {
        if (old !== ni) batch.push([hidden(seat, old), hidden(seat, ni)]);
      });
      tr.apply(batch);
      count[seat] = n - k;
      for (const id of ids) mark(`id:${id}`);
    };

    /** Hands that lie face up: their tiles already have ids, and only a tile drawn since is hidden. */
    const open = new Map<Seat, TileId[]>();
    if (!plan.dealing) for (const p of prev?.players ?? []) if (p.reveal) open.set(p.seat, p.reveal.tiles);
    /** Turn a hand over, pushed from one end to the other as a player lays it down. */
    const layDown = (seat: Seat, ids: TileId[]) => {
      if (seat !== me && !open.has(seat)) {
        const n = Math.min(count[seat]!, ids.length);
        tr.apply(Array.from({ length: n }, (_, i): [string, string] => [hidden(seat, i), `id:${ids[i]}`]));
      }
      ids.forEach((id, i) => {
        plan.delays.set(`id:${id}`, t + 60 + i * 28);
        plan.moves.set(`id:${id}`, { dur: 420, arc: 0.4 });
      });
    };

    for (const e of events) {
      switch (e.type) {
        case 'handStart': {
          t = 0;
          const order = dealOrder(e.dealer, e.hands[0]!.length, view.players.length);
          const dealt: number[][] = [[], [], [], []];
          order.forEach((seat, pos) => dealt[seat]!.push(pos));
          head = order.length;
          for (let s = 0; s < view.players.length; s++) {
            const seat = s as Seat;
            const hand = e.hands[seat] ?? [];
            const positions = dealt[seat]!;
            hand.forEach((id, i) => {
              const key = me === seat && id !== HIDDEN ? `id:${id}` : hidden(seat, i);
              const ringPos = positions[i] ?? 0;
              plan.origins.set(key, wallSlotWorld(view, ringPos));
              const chunk = Math.floor(ringPos / 4);
              plan.delays.set(key, DICE_MS + chunk * DEAL_CHUNK_MS + (ringPos % 4) * 12);
            });
            count[seat] = hand.length;
          }
          t = DICE_MS + (order.length / 4) * DEAL_CHUNK_MS + 180;
          plan.cues.push({ at: 0, event: e });
          break;
        }
        case 'draw': {
          // at the very end of a wall the head can reach tiles the tail has already given
          if (!e.tail) while (prevTail.has(head) || newTail.slice(0, tailIdx).includes(head)) head++;
          const pos = e.tail ? (newTail[tailIdx++] ?? view.wall.size - 1) : head++;
          const key = me === e.seat ? `id:${e.tile}` : hidden(e.seat, count[e.seat]!);
          tr.apply([[`w:${pos}`, key]]);
          plan.origins.set(key, wallSlotWorld(view, pos));
          count[e.seat]!++;
          mark(key);
          plan.cues.push({ at: t, event: e });
          t += plan.dealing ? 60 : STEP * 0.6;
          break;
        }
        case 'redeem': {
          if (me !== e.seat) {
            const key = hidden(e.seat, count[e.seat]! - 1);
            tr.apply([[key, `id:${e.tile}`], [`id:${e.joker}`, key]]);
            mark(key);
          } else mark(`id:${e.joker}`);
          mark(`id:${e.tile}`);
          plan.cues.push({ at: t, event: e });
          t += STEP;
          break;
        }
        case 'kita':
        case 'flower': {
          if (me !== e.seat) takeHidden(e.seat, [e.tile], true);
          else {
            mark(`id:${e.tile}`);
            count[e.seat]!--;
          }
          plan.cues.push({ at: t, event: e });
          t += plan.dealing ? 70 : STEP * 0.7;
          break;
        }
        case 'discard': {
          if (me !== e.seat) {
            const n = count[e.seat]!;
            if (e.tsumogiri || n <= 1) takeHidden(e.seat, [e.tile], true);
            else {
              const r = Math.floor(Math.random() * (n - 1));
              tr.apply([
                [hidden(e.seat, r), `id:${e.tile}`],
                [hidden(e.seat, n - 1), hidden(e.seat, r)],
              ]);
              count[e.seat] = n - 1;
              mark(`id:${e.tile}`);
              plan.delays.set(hidden(e.seat, r), t + 160);
            }
          } else {
            mark(`id:${e.tile}`);
            count[e.seat]!--;
          }
          plan.cues.push({ at: t, event: e });
          t += STEP;
          if (e.reveal) {
            layDown(e.seat, e.reveal);
            open.set(e.seat, e.reveal);
            t += STEP;
          }
          break;
        }
        case 'call':
        case 'kan': {
          const fromHand = e.meld.tiles.filter((x) => x !== e.meld.called);
          if (e.type === 'kan' && e.meld.type === 'kakan') {
            const added = e.meld.added!;
            if (me !== e.seat) takeHidden(e.seat, [added], true);
            else count[e.seat]!--;
            mark(`id:${added}`);
          } else {
            const mask = fromHand.includes(HIDDEN) ? `k:${e.seat}:${view.players[e.seat]!.melds.length - 1}` : undefined;
            const shown = open.get(e.seat);
            if (me !== e.seat && shown) {
              const drawn = fromHand.find((id) => !shown.includes(id));
              if (drawn !== undefined) tr.apply([[hidden(e.seat, count[e.seat]! - 1), `id:${drawn}`]]);
              count[e.seat]! -= fromHand.length;
            } else if (me !== e.seat) takeHidden(e.seat, fromHand, false, mask);
            else count[e.seat]! -= fromHand.length;
            for (const [i, id] of e.meld.tiles.entries()) mark(mask ? `${mask}:${i}` : `id:${id}`);
          }
          plan.cues.push({ at: t, event: e });
          t += STEP * 1.4;
          break;
        }
        case 'exchangeDone': {
          if (me !== null) {
            const to = ((me + e.direction) % 4) as Seat;
            const from = ((me - e.direction + 4) % 4) as Seat;
            for (const id of e.given[me] ?? []) plan.exits.set(`id:${id}`, seatHandWorld(view, to));
            for (const id of e.received[me] ?? []) {
              plan.origins.set(`id:${id}`, seatHandWorld(view, from));
              plan.delays.set(`id:${id}`, t + 500);
            }
          }
          plan.cues.push({ at: t, event: e });
          t += 900;
          break;
        }
        case 'win': {
          const w = e.win;
          if (!w.tsumo) {
            /* ron: the tile moves from the pond */
          } else if (me !== w.seat) takeHidden(w.seat, [w.tile], true);
          else count[w.seat]!--;
          mark(`id:${w.tile}`);
          plan.moves.set(`id:${w.tile}`, { dur: WIN_FLIGHT, arc: 1.1 });
          plan.cues.push({ at: t, event: e });
          t += STEP * 2;
          break;
        }
        case 'handEnd': {
          for (const r of e.result.revealed) layDown(r.seat, r.tiles);
          plan.cues.push({ at: t, event: e });
          t += 400;
          break;
        }
        default:
          plan.cues.push({ at: t, event: e });
      }
    }
    plan.renames = tr.result();
    return plan;
  }

  // ───────────────────────────── console ─────────────────────────────

  private updateConsole(anew = false): void {
    const v = this.view;
    if (!v) return;
    const seats = [0, 1, 2, 3].map((rel) => {
      const p = v.players.find((player) => relSeat(v, player.seat) === rel);
      if (!p) return { wind: '', dealer: false, points: '', active: false };
      const abs = p.seat;
      return {
        wind: WIND_KANJI[p.wind] ?? '',
        dealer: abs === v.dealer,
        points: sum(v, p.points, LONG),
        active: v.turn === abs && (v.phase === 'turn' || v.phase === 'claim'),
      };
    });
    this.table.console.draw({
      roundGlyph: WIND_KANJI[v.roundWind] ?? '東',
      label: tr(v.handLabel),
      remaining: v.wall.remaining,
      seats,
    }, anew);
  }

  // ───────────────────────────── interaction ─────────────────────────────

  private isClickableKey(key: string): boolean {
    if (!key.startsWith('id:')) return false;
    return this.interaction.clickable.has(Number(key.slice(3)));
  }

  private press: TilePress | null = null;
  private tapTimer: ReturnType<typeof setTimeout> | undefined;
  private touch = false;

  private pointAt(e: MouseEvent): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private cancelPress = () => {
    clearTimeout(this.tapTimer);
    this.press = null;
    this.setHover(null);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.touch = e.pointerType === 'touch';
    if (!this.touch) {
      clearTimeout(this.tapTimer);
      return;
    }
    this.cancelPress();
    this.pointerInside = false;
    if (!e.isPrimary) return;
    this.pointAt(e);
    const hit = this.pickAny();
    const key = hit?.own && this.isClickableKey(hit.key) ? hit.key : null;
    this.press = new TilePress(e, key, this.view);
    this.tapTimer = setTimeout(this.inspectTouch, HOLD_MS);
  };

  private inspectTouch = () => {
    if (!this.press) return;
    this.press.inspecting = true;
    this.setHover(this.pickAny());
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const press = this.press;
      if (press?.id !== e.pointerId) return;
      this.pointAt(e);
      if (press.move(e)) this.inspectTouch();
      return;
    }
    clearTimeout(this.tapTimer);
    this.pointAt(e);
    this.pointerInside = true;
    this.pickHover();
  };

  private onPointerUp = (e: PointerEvent) => {
    const press = this.press;
    if (press?.id !== e.pointerId) return;
    this.press = null;
    clearTimeout(this.tapTimer);
    this.pointAt(e);
    const hit = this.pickAny();
    if (hit?.own && this.isClickableKey(hit.key) && press.tapped(e, hit.key, this.view)) {
      this.cb.onClick(Number(hit.key.slice(3)));
      if (!this.isClickableKey(hit.key)) return;
    }
    this.setHover(hit);
    if (hit) this.tapTimer = setTimeout(() => this.setHover(null), 2600);
  };

  private onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.pointerInside = false;
    this.setHover(null);
  };

  private onClick = (e: MouseEvent) => {
    // Touch was handled on release. Browsers also synthesize a mouse click after a tap.
    if (this.touch || e.button !== 0) return;
    this.pointAt(e);
    const key = this.tiles.pick(this.pointer, this.camera, (k, region) => OWN(region) && this.isClickableKey(k));
    if (key) this.cb.onClick(Number(key.slice(3)));
  };

  /** Own hand tiles first; then any face-up tile on the table. */
  private pickAny(): { key: string; own: boolean } | null {
    const own = this.tiles.pick(this.pointer, this.camera, (k, region) => OWN(region) && k.startsWith('id:'));
    if (own) return { key: own, own: true };
    const seen = this.tiles.pick(this.pointer, this.camera, (_k, region, faceUp) => faceUp && !OWN(region));
    return seen ? { key: seen, own: false } : null;
  }

  private pickHover(): void {
    if (!this.pointerInside) return;
    this.setHover(this.pickAny());
  }

  private setHover(h: { key: string; own: boolean } | null): void {
    if ((h?.key ?? null) === this.hoverKey && (h?.own ?? false) === this.hoverOwn) return;
    this.hoverKey = h?.key ?? null;
    this.hoverOwn = h?.own ?? false;
    this.applyHover();
  }

  /** Lift, cursor and callback for the current hover (also after the table changes under it). */
  private applyHover(): void {
    this.requestFrame();
    const key = this.hoverKey;
    const id = key ? this.tiles.idOf(key) : null;
    const region = key ? this.tiles.regionOf(key) : null;
    if (key && (id === null || this.hoverOwn !== OWN(region))) {
      this.hoverKey = null;
      this.hoverOwn = false;
    }
    const clickable = this.hoverKey ? this.isClickableKey(this.hoverKey) : false;
    this.tiles.setLift(this.hoverOwn ? this.hoverKey : null, clickable ? 0.5 : 0.18);
    this.renderer.domElement.style.cursor = clickable ? 'pointer' : '';
    if (this.hoverKey && id !== null) this.cb.onHover(id, this.screenAnchor(this.hoverKey), this.hoverOwn);
    else this.cb.onHover(null, null, false);
  }

  private screenAnchor(key: string): { x: number; y: number } | null {
    const p = this.tiles.worldPosition(key);
    if (!p) return null;
    p.y += 1.1;
    if (OWN(this.tiles.regionOf(key))) p.z -= 0.58;
    p.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** Screen anchor above one of the viewer's tiles (keyboard focus, tooltips). */
  anchorOfTile(id: number): { x: number; y: number } | null {
    return this.screenAnchor(`id:${id}`);
  }

  /** Keyboard focus: lift a tile as if hovered. */
  focusTile(id: number): void {
    this.requestFrame();
    clearTimeout(this.tapTimer);
    this.pointerInside = false;
    const key = `id:${id}`;
    this.hoverKey = key;
    this.hoverOwn = true;
    this.tiles.setLift(key, this.isClickableKey(key) ? 0.5 : 0.18);
  }

  /**
   * Screen position of a seat's area, for call stamps. Measured from where the camera is headed, so
   * a stamp made as it starts to lean in ends up clear of the winner's tiles.
   */
  seatAnchor(rel: number): { x: number; y: number } {
    // on a phone the stamp is large beside the table, so it stands further in from the hands
    const small = Math.min(this.container.clientWidth, this.container.clientHeight) <= 600;
    const near = small ? 6 : 8.2;
    const far = small ? -4.4 : -6.4;
    const p = [new Vector3(0, 0.5, near), new Vector3(8.2, 0.5, 0), new Vector3(0, 0.5, far), new Vector3(-8.2, 0.5, 0)][rel]!;
    const { position, quaternion } = this.camera;
    const now = { pos: position.clone(), quat: quaternion.clone() };
    this.poseCamera(this.lean?.to ?? 0);
    this.camera.updateMatrixWorld();
    p.project(this.camera);
    position.copy(now.pos);
    quaternion.copy(now.quat);
    this.camera.updateMatrixWorld();
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  // ───────────────────────────── frame loop ─────────────────────────────

  private resize(): void {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    const level = this.budget.level;
    const ratio = renderRatio(level, w, h, window.devicePixelRatio);
    this.renderer.setDrawingBufferSize(w, h, ratio);
    const { shadow: size, gloss } = QUALITY[level];
    this.renderer.shadowMap.enabled = size > 0;
    this.table.setShadowSize(size);
    this.table.setFinish(gloss);
    this.tiles.setFinish(gloss, level !== 'saver');
    this.requestFrame();
    this.camera.aspect = w / h;
    this.frame();
  }

  /** Frame the table: binary-search the camera distance so the key points fit the viewport. */
  private frame(): void {
    const aspect = this.camera.aspect;
    const pitch = (aspect >= 1.3 ? 51 : aspect >= 0.9 ? 56 : 63) * (Math.PI / 180);
    const { pos, target } = this.seatPose;
    target.set(0, 0, aspect >= 1.3 ? 1.2 : 1.0);
    const pts = [
      new Vector3(-9.5, 1.4, -12.8),
      new Vector3(9.5, 1.4, -12.8),
      new Vector3(0, 0, -15.2),
      new Vector3(-12.9, 1.4, -8),
      new Vector3(12.9, 1.4, -8),
      new Vector3(-12.9, 1.4, 6),
      new Vector3(12.9, 1.4, 6),
      new Vector3(-10.5, 2.3, 13.95),
      new Vector3(10.5, 2.3, 13.95),
      new Vector3(-10.5, 0.95, 15.6),
      new Vector3(10.5, 0.95, 15.6),
    ];
    // vertical room reserved for the HUD (bottom action bar, top info)
    const limX = 0.985;
    const limTop = 0.93;
    const limBottom = -0.955;
    const tmp = new Vector3();
    let lo = 10;
    let hi = 140;
    for (let it = 0; it < 30; it++) {
      const d = (lo + hi) / 2;
      this.camera.position.set(0, Math.sin(pitch) * d, target.z + Math.cos(pitch) * d);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      this.camera.updateProjectionMatrix();
      let ok = true;
      for (const p of pts) {
        tmp.copy(p).project(this.camera);
        if (Math.abs(tmp.x) > limX || tmp.y > limTop || tmp.y < limBottom) {
          ok = false;
          break;
        }
      }
      if (ok) hi = d;
      else lo = d;
    }
    const d = hi;
    pos.set(0, Math.sin(pitch) * d, target.z + Math.cos(pitch) * d);
    this.placeCamera();
    this.camera.updateProjectionMatrix();
  }

  /** Put the camera at its seat, or part of the way (`k`) toward the winner it is leaning in to. */
  private poseCamera(k: number): void {
    const { pos, target } = this.seatPose;
    const look = target.clone();
    const back = pos.clone().sub(target);
    if (this.lean && k > 0) {
      // a narrow screen already fits the table edge to edge: turn toward the winner, hardly nearer
      const wide = this.camera.aspect >= 1.3;
      const to = [new Vector3(0, 0, 5), new Vector3(4, 0, 3), new Vector3(0, 0, -3.4), new Vector3(-4, 0, 3)][this.lean.rel]!;
      look.lerp(to, k * (wide ? 1 : 0.35));
      back.multiplyScalar(1 - k * (wide ? 0.17 : 0.03));
    }
    this.camera.position.copy(look).add(back);
    this.camera.lookAt(look);
  }

  private placeCamera(): void {
    this.poseCamera(this.lean?.at ?? 0);
  }

  /** Returns true while the camera is on its way. */
  private moveCamera(now: number): boolean {
    const l = this.lean;
    if (!l || l.at === l.to) return false;
    const t = Math.max(0, Math.min(1, (now - l.start) / l.dur));
    l.at = t >= 1 ? l.to : l.from + (l.to - l.from) * smooth(t);
    this.placeCamera();
    if (l.at === 0 && l.to === 0) this.lean = null;
    return true;
  }

  // All scene mutations wake the stage. A settled hand costs no WebGL
  // frames while waiting for input. Only moving geometry needs fresh shadows.
  private requestFrame = () => {
    if (!this.disposed && this.warm && !this.raf) this.raf = requestAnimationFrame(this.loop);
  };

  private loop = (now: number) => {
    this.raf = 0;
    if (this.disposed) return;
    if (!frameDue(now, this.drawn)) return this.requestFrame();
    this.drawn = now;
    const dt = this.last ? now - this.last : 16;
    if (this.last && this.budget.sample(dt)) {
      saveLevel(this.budget.level);
      this.resize();
    }
    const rolling = this.dice.update(now);
    const moving = this.tiles.update(now, Math.min(dt, 64)) || rolling;
    const passing = [this.moveCamera(now), this.celebration.update(now)].some(Boolean);
    if (moving && this.pointerInside) this.pickHover();
    // Let hints settle to a steady highlight instead of repainting a waiting table forever.
    const pulsing = this.interaction.emphasis.size > 0 && !this.settings.reducedMotion && now < this.pulseUntil;
    this.paint(pulsing ? 0.5 + 0.5 * Math.cos((this.pulseUntil - now) / 255) : 1);
    const m = this.table.marker;
    const tgt = this.lastDiscardKey ? this.tiles.target(this.lastDiscardKey) : null;
    m.visible = !!tgt && !this.tiles.busy;
    if (tgt) m.position.set(tgt.pos.x, tgt.pos.y + 1.2, tgt.pos.z - 0.22);
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled && (moving || this.relit || !this.table.keyLight.shadow.map);
    this.relit = false;
    this.renderer.render(this.scene, this.camera);
    const busy = moving || pulsing || passing;
    this.last = busy ? now : 0;
    if (busy) this.requestFrame();
  };

  private paint(pulse: number): void {
    const it = this.interaction;
    const hover = this.hoverKey;
    // enough to tell apart at a glance, light enough to read the face at any size
    const shade = (region: Region | null, id: number) => (region === 'pond' && this.settings.discardMarks && this.thrownBack.has(id) ? THROWN_BACK_DIM : 0);
    this.tiles.paint((key, region, id) => {
      if (id === null) return null;
      const dim = shade(region, id);
      if (key === hover && this.isClickableKey(key)) return { tint: TINT_HOVER };
      if (key === hover && !OWN(region)) return { tint: TINT_INSPECT, dim };
      if (it.emphasis.has(id)) return { tint: [0.22 * pulse + 0.06, 0.15 * pulse + 0.04, 0.03], dim };
      if ((region === 'hand' || region === 'drawn') && it.dimmed.has(id)) return { dim: 1 };
      if (region !== 'hand' && region !== 'drawn' && it.highlightKinds.has(kindOf(id))) return { tint: TINT_KIND, dim };
      if (it.wild !== null && kindOf(id) === it.wild) return { tint: TINT_WILD, dim };
      return dim ? { dim } : null;
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    const el = this.renderer.domElement;
    clearTimeout(this.tapTimer);
    el.removeEventListener('webglcontextrestored', this.requestFrame);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.cancelPress);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    el.removeEventListener('click', this.onClick);
    this.table.dispose();
    this.tiles.dispose();
    this.dice.dispose();
    this.celebration.dispose();
    this.atlasTex.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

function sameSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export type { Region };
