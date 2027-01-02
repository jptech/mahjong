/** How a match ended, beside the table it was played on. */
import { useState } from 'preact/hooks';
import { getVariant, type PlayerView } from '@mahjong/engine';
import { para, t, tr } from '../../i18n/index.ts';
import { brokeSeats } from '../../state/match.ts';
import { change, pointValueOf, sum } from '../../state/money.ts';
import { seatName, type GameSession } from '../../state/session.ts';
import { standing, winnings } from '../../state/winnings.ts';
import { portrait } from '../art.ts';
import { goneBroke, HandReport } from '../game/Result.tsx';
import { Icon } from '../icons.tsx';
import { Sheet } from '../Sheet.tsx';
import { Section } from './TableScreen.tsx';

/** The match that has just ended at this table, until the next one begins. */
export function finished(s: GameSession | null, kind: GameSession['transport']['kind']): { s: GameSession; view: PlayerView } | null {
  const view = s?.transport.kind === kind ? s.view.value : null;
  return s && view?.phase === 'gameEnd' && view.standings ? { s, view } : null;
}

export function Standings({ s, view }: { s: GameSession; view: PlayerView }) {
  const [last, setLast] = useState(false);
  const order = (view.standings ?? []).slice().sort((a, b) => a.rank - b.rank);
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  const broke = brokeSeats(view, view.players.map((p) => p.points));
  const money = pointValueOf(view) > 0;
  const record = money && s.transport.kind === 'local' ? winnings.value : null;
  const first = order[0];
  const title = first?.seat === view.seat ? t('You win the match') : t('{name} wins the match', { name: first ? seatName(s, first.seat) : '' });
  return (
    <Section kind="final" title={title}>
      <p class="soft" role="status">
        {para(
          t('{ruleset}, one hand played.|{ruleset}, {n} hands played.', { ruleset: tr(getVariant(view.variant).name), n: view.handsPlayed }),
          broke.length > 0 && t('{who}, which ended the match.', { who: goneBroke(s, broke) }),
        )}
      </p>
      <ol class="standings">
        {order.map((x) => (
          <li key={x.seat} class={`standing${x.rank === 1 ? ' first' : ''}`}>
            <span class="rank">{x.rank}</span>
            <img src={portrait(s.seats.value[x.seat]?.avatar)} alt="" />
            <b>{seatName(s, x.seat)}</b>
            <span class="final num">
              {sum(view, x.points)}
              {/* without a stack to start from, the total already is the change */}
              {money && rules.startingPoints ? <small class={`delta ${x.points < rules.startingPoints ? 'down' : 'up'}`}>{change(view, x.points - rules.startingPoints)}</small> : null}
              {rules.riichi ? <small>{t('{score} after uma', { score: (x.score > 0 ? '+' : '') + x.score.toFixed(1) })}</small> : null}
              {rules.placementPoints ? <small>{t('{n} table point|{n} table points', { n: x.score.toLocaleString('en-US', { maximumFractionDigits: 2 }) })}</small> : null}
            </span>
          </li>
        ))}
      </ol>
      {record ? <p class="winnings">{t('{standing} after your first match for money against the house.|{standing} after {n} matches for money against the house.', { standing: standing(record), n: record.matches })}</p> : null}
      {view.lastResult ? <button class="link more-link" onClick={() => setLast(true)}>{t('Show the last hand')}<Icon name="next" size={18} /></button> : null}
      {last && view.lastResult ? (
        <Sheet title={t('The last hand')} kind="wide" onClose={() => setLast(false)}>
          <div class="result"><HandReport s={s} view={view} result={view.lastResult} wins={view.lastResult.wins} /></div>
        </Sheet>
      ) : null}
    </Section>
  );
}
