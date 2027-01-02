/**
 * "You are ready" card: once your hand is one tile from complete it stays on screen between
 * turns, showing the tiles that finish it, how many copies of each you have not yet seen, and, when the rules
 * would not let one of them win (no yaku, too few faan, furiten), why. It reports the hand without
 * a tile you have just drawn, which is the hand you return to when you throw that tile back.
 */
import { t } from '../../i18n/index.ts';
import { getVariant, type PlayerView } from '@mahjong/engine';
import { handStatus, waitLabel, winningLeft } from '../../state/hints.ts';
import { Tile } from '../Tile.tsx';

export function HandStatus({ view }: { view: PlayerView }) {
  const st = handStatus(view);
  if (!st) return null;
  const { hint, note } = st;
  const dead = hint.shanten !== 0;
  // where nobody wins on a discard, waiting for your own draw is how the game goes and no warning
  const drawOnly = hint.ways === 'selfDraw' && !getVariant(view.variant).coreRules(view.config.opts).noDiscardWins;
  // the heading carries the gist by itself: on a small screen it is all there is room for
  const head = dead
    ? hint.ways === 'none' ? t('One tile from complete, but it can’t win yet') : t('No winning copies unseen')
    : hint.anyTile && !hint.furiten ? t('Ready: any tile wins')
    : hint.furiten
      ? hint.passedUntil === 'discard' ? t('Ready, but you passed a win') : t('Ready, but furiten: self-draw only')
      : hint.ways === 'selfDraw'
        ? hint.reason === 'Self-draw or rob a kong' ? t('Ready by draw or robbing a kong') : t('Ready: self-draw only')
        : hint.ways === 'discard' ? t('Ready on a discard only') : t('Ready: waiting on');
  return (
    <div class={`hand-status plaque${dead || hint.furiten || drawOnly || hint.ways === 'discard' ? ' blocked' : ''}`} role="status">
      <small class="head">{head}</small>
      <span class="tiles">
        {hint.anyTile ? <small class="num">{t('{count} unseen', { count: winningLeft(hint) })}</small> : hint.waits.map((w) => (
          <span key={w.kind} class={`wait${w.left && (w.ron || w.tsumo) ? '' : ' dead'}`}>
            <Tile kind={w.kind} size={24} />
            <small class="num">{waitLabel(hint, w)}</small>
          </span>
        ))}
      </span>
      {note ? <small class="note">{note}</small> : null}
    </div>
  );
}
