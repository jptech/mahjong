/** Competition kongs stay private in both snapshots and event streams until the hand ends. */
import { expect, test } from 'bun:test';
import { Game, HIDDEN, parseTiles, projectView, redactEvent, stackWall, type RulesetConfig } from '../src/index.ts';

const visible = parseTiles('1111m').sort((a, b) => a - b);

function declare(config: RulesetConfig) {
  const walls = [stackWall(config, { hands: ['1111m123456p789s'], draws: '7z', tail: '7z' })];
  const game = Game.create(config, 'kong', { walls });
  game.start();
  const events = game.act(0, { type: 'ankan', kind: 0 });
  const kan = events.find((event) => event.type === 'kan')!;
  return { game, kan, walls };
}

test('competition play hides a concealed kong from opponents and spectators, even on reconnect', () => {
  const config: RulesetConfig = { variant: 'mcr', opts: {} };
  const { game, kan, walls } = declare(config);
  const hidden = visible.map(() => HIDDEN);
  const replay = Game.replay(config, 'kong', game.log, { walls });
  for (const seat of [null, 1, 2, 3]) {
    expect(redactEvent(kan, seat)).toMatchObject({ meld: { type: 'ankan', tiles: hidden } });
    expect(projectView(game, seat).players[0]!.melds[0]?.tiles).toEqual(hidden);
    expect(projectView(replay, seat).players[0]!.melds[0]?.tiles).toEqual(hidden);
  }
  expect(redactEvent(kan, 0)).toMatchObject({ meld: { tiles: visible } });
  expect(projectView(game, 0).players[0]!.melds[0]?.tiles).toEqual(visible);
  game.act(0, { type: 'tsumo' });
  expect(projectView(game, null).players[0]!.melds[0]?.tiles).toEqual(visible);
});

test('Riichi still announces the kind when declaring a concealed kan', () => {
  const { game, kan } = declare({ variant: 'riichi', opts: {} });
  expect(redactEvent(kan, null)).toMatchObject({ meld: { tiles: visible } });
  expect(projectView(game, 1).players[0]!.melds[0]?.tiles).toEqual(visible);
});
