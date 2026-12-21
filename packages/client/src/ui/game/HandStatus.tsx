/**
 * "You are ready" card: once your hand is one tile from complete it stays on screen between
 * turns, showing the tiles that finish it, how many of each are still unseen, and, when the rules
 * would not let one of them win (no yaku, too few faan, furiten), why. It reports the hand without
 * a tile you have just drawn, which is the hand you return to when you throw that tile back.
 */
import type { PlayerView } from '@mahjong/engine';
import { handStatus } from '../../state/hints.ts';
import { Tile } from '../Tile.tsx';

export function HandStatus({ view }: { view: PlayerView }) {
  const st = handStatus(view);
  if (!st) return null;
  const { hint, note } = st;
  const dead = hint.ways === 'none';
  // the heading carries the gist by itself: on a small screen it is all there is room for
  const head = dead
    ? 'One tile from complete, but it can’t win yet'
    : hint.furiten
      ? 'Ready, but furiten: self-draw only'
      : hint.ways === 'selfDraw'
        ? 'Ready: self-draw only'
        : 'Ready: waiting on';
  return (
    <div class={`hand-status plaque${dead || hint.furiten || hint.ways === 'selfDraw' ? ' blocked' : ''}`} role="status">
      <small class="head">{head}</small>
      <span class="tiles">
        {hint.waits.map((w) => (
          <span key={w.kind} class={`wait${w.ron || w.tsumo ? '' : ' dead'}`}>
            <Tile kind={w.kind} size={24} />
            <small class="num">{!w.ron && !w.tsumo ? 'no win' : hint.ways === 'some' && !w.ron ? 'self-draw' : `${w.left} left`}</small>
          </span>
        ))}
      </span>
      {note ? <small class="note">{note}</small> : null}
    </div>
  );
}
