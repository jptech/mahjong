/**
 * Practice drills: one short question at a time, answered with tiles, with the reason straight
 * after. The exercises and their answers come from tutorial/drills.ts.
 */
import { label, t } from '../i18n/index.ts';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { randomSeed, type Kind } from '@mahjong/engine';
import { go, settingsOpen } from '../state/app.ts';
import { drills, recordStreak, setStep } from '../state/drills.ts';
import { sound } from '../audio/sfx.ts';
import { kindName } from '../tiles/names.ts';
import { dealPuzzle, DRILLS, finished, gradeDiscard, gradeWaits, type DiscardPuzzle, type DrillId, type Puzzle, type WaitPuzzle } from '../tutorial/drills.ts';
import type { DiscardRank } from '../tutorial/judge.ts';
import { KEYART } from './art.ts';
import { RichText, Tile } from './Tile.tsx';

const lastDrill: { id: DrillId } = { id: 'waits' };

/** Open a drill from the lesson list. */
export function openDrill(id: DrillId): void {
  sound.unlock();
  lastDrill.id = id;
  go('drills');
}

/** Every waiting tile with the finished hand it makes. */
function WaitReasons({ p }: { p: WaitPuzzle }) {
  return (
    <ul class="drill-reasons">
      {p.waits.map((k) => {
        let marked = false;
        return (
          <li key={k}>
            <Tile kind={k} size={28} />
            <span class="drill-groups">
              {finished(p, k).map((g, i) => (
                <span key={i} class="tiles">
                  {g.map((x, j) => {
                    const hl = !marked && x === k;
                    if (hl) marked = true;
                    return <Tile key={j} kind={x} size={22} hl={hl} />;
                  })}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** What your discard and the best one each leave, side by side. */
function DiscardReasons({ p, picked }: { p: DiscardPuzzle; picked: Kind }) {
  const rank = (k: Kind) => p.ranks.find((r) => r.kind === k)!;
  const ok = p.best.includes(picked);
  const top = rank(p.best[0]!);
  const mine = rank(picked);
  // the sentence above has said it all already
  if (ok && p.best.length === 1 && !top.shanten) return null;
  const rows: { title: string; r: DiscardRank }[] = ok
    ? p.best.map((k) => ({ title: k === picked ? t('Your discard') : t('Just as good'), r: rank(k) })).sort((a, b) => Number(b.r === mine) - Number(a.r === mine))
    : [...p.best.map((k) => ({ title: t('Best'), r: rank(k) })), { title: t('Yours'), r: mine }];
  return (
    <ul class="drill-reasons">
      {rows.map(({ title, r }) => (
        <li key={r.kind} class="compare">
          <span class="drill-thrown">
            <small>{title}</small>
            <Tile kind={r.kind} size={28} />
          </span>
          {r.shanten > top.shanten ? (
            <span class="muted">{t('Breaks up part of the hand')}</span>
          ) : (
            <span class="drill-helps">
              <small class="num">
                {r.shanten ? t('Helped by {n} unseen tile|Helped by {n} unseen tiles', { n: r.live }) : t('Ready on {n} unseen tile|Ready on {n} unseen tiles', { n: r.live })}
              </small>
              <span class="tiles">
                {r.helps.map((k) => (
                  <Tile key={k} kind={k} size={20} />
                ))}
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Drills() {
  const [id, setId] = useState<DrillId>(lastDrill.id);
  const step = drills.value[id].step;
  const def = DRILLS.find((d) => d.id === id)!;
  const [puzzle, setPuzzle] = useState<Puzzle>(() => dealPuzzle(id, step, randomSeed()));
  const [picked, setPicked] = useState<readonly Kind[]>([]);
  const [checked, setChecked] = useState(false);
  const [streak, setStreak] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const reply = useRef<HTMLDivElement>(null);
  const onward = useRef<HTMLButtonElement>(null);
  const best = drills.value[id].best[step] ?? 0;

  const deal = (drill: DrillId, at: number) => {
    setPuzzle(dealPuzzle(drill, at, randomSeed()));
    setPicked([]);
    setChecked(false);
  };
  const choose = (drill: DrillId, at: number) => {
    lastDrill.id = drill;
    setId(drill);
    setStep(drill, at);
    setStreak(0);
    deal(drill, at);
  };
  const verdict = !checked ? null : puzzle.drill === 'waits' ? gradeWaits(puzzle, picked) : gradeDiscard(puzzle, picked[0]!);
  const answer = (tiles: readonly Kind[]) => {
    if (checked || !tiles.length) return;
    const { ok } = puzzle.drill === 'waits' ? gradeWaits(puzzle, tiles) : gradeDiscard(puzzle, tiles[0]!);
    setPicked(tiles);
    setChecked(true);
    setStreak(ok ? streak + 1 : 0);
    if (ok) recordStreak(id, step, streak + 1);
    sound.play(ok ? 'turn' : 'deny');
  };
  const pick = (k: Kind) => {
    if (checked) return;
    if (puzzle.drill === 'discard') answer([k]);
    else {
      sound.play('select');
      setPicked(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
    }
  };
  const next = () => deal(id, step);

  useLayoutEffect(() => {
    if (checked) {
      reply.current?.scrollIntoView({ block: 'nearest' });
      // the tile that had the focus is disabled now, and would swallow the next Enter
      onward.current?.focus({ preventScroll: true });
    } else if (body.current) body.current.scrollTop = 0;
  }, [checked, puzzle]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen.value || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const on = e.target instanceof HTMLButtonElement && !e.target.disabled ? e.target : null;
      if (e.key === 'Escape') go('learn');
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // step along the row of tiles that has the focus, or into the first one
        const all = [...(body.current?.querySelectorAll<HTMLButtonElement>('button.drill-tile:not(:disabled)') ?? [])];
        if (!all.length) return;
        e.preventDefault();
        const i = on ? all.indexOf(on) : -1;
        const by = e.key === 'ArrowLeft' ? -1 : 1;
        all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length]!.focus();
      } else if (e.key === 'Enter' && !on) {
        e.preventDefault();
        if (checked) next();
        else if (puzzle.drill === 'waits') answer(picked);
      } else if (/^[1-9]$/.test(e.key) && puzzle.drill === 'waits' && puzzle.rows.length === 1 && !checked) pick(puzzle.rows[0]![Number(e.key) - 1]!);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const state = (k: Kind): string => {
    if (!checked) return picked.includes(k) ? ' picked' : '';
    const right = puzzle.drill === 'waits' ? puzzle.waits : puzzle.best;
    return right.includes(k) ? ' right' : picked.includes(k) ? ' wrong' : '';
  };
  const word = (k: Kind): string => {
    const s = state(k), tile = kindName(k);
    return s === ' right' ? t('{tile}, right answer', { tile }) : s === ' wrong' ? t('{tile}, wrong', { tile }) : tile;
  };

  return (
    <div class="sheet-screen learn-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${KEYART})` }} />
      <div class="sheet plaque learn drills" role="dialog" aria-labelledby="drills-title">
        <header class="learn-head">
          <button class="icon-btn" aria-label={t('Back')} title={t('Back to lessons')} onClick={() => go('learn')}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 4l-6 6 6 6M3 10h14" />
            </svg>
          </button>
          <h2 id="drills-title">{t('Drills')}</h2>
          <p class="drill-streak num">
            <span>{t('Streak')} <b>{streak}</b></span>
            <span>{t('Best##streak')} <b>{best}</b></span>
          </p>
        </header>
        <div class="sheet-body" ref={body}>
          <div class="drill-pickers">
            <div class="segmented" role="group" aria-label={t('Drill')}>
              {DRILLS.map((d) => (
                <button key={d.id} aria-pressed={d.id === id} onClick={() => choose(d.id, drills.value[d.id].step)}>
                  {label(d.name)}
                </button>
              ))}
            </div>
            <div class="segmented" role="group" aria-label={t('Difficulty')}>
              {def.steps.map((s, i) => (
                <button key={s.name} aria-pressed={i === step} onClick={() => choose(id, i)}>
                  {label(s.name)}
                </button>
              ))}
            </div>
            <small>{label(def.steps[step]!.blurb)}</small>
          </div>

          <section class={`drill-question ${puzzle.drill}`} aria-label={t('Question')}>
            <h3>{label(def.ask)}</h3>
            <p>
              {puzzle.drill === 'discard'
                ? step === 1
                  ? t('Get ready with the widest wait. Count four sets and a pair, and only the tiles you can see here.')
                  : t('Keep the most tiles that bring you closer. Count four sets and a pair, and only the tiles you can see here.')
                : puzzle.done === 1
                  ? t('One set is already finished, so these tiles need to make three sets and a pair.')
                  : t('Two sets are already finished, so these tiles need to make two sets and a pair.')}
            </p>
            {puzzle.drill === 'discard' ? (
              <div class="drill-hand" role="group" aria-label={t('Your hand: choose a discard')}>
                {puzzle.hand.map((k, i) => (
                  <button key={i} class={`drill-tile${state(k)}`} disabled={checked} aria-label={word(k)} onClick={() => pick(k)}>
                    <Tile kind={k} />
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div class="drill-hand" role="group" aria-label={t('The hand')}>
                  {puzzle.hand.map((k, i) => (
                    <Tile key={i} kind={k} />
                  ))}
                </div>
                <div class="drill-choices">
                  {puzzle.rows.map((row) => (
                    <div key={row[0]} role="group" aria-label={t('Tiles to choose from')}>
                      {row.map((k) => (
                        <button key={k} class={`drill-tile${state(k)}`} disabled={checked} aria-pressed={picked.includes(k)} aria-label={word(k)} onClick={() => pick(k)}>
                          <Tile kind={k} />
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <div aria-live="polite">
            {verdict ? (
              <section ref={reply} class={`drill-reply coach-verdict ${verdict.ok ? 'right' : 'wrong'}`}>
                <b>{verdict.ok ? t('Right##answer') : t('Not this time')}</b>
                <p>
                  <RichText text={verdict.say} size={22} />
                </p>
                {puzzle.drill === 'waits' ? <WaitReasons p={puzzle} /> : <DiscardReasons p={puzzle} picked={picked[0]!} />}
              </section>
            ) : null}
          </div>
        </div>
        <footer class="drill-foot">
          {checked ? (
            <button key="next" ref={onward} class="btn primary" onClick={next}>
              {t('Next hand##drill')}
            </button>
          ) : puzzle.drill === 'waits' ? (
            <button key="check" class="btn primary" disabled={!picked.length} onClick={() => answer(picked)}>
              {t('Check')}
            </button>
          ) : (
            <span>{t('Choose a tile to throw')}</span>
          )}
        </footer>
      </div>
    </div>
  );
}
