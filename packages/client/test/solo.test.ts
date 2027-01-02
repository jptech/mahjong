/** Setting a table up to play the house: who sits there, how hard they play, and that it is remembered. */
import { afterEach, expect, test } from 'bun:test';
import { PERSONAS } from '@mahjong/ai';
import { seatCount, VARIANT_LIST } from '@mahjong/engine';
import { guestCount, guests, levels, seatGuest, setGame, setGuestLevel, soloConfig } from '../src/state/solo.ts';
import { settings, updateSettings } from '../src/state/settings.ts';

const before = settings.value;
afterEach(() => updateSettings(before));

test('three different people sit around you, and none of them looks like you', () => {
  for (const { id: avatar } of PERSONAS) for (const { id: chosen } of PERSONAS) {
    updateSettings({ avatar, lastOpponents: [chosen, chosen, 'nobody'] });
    const now = guests.value;
    expect(new Set([...now, avatar]).size).toBe(4);
    if (chosen !== avatar) expect(now[0]).toBe(chosen);
  }
});

test('whoever is chosen for a seat changes places with the one who had it', () => {
  updateSettings({ avatar: 'cat', lastOpponents: ['fox', 'tiger', 'crane'] });
  seatGuest(0, 'crane');
  expect(guests.value).toEqual(['crane', 'tiger', 'fox']);
  seatGuest(1, 'owl');
  expect(guests.value).toEqual(['crane', 'owl', 'fox']);
  expect(settings.value.lastOpponents).toEqual(['crane', 'owl', 'fox']);
});

test('each of them can play at a level of their own, or all of them at one', () => {
  setGuestLevel('easy');
  expect(levels.value).toEqual(['easy', 'easy', 'easy']);
  setGuestLevel('hard', 1);
  expect(levels.value).toEqual(['easy', 'hard', 'easy']);
  // the level of the table comes back once they agree again
  setGuestLevel('hard', 0);
  setGuestLevel('hard', 2);
  expect([settings.value.level, settings.value.lastLevels]).toEqual(['hard', null]);
  setGuestLevel('easy', 2);
  setGuestLevel('normal');
  expect(levels.value).toEqual(['normal', 'normal', 'normal']);
});

test('each ruleset keeps its own options and its own number of seats', () => {
  setGame('hk', { minFaan: 1 });
  setGame('riichi');
  expect(soloConfig.value.variant).toBe('riichi');
  setGame('hk');
  expect(soloConfig.value).toEqual({ variant: 'hk', opts: { minFaan: 1 } });
  for (const v of VARIANT_LIST) {
    setGame(v.id);
    expect(guestCount.value).toBe(seatCount(soloConfig.value) - 1);
  }
});
