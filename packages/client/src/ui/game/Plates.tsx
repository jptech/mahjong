/** A card for everyone at the table: their wind, name and score, and what there is to know of them now. */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { LEVELS } from '@mahjong/ai';
import { WIND_KANJI, type PlayerView, type Seat } from '@mahjong/engine';
import { linkQuality } from '@mahjong/protocol';
import { pack, t, tr } from '../../i18n/index.ts';
import type { Seats } from '../../scene/framing.ts';
import { relSeat } from '../../scene/layout.ts';
import { online } from '../../state/app.ts';
import { change, LONG, sum, TIGHT, unitOf, worth, writer } from '../../state/money.ts';
import { nameOfSeat } from '../../state/people.ts';
import type { Countdown, GameSession, SeatDisplay } from '../../state/session.ts';
import { settings } from '../../state/settings.ts';
import { lineText } from '../../state/talk.ts';
import { SUIT_NAMES, suitName } from '../../tiles/names.ts';
import { portrait } from '../art.ts';
import { Signal, useSpeech } from '../Chat.tsx';
import { CountUp } from '../CountUp.tsx';
import { Icon } from '../icons.tsx';
import { seatTitle, WINDS } from '../table/TableScreen.tsx';
import { Tile } from '../Tile.tsx';
import { HandStatus } from './HandStatus.tsx';

/** The time left for your move: how much of it, and whether you are living on the reserve. */
function useCountdown(deadline: Countdown | null): { seconds: number; part: number; reserve: boolean } | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const used = Math.max(0, now - deadline.began), { base, bank } = deadline;
  const reserve = used > base;
  const left = Math.max(0, base + bank - used);
  return { seconds: Math.ceil(left / 1000), part: reserve ? left / Math.max(1, bank) : (base - used) / Math.max(1, base), reserve };
}

/** Three dots at work, with the word beside them where there is room for it. */
const Busy = ({ words, roomy }: { words: string; roomy: boolean }) => (
  <>
    <span class="thinking" {...(roomy ? { 'aria-hidden': true } : { role: 'img', 'aria-label': words })}><i /><i /><i /></span>
    {roomy ? words : null}
  </>
);

/** Things that stay true of a player for the rest of the hand. */
function chipsOf(view: PlayerView, seat: Seat, you: boolean): ComponentChildren[] {
  const p = view.players[seat]!;
  const result = view.phase === 'handEnd' || view.phase === 'gameEnd' ? view.lastResult : null;
  return [
    p.riichi && <span key="riichi" class="chip riichi">{p.riichi.double ? t('Double riichi') : t('Riichi##declared')}</span>,
    p.reveal && (
      <span key="reveal" class="chip reveal" title={t('This hand lies open. Every payment to or from it is doubled.')}>
        {t('Revealed')}
        {you || result ? null : <span class="tiles" aria-label={t('waiting on')}>{p.reveal.waits.map((k) => <Tile key={k} kind={k} size={18} />)}</span>}
      </span>
    ),
    p.won && <span key="won" class="chip won">{t('Won')}</span>,
    p.missingSuit !== null && (
      <span key="missing" class="chip que" title={t('Missing suit: {suit}', { suit: suitName(p.missingSuit).toLowerCase() })}>
        {pack() ? t('Missing suit: {suit}', { suit: suitName(p.missingSuit) }) : `缺 ${SUIT_NAMES[p.missingSuit]!.glyph}`}
      </span>
    ),
    view.phase === 'handEnd' && result?.kind === 'exhaustive' && result.tenpai.includes(seat) && !p.reveal && <span key="ready" class="chip">{t('Ready')}</span>,
  ].filter(Boolean);
}

export function Plates({ s, view, seats: arranged, seen }: { s: GameSession; view: PlayerView; seats: Seats; /** Who can be seen at the table, and needs no portrait. */ seen: (rel: number) => boolean }) {
  const seats = s.seats.value;
  const deadline = s.decisionId.value ? s.deadline.value : null;
  const clock = useCountdown(deadline);
  const result = view.phase === 'handEnd' || view.phase === 'gameEnd' ? view.lastResult : null;
  const unit = unitOf(view);
  const roomy = arranged === 'wide';
  // a big screen has the room to show a fortune in full
  const cut = roomy ? Infinity : LONG;
  const write = writer(view, cut);
  const friends = s.transport.kind === 'online' ? online.value : null;
  const speech = useSpeech(friends);
  // from left to right, as they sit
  const row = view.players.filter((p) => relSeat(view, p.seat) !== 0).sort((a, b) => relSeat(view, b.seat) - relSeat(view, a.seat));

  const asked = s.options.value?.kind, deciding = !!asked && asked !== 'continue';

  /** What somebody is up to, or else who they are. */
  const status = (d: SeatDisplay | undefined, seat: Seat, you: boolean, active: boolean): ComponentChildren => {
    if (d?.kind === 'human' && !d.connected) return <span class="warn">{t('Reconnecting…')}</span>;
    // a table that runs in this page is as near as can be
    const rtt = !friends || (you && friends.link.kind === 'table') ? undefined : you ? friends.latency.value : d?.rtt;
    // what they are waited for may be the connection
    const lag = typeof rtt === 'number' && linkQuality(rtt) !== 'good' ? <Signal rtt={rtt} /> : null;
    if (you && deciding && asked !== 'turn') return <>{t('Your choice')}{lag}</>;
    if (you && active && view.phase === 'turn') return <>{t('Your turn')}{lag}</>;
    if (view.phase === 'exchange' || view.phase === 'dingque') {
      if (view.players[seat]!.ready) return <span class="yes"><Icon name="check" size={16} />{t('Chosen')}</span>;
      return you ? null : <><Busy words={t('Choosing')} roomy={roomy} />{lag}</>;
    }
    if (active && view.phase === 'turn') return <><Busy words={t('Thinking')} roomy={roomy} />{lag}</>;
    if (d?.kind === 'bot') {
      const level = LEVELS.find((l) => l.id === d.level);
      return !level ? arranged === 'phone' ? t('House') : t('House player') : roomy ? t('House player · {level}', { level: tr(level.name) }) : tr(level.name);
    }
    if (typeof rtt === 'number') return <Signal rtt={rtt} number />;
    if (friends?.room.value?.hostSeat === seat) return t('Host');
    return you ? seatTitle(view.players[seat]!.wind) : null;
  };

  return (
    <>
      {view.players.map((p) => {
        const rel = relSeat(view, p.seat);
        const d = seats[p.seat];
        const you = view.seat === p.seat;
        const yours = you && deciding;
        // while you have a call to decide, it is not up to whoever discarded
        const active = yours || (!deciding && (view.phase === 'turn' || view.phase === 'claim') && view.turn === p.seat);
        const delta = result?.deltas[p.seat] ?? 0;
        const name = you ? t('You') : nameOfSeat(d, p.seat);
        const said = speech.get(p.seat);
        const prefix = d?.kind === 'bot' ? name.indexOf(' ') + 1 : 0;
        const chips = chipsOf(view, p.seat, you);
        const kind = you ? 'you' : d?.kind === 'bot' ? 'house' : 'friend';
        return (
          <div
            key={p.seat}
            class={`plate rel${rel} ${kind}${active ? ' active' : ''}${d && !d.connected ? ' away' : ''}${seen(rel) ? ' seen' : ''}`}
            role="group"
            aria-label={t('{name}, {wind} seat, {sum}', { name, wind: tr(WINDS[p.wind]!), sum: worth(view, p.points) })}
            style={{ '--i': row.indexOf(p), '--of': row.length }}
          >
            <span class={`seat-wind${p.seat === view.dealer ? ' dealer' : ''}`} lang="zh-Hant" title={p.seat === view.dealer ? t('Dealer') : undefined}>{WIND_KANJI[p.wind]}</span>
            {seen(rel) ? null : <img class="plate-face" src={portrait(d?.avatar)} alt="" draggable={false} />}
            <div class="plate-words">
              <b class="who">{prefix > 0 ? <span class="honorific">{name.slice(0, prefix)}</span> : null}{name.slice(prefix)}</b>
              <span class="score num" style={{ '--chars': sum(view, p.points, cut).length }}><CountUp value={p.points * unit} format={write} /></span>
              <div class="plate-note">
                {delta !== 0 ? <b class={`delta num ${delta > 0 ? 'up' : 'down'}`}>{change(view, delta, roomy ? LONG : TIGHT)}</b> : null}
                {chips}
                {delta !== 0 || (chips.length && !yours && (d?.connected ?? true)) ? null : <span class="status">{status(d, p.seat, you, active)}</span>}
              </div>
            </div>
            {you && clock ? (
              <>
                <span class="clock num" role="img" aria-label={t('{n} second left|{n} seconds left', { n: clock.seconds })}>{t('{n} s', { n: clock.seconds })}</span>
                <span class={`time-left${clock.reserve ? ' reserve' : ''}`}><i style={{ width: `${Math.max(0, clock.part) * 100}%` }} /></span>
              </>
            ) : null}
            {said ? <p key={said.id} class="say" role="status"><span>{lineText(said)}</span></p> : null}
            {you && arranged !== 'phone' ? <Waits s={s} view={view} /> : null}
          </div>
        );
      })}
    </>
  );
}

/** What your hand waits on, unless a lesson asks you to find out. */
export function Waits({ s, view }: { s: GameSession; view: PlayerView }) {
  return view.seat !== null && settings.value.hints && !s.tutorial?.guide.value.quiet ? <HandStatus view={view} /> : null;
}
