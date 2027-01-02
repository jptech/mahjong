/** The table before anybody plays on it: the walls built, nothing dealt. */
import { Game, projectView, type PlayerView, type RulesetConfig, type Seat } from '@mahjong/engine';

export function bareTable(config: RulesetConfig, seat: Seat | null = 0): PlayerView {
  // the dice lie as they fall for this seed, so the table looks the same every time
  const game = Game.create(config, 'bare');
  game.start();
  const view = projectView(game, seat);
  const { wild: _, ...rest } = view;
  return {
    ...rest,
    wall: { ...view.wall, head: 0, tailTaken: [], doraPositions: [] },
    doraIndicators: [],
    hand: [],
    drawn: null,
    options: null,
    turn: null,
    waitingOn: [],
    players: view.players.map((p) => ({ ...p, handCount: 0, hasDrawn: false, melds: [], flowers: [], discards: [] })),
  };
}
