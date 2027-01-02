/**
 * The one table in 3D. Screens borrow it, so the table you sit down at is the table you play on:
 * going from one screen to the next moves the camera and sets nothing up again.
 */
import { effect, signal } from '@preact/signals';
import type { Beside, Shot } from '../scene/framing.ts';
import { Stage, type StageCallbacks, type StageSettings } from '../scene/stage.ts';
import { atlas } from '../state/app.ts';
import { settings, type Settings } from '../state/settings.ts';

export const stageRef = signal<Stage | null>(null);

/** How long the table waits for another screen to take it before it is put away (ms). */
const WAIT = 1500;
let quality: Settings['quality'] | null = null;
let holder = 0;
let putAway: ReturnType<typeof setTimeout> | undefined;

const look = (s: Settings): StageSettings => ({ room: s.room, felt: s.felt, tiles: s.tiles, speed: s.speed, reducedMotion: s.reducedMotion, quality: s.quality, discardMarks: s.discardMarks, lang: s.lang });

function dispose(): void {
  stageRef.peek()?.dispose();
  stageRef.value = null;
}

/** Put the table into `container`. Null before the tile faces are drawn. */
export function borrowStage(container: HTMLElement, shot: Shot, cb: StageCallbacks, beside: Beside): { stage: Stage; release: () => void } | null {
  const faces = atlas.peek(), s = settings.peek();
  if (!faces) return null;
  clearTimeout(putAway);
  const mine = ++holder;
  // a canvas keeps the antialiasing it was made with
  if (stageRef.peek() && quality !== s.quality) dispose();
  const there = stageRef.peek();
  if (there) there.moveTo(container, cb, shot, beside);
  quality = s.quality;
  const stage = there ?? new Stage(container, faces, look(s), cb, shot, beside);
  stageRef.value = stage;
  return {
    stage,
    release() {
      if (holder !== mine) return;
      stage.onFrame = null;
      putAway = setTimeout(dispose, WAIT);
    },
  };
}

effect(() => {
  const s = settings.value;
  if (s.quality === quality) stageRef.peek()?.applySettings(look(s));
});
effect(() => {
  if (atlas.value) stageRef.peek()?.setAtlas(atlas.value);
});
