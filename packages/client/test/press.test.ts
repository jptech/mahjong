/** An inspection gesture must never become a discard, even between two prompt updates. */
import { expect, test } from 'bun:test';
import { Game, projectView } from '@mahjong/engine';
import { HOLD_MS, TilePress } from '../src/scene/press.ts';

const game = Game.create({ variant: 'hk', opts: {} }, 'press');
game.start();
const view = projectView(game, 0);
const start = { pointerId: 1, clientX: 180, clientY: 620, timeStamp: 0 };
const release = { ...start, clientX: 182, timeStamp: 100 };

test('a short tap can play only the tile and decision it began on', () => {
  const press = new TilePress(start, 'id:1', view);
  expect(press.tapped(release, 'id:1', view)).toBe(true);
  expect(press.tapped(release, 'id:2', view)).toBe(false);
  expect(press.tapped({ ...release, pointerId: 2 }, 'id:1', view)).toBe(false);
  expect(press.tapped(release, 'id:1', projectView(game, 0))).toBe(false);
  expect(new TilePress(start, null, view).tapped(release, 'id:1', view)).toBe(false);
});

test('hold, drift before release and sliding back to the same tile are inspection gestures', () => {
  const press = new TilePress(start, 'id:1', view);
  expect(press.tapped({ ...release, timeStamp: HOLD_MS }, 'id:1', view)).toBe(false);
  expect(press.tapped({ ...release, clientX: 191 }, 'id:1', view)).toBe(false);
  const slide = new TilePress(start, 'id:1', view);
  expect(slide.move({ ...start, clientX: 200 })).toBe(true);
  expect(slide.move(start)).toBe(true);
  expect(slide.tapped(release, 'id:1', view)).toBe(false);
});
