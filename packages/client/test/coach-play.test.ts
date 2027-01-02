/** Play an entire match from the coach's prompts alone, including mandatory passes and calls. */
import { expect, test } from 'bun:test';
import { Game, kindOf, projectView, VARIANT_LIST, type Action } from '@mahjong/engine';
import { PERSONAS } from '@mahjong/ai';
import { advise, type Advice } from '../src/tutorial/coach.ts';

// Reconstruct only what the coach actually points at. Don't let a bot fill in missing advice.
function suggestedMove(a: Advice): Action {
  if (a.tile !== undefined) return { type: 'discard', tile: a.tile, ...(a.action === 'riichi' ? { riichi: true } : {}) };
  if (a.count !== undefined) return { type: 'exchange', tiles: [], count: a.count };
  if (a.exchange) return { type: 'exchange', tiles: a.exchange };
  if (a.dingque !== undefined) return { type: 'dingque', suit: a.dingque };
  const tiles = a.callTiles ?? [];
  switch (a.action) {
    case 'ron':
    case 'tsumo':
    case 'kyuushu':
    case 'pass':
    case 'minkan':
      return { type: a.action };
    case 'ankan':
      expect(tiles).toHaveLength(4);
      return { type: 'ankan', kind: kindOf(tiles[0]!) };
    case 'kakan':
    case 'kita':
      return { type: a.action, tile: tiles[0]! };
    case 'redeem':
      return { type: 'redeem', tile: tiles[0]!, joker: tiles[1]! };
    case 'expose':
      return { type: 'expose', tiles };
    case 'pon':
    case 'chi':
      expect(tiles).toHaveLength(2);
      return { type: a.action, tiles: [tiles[0]!, tiles[1]!] };
    default:
      throw new Error(`No playable suggestion in ${JSON.stringify(a)}`);
  }
}

for (const variant of VARIANT_LIST) {
  for (const preset of variant.presets) {
    const name = `${variant.id}/${preset.id}`;
    test(`${name} accepts every coached move, takes or weighs every win and replays exactly`, () => {
      const config = { variant: variant.id, opts: preset.opts };
      const seed = `validate-coach-${name}`;
      const game = Game.create(config, seed);
      game.start();
      let step = 0;
      while (!game.over) {
        if (++step > 50_000) throw new Error('Runaway match');
        const { seat } = game.decisions()[0]!;
        const view = projectView(game, seat);
        const o = view.options!;
        if (o.kind === 'continue') {
          game.act(seat, { type: 'continue' });
          continue;
        }
        const tip = advise(view, s => PERSONAS[s]!.name);
        if (!tip) throw new Error(`Missing advice for seat ${seat} at step ${step}`);
        expect(tip.say).not.toMatch(/undefined|NaN/);
        const move = suggestedMove(tip);
        if (o.kind === 'claim' && o.ron) expect(move.type).toBe('ron');
        // with a wild tile the coach may hold out for a better win, but never without saying what is turned down
        if (o.kind === 'turn' && o.tsumo && !(view.wild && tip.say.startsWith('You could win now'))) expect(move.type).toBe('tsumo');
        game.act(seat, move);
      }
      expect(Game.replay(config, seed, game.log).state).toStrictEqual(game.state);
    }, 15_000);
  }
}
