/** What a seat may count as seen: only tiles that lie face up on the table or in its own hand. */
import { expect, test } from 'bun:test';
import { Game, HIDDEN, kindOf, projectView, redactEvent, Rng, type GameEvent } from '@mahjong/engine';
import { decide, PERSONAS, seenCounts } from '../src/index.ts';

/** Play a Sichuan game until someone wins while the hand goes on. */
function firstMidHandWin(seed: string): { game: Game; event: Extract<GameEvent, { type: 'win' }> } {
  const game = Game.create({ variant: 'sichuan', opts: {} }, seed);
  const rng = new Rng(seed);
  game.start();
  for (let guard = 0; guard < 5000 && !game.over; guard++) {
    const d = game.decisions()[0]!;
    const events = game.act(d.seat, decide(projectView(game, d.seat), PERSONAS[d.seat]!, () => rng.next()));
    const win = events.find((e): e is Extract<GameEvent, { type: 'win' }> => e.type === 'win');
    if (win && game.state.hand!.phase.t !== 'handEnd') return { game, event: win };
  }
  throw new Error('no mid-hand win found');
}

test('a win during a bloody battle shows the winning tile and nothing else of the hand', () => {
  const { game, event } = firstMidHandWin('seen-1');
  const winner = event.win.seat;
  const other = (winner + 1) % 4;

  // the event keeps the winner's concealed tiles from everyone else
  const theirs = redactEvent(event, other);
  expect(theirs.type === 'win' && theirs.win.hand.every((t) => t === HIDDEN)).toBe(true);
  const spectators = redactEvent(event, null);
  expect(spectators.type === 'win' && spectators.win.hand.every((t) => t === HIDDEN)).toBe(true);
  const own = redactEvent(event, winner);
  expect(own.type === 'win' && own.win.hand).toEqual(event.win.hand);
  // nor how those tiles split into sets, which would name them
  expect(event.win.evaluation.groups?.length).toBeGreaterThan(0);
  expect(theirs.type === 'win' && 'groups' in theirs.win.evaluation).toBe(false);
  expect(spectators.type === 'win' && 'groups' in spectators.win.evaluation).toBe(false);
  expect(own.type === 'win' && own.win.evaluation.groups).toEqual(event.win.evaluation.groups);

  // the view names the winning tile, which lies face up, and it is counted as seen exactly once
  const view = projectView(game, other);
  expect(view.players[winner]!.winTile).toBe(event.win.tile);
  const k = kindOf(event.win.tile);
  const visible = new Set<number>();
  for (const t of [...view.hand, ...(view.drawn !== null ? [view.drawn] : []), ...view.doraIndicators]) visible.add(t);
  for (const p of view.players) {
    for (const d of p.discards) if (!d.claimed) visible.add(d.tile);
    for (const m of p.melds) for (const t of m.tiles) visible.add(t);
  }
  visible.add(event.win.tile);
  const copies = [...visible].filter((t) => kindOf(t) === k).length;
  expect(seenCounts(view).unseen[k]).toBe(4 - copies);
});

test('counting seen tiles never reads another player’s concealed hand', () => {
  const { game } = firstMidHandWin('seen-2');
  for (const seat of [0, 1, 2, 3]) {
    const view = projectView(game, seat);
    const unseen = seenCounts(view).unseen;
    // every tile still hidden from this seat (other hands and the wall) must be counted as unseen
    const hidden = new Array<number>(34).fill(0);
    const h = game.state.hand!;
    h.players.forEach((p, i) => {
      if (i !== seat) for (const t of p.hand) if (t < 136 && t !== view.players[i]!.winTile) hidden[kindOf(t)]!++;
    });
    for (let pos = h.head; pos < h.wall.length; pos++) {
      const t = h.wall[pos]!;
      if (t < 136 && !h.tailTaken.includes(pos)) hidden[kindOf(t)]!++;
    }
    // Sichuan plays the three suits only
    for (let k = 0; k < 27; k++) expect(unseen[k]).toBe(hidden[k]!);
  }
});
