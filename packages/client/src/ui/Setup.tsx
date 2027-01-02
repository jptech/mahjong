/** Configure a table for the house or a room with friends. */
import { nativeName, t, tr } from '../i18n/index.ts';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { defaultsOf, getVariant, seatCount, VARIANT_LIST, type OptionDef, type Preset, type VariantId } from '@mahjong/engine';
import { atLevel, LEVELS, PERSONAS, persona, type Level } from '@mahjong/ai';
import { BACKDROP, portrait } from './art.ts';
import { go, returnTo, rulesPage, screen, session } from '../state/app.ts';
import { TileString } from './Tile.tsx';
import { RULE_ART } from './ruleArt.ts';
import { formatOf, lengthNote, matchFacts, presetOf, withFormat, withPreset, type Opts } from '../state/match.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { LocalMatch, clearSave } from '../net/local.ts';
import { pointValueOf } from '../state/money.ts';
import { personaKind, personaName } from '../state/people.ts';
import { standing, winnings } from '../state/winnings.ts';
import { GameSession } from '../state/session.ts';



export function OptionControl({ def, value, onChange, disabled }: { def: OptionDef; value: boolean | number | string; onChange: (v: boolean | number | string) => void; disabled?: boolean }) {
  if (def.type === 'bool') {
    return (
      <label class="switch">
        <input type="checkbox" checked={!!value} disabled={disabled} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
        <span class="text">
          <b>{tr(def.label)}</b>
          {def.description ? <small>{tr(def.description)}</small> : null}
        </span>
      </label>
    );
  }
  const choices = def.choices ?? [];
  return (
    <label class="option-select">
      <span>{tr(def.label)}</span>
      <select
        class="input"
        disabled={disabled}
        value={String(value)}
        onChange={(e) => {
          const raw = (e.target as HTMLSelectElement).value;
          const c = choices.find((x) => String(x.value) === raw);
          if (c) onChange(c.value);
        }}
      >
        {choices.map((c) => (
          <option key={String(c.value)} value={String(c.value)}>
            {tr(c.label)}
          </option>
        ))}
      </select>
      {def.description ? <small>{tr(def.description)}</small> : null}
    </label>
  );
}

/** One choice out of the ready-made ones, or "Custom" when the options match none of them. */
function Choices({ label, list, current, onPick, disabled }: { label: string; list: Preset[]; current: Preset | null; onPick: (p: Preset) => void; disabled?: boolean }) {
  return (
    <div class="segmented" role="group" aria-label={label}>
      {list.map((p) => (
        <button key={p.id} aria-pressed={current?.id === p.id} disabled={disabled} onClick={() => onPick(p)}>
          {tr(p.name)}
        </button>
      ))}
      {current ? null : <button aria-pressed="true">{t('Custom')}</button>}
    </div>
  );
}

export function RulesetEditor({
  variant,
  opts,
  onOpts,
  disabled,
}: {
  variant: VariantId;
  opts: Opts;
  onOpts: (o: Opts) => void;
  disabled?: boolean;
}) {
  const v = VARIANT_LIST.find((x) => x.id === variant)!;
  const defaults = defaultsOf(v);
  const full = { ...defaults, ...opts };
  const preset = presetOf(variant, opts);
  const format = formatOf(variant, opts);
  const match = v.optionDefs.filter((d) => d.group === 'match');
  const rest = v.optionDefs.filter((d) => d.group !== 'match');
  const control = (d: OptionDef) => (
    <OptionControl key={d.key} def={d} value={full[d.key]!} disabled={disabled} onChange={(x) => onOpts({ ...opts, [d.key]: x })} />
  );
  return (
    <>
      <section class="table-intro">
        <div class="table-name">
          <h3>{tr(v.name)} {nativeName(v) ? <small lang="zh-Hant">{nativeName(v)}</small> : null}</h3>
          <span aria-hidden="true"><TileString notation={RULE_ART[variant]} size={27} /></span>
        </div>
        <p class="lede">{tr(v.description)}</p>
        <p class="preset-note">
          <button
            class="link"
            onClick={() => {
              rulesPage.value = variant;
              returnTo.value = screen.value;
              go('rules');
            }}
          >
            {t('Read the {ruleset} rules', { ruleset: tr(v.name) })}
          </button>
        </p>
      </section>
      {/* a ruleset with a single set of rules (Competition Rules) has nothing to choose here */}
      {rest.length ? (
        <section>
          <h3>{t('Table rules')}</h3>
          <Choices label={t('Table rules')} list={v.presets} current={preset} disabled={disabled} onPick={(p) => onOpts(withPreset(variant, opts, p))} />
          <p class="preset-note" aria-live="polite">{preset ? tr(preset.description) : t('Your own combination of rules.')}</p>
          <details class="more">
            <summary>{t('One more rule option|{n} more rule options', { n: rest.length })}</summary>
            <div class="options-grid">{rest.map(control)}</div>
          </details>
        </section>
      ) : null}
      <section class="match-setup">
        <h3>{t('Match')}</h3>
        <Choices label={t('Match format')} list={v.formats} current={format} disabled={disabled} onPick={(f) => onOpts(withFormat(variant, opts, f))} />
        <p class="preset-note" aria-live="polite">{format ? tr(format.description) : t('Your own length and stakes.')}</p>
        <div class="match-facts" aria-live="polite">
          <p>{matchFacts(variant, opts).join(' · ')}</p>
          {lengthNote(variant, opts) ? <small>{lengthNote(variant, opts)}</small> : null}
        </div>
        <div class="options-grid">{match.map(control)}</div>
      </section>
    </>
  );
}

export function VariantList({ variant, onPick, disabled }: { variant: VariantId; onPick: (v: VariantId) => void; disabled?: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const selected = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (selected && el.clientHeight) {
      const delta = selected.getBoundingClientRect().top - el.getBoundingClientRect().top;
      el.scrollTop += Math.min(0, delta) + Math.max(0, delta + selected.offsetHeight - el.clientHeight);
    }
    if (el.nextElementSibling) el.nextElementSibling.scrollTop = 0;
  }, [variant]);
  return (
    <>
    <label class="ruleset-select">{t('Ruleset')}
      <select class="input" value={variant} disabled={disabled} onChange={e => onPick(VARIANT_LIST[e.currentTarget.selectedIndex]!.id)}>
        {VARIANT_LIST.map(v => <option key={v.id} value={v.id}>{tr(v.name)}</option>)}
      </select>
    </label>
    <div class="ruleset-list" ref={list} role="group" aria-label={t('Rulesets')}>
      {VARIANT_LIST.map((v) => (
        <button key={v.id} aria-pressed={variant === v.id} disabled={disabled} onClick={() => onPick(v.id)}>
          <span class="glyph" aria-hidden="true"><TileString notation={RULE_ART[v.id].slice(-2)} size={27} /></span>
          <b>{tr(v.name)}</b>
          <small>{tr(v.tagline)}</small>
        </button>
      ))}
    </div>
    </>
  );
}

/** One level for every house player. `null` when they have levels of their own, which a choice here evens out. */
export function LevelPicker({ level, onLevel }: { level: Level | null; onLevel: (l: Level) => void }) {
  return (
    <div class="level-picker">
      <div class="segmented" role="group" aria-label={t('Difficulty')}>
        {LEVELS.map((l) => (
          <button key={l.id} aria-pressed={level === l.id} onClick={() => onLevel(l.id)}>
            {tr(l.name)}
          </button>
        ))}
      </div>
      <p class="preset-note" aria-live="polite">{level ? tr(LEVELS.find((l) => l.id === level)?.blurb ?? '') : t('Each house player has a level of their own.')}</p>
    </div>
  );
}

function Skill({ value }: { value: number }) {
  const n = Math.max(1, Math.round(value * 5));
  return (
    <span class="skill-dots" aria-label={t('Skill {level} of 5', { level: n })}>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} class={i < n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function Setup() {
  const s = settings.value;
  const [variant, setVariant] = useState<VariantId>(VARIANT_LIST.find(v => v.id === s.lastVariant)?.id ?? 'riichi');
  const [coach, setCoach] = useState(s.coach);
  const [allOpts, setAllOpts] = useState<Record<string, Opts>>(s.lastOpts ?? {});
  const [opponents, setOpponents] = useState<string[]>(s.lastOpponents?.length === 3 ? s.lastOpponents : ['fox', 'tiger', 'crane']);
  const [level, setLevel] = useState<Level>(s.level);
  const [editing, setEditing] = useState<number | null>(null);
  const opts = allOpts[variant] ?? {};
  const guests = opponents.slice(0, seatCount({ variant, opts }) - 1);
  const places = guests.length === 2 ? [t('Right##seat'), t('Left##seat')] : [t('Right##seat'), t('Across##seat'), t('Left##seat')];

  const start = () => {
    updateSettings({ lastVariant: variant, lastOpts: allOpts, lastOpponents: opponents, level, coach });
    clearSave();
    const m = LocalMatch.start({
      config: { variant, opts },
      me: { name: s.name || 'You', avatar: s.avatar },
      opponents: guests,
      level,
      speed: s.speed,
    });
    session.value = new GameSession(m, [
      { name: 'You', avatar: s.avatar, kind: 'human', connected: true, you: true },
      ...guests.map((p) => ({ name: persona(p).name, avatar: p, kind: 'bot' as const, persona: p, connected: true })),
    ]);
    go('game');
  };

  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque setup" role="dialog" aria-labelledby="setup-title">
        <div class="sheet-head">
          <h2 id="setup-title">{t('New game')}</h2>
          <span class="spacer" />
          <button class="btn quiet small" onClick={() => go('title')}>
            {t('Back')}
          </button>
        </div>
        <div class="sheet-body">
          <div class="setup-grid">
            <VariantList variant={variant} onPick={id => { setEditing(null); setVariant(id); }} />
            <div class="setup-detail">
              <RulesetEditor key={variant} variant={variant} opts={opts} onOpts={(o) => setAllOpts({ ...allOpts, [variant]: o })} />
              <label class="switch setup-coach">
                <input type="checkbox" checked={coach} onChange={e => setCoach(e.currentTarget.checked)} />
                <span class="text"><b>{t('Play with a coach')}</b><small>{t('Get a suggested move and a reason at every decision.')}</small></span>
              </label>
              <section>
                <h3>{t('Opponents')}</h3>
                <LevelPicker level={level} onLevel={setLevel} />
                <div class="opponents">
                  {guests.map((p, i) => {
                    const per = persona(p);
                    return (
                      <button key={i} class="opponent" aria-expanded={editing === i} onClick={() => setEditing(editing === i ? null : i)}>
                        <img src={portrait(p)} alt="" />
                        <span class="seat-label">{places[i]}</span>
                        <b>{personaName(p)}</b>
                        <small>
                          {tr(per.title)} <Skill value={atLevel(per, level).skill} />
                        </small>
                      </button>
                    );
                  })}
                </div>
                {editing !== null ? (
                  <div class="persona-strip" role="group" aria-label={t('Choose the opponent: {place}', { place: places[editing]! })}>
                    {PERSONAS.map((p) => (
                      <button
                        key={p.id}
                        class="persona-chip"
                        aria-pressed={opponents[editing] === p.id}
                        disabled={guests.includes(p.id) && opponents[editing] !== p.id}
                        title={tr(p.blurb)}
                        onClick={() => {
                          const next = opponents.slice();
                          if (guests.length === 2 && next[2] === p.id) next[2] = next[editing]!;
                          next[editing] = p.id;
                          setOpponents(next);
                          setEditing(null);
                        }}
                      >
                        <img src={portrait(p.id)} alt="" />
                        {personaKind(p.id)}
                      </button>
                    ))}
                  </div>
                ) : null}
                {editing !== null ? <p class="preset-note">{tr(persona(opponents[editing]!).blurb)}</p> : null}
              </section>
            </div>
          </div>
        </div>
        <div class="sheet-foot">
          <span class="note">
            {winnings.value && pointValueOf({ variant, config: { opts: { ...defaultsOf(getVariant(variant)), ...opts } } })
              ? t('{standing} against the house so far.', { standing: standing(winnings.value) })
              : t('Your game saves as you play. You can leave and continue later.')}
          </span>
          <button class="btn primary" onClick={start}>
            {t('Start game')}
          </button>
        </div>
      </div>
    </div>
  );
}
