/** Choose the game: the ruleset, its table rules, how long and for how much, and every option behind them. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { defaultsOf, getVariant, VARIANT_LIST, type OptionDef, type OptionValue, type Preset, type RulesetConfig, type VariantId } from '@mahjong/engine';
import { DEFAULT_TIMING, UNTIMED, type TimingConfig } from '@mahjong/protocol';
import { nativeName, t, tr } from '../../i18n/index.ts';
import { formatOf, lengthNote, presetOf, withFormat, withPreset, type Opts } from '../../state/match.ts';
import { Icon } from '../icons.tsx';
import { useEscape } from '../media.ts';
import { readRules, RuleMark } from './Facts.tsx';

interface Props {
  config: RulesetConfig;
  onConfig: (variant: VariantId, opts?: Opts) => void;
  /** Where a clock can run. */
  timing?: TimingConfig;
  onTiming?: (x: TimingConfig) => void;
  onDone: () => void;
  /** Who will be told, below the title. */
  note?: string;
}

/** A ready-made choice, as a card. */
function Cards({ label, list, current, onPick, brief }: { label: string; list: Preset[]; current: Preset | null; onPick: (p: Preset) => void; brief?: boolean }) {
  return (
    <div class={`cards${brief ? ' many' : ' three'}`} role="group" aria-label={label}>
      {list.map((p) => (
        <button key={p.id} class={`card${brief ? ' brief' : ''}`} aria-pressed={current?.id === p.id} title={brief ? tr(p.description) : undefined} onClick={() => onPick(p)}>
          <b>{tr(p.name)}{current?.id === p.id ? <Icon name="check" size={18} /> : null}</b>
          {brief ? null : <span>{tr(p.description)}</span>}
        </button>
      ))}
    </div>
  );
}

/** A line with a choice at the end of it. */
function OptionRow({ def, value, onChange }: { def: OptionDef; value: OptionValue; onChange: (v: OptionValue) => void }) {
  const words = <span>{tr(def.label)}{def.description ? <small>{tr(def.description)}</small> : null}</span>;
  if (def.type === 'bool') {
    return <label class="row">{words}<input type="checkbox" role="switch" checked={!!value} onChange={(e) => onChange(e.currentTarget.checked)} /></label>;
  }
  const choices = def.choices ?? [];
  return (
    <label class="row">
      {words}
      <Select value={String(value)} options={choices.map((c) => [String(c.value), tr(c.label)])} onPick={(raw) => {
        const c = choices.find((x) => String(x.value) === raw);
        if (c) onChange(c.value);
      }} />
    </label>
  );
}

function Select({ value, options, onPick }: { value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return (
    <span class="pick">
      <select value={value} onChange={(e) => onPick(e.currentTarget.value)}>
        {options.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
      </select>
      <Icon name="down" size={18} />
    </span>
  );
}

/** Seconds for a turn, of the clocks on offer. */
const CLOCKS = [8, 15, 30];
const clock = (turn: number): TimingConfig => (turn === DEFAULT_TIMING.turn ? DEFAULT_TIMING : { enabled: true, turn, claim: Math.round(turn * 0.6), bank: turn * 2 });

export function ChooseGame({ config, onConfig, timing, onTiming, onDone, note }: Props) {
  const { variant, opts } = config;
  const v = getVariant(variant);
  const full = { ...defaultsOf(v), ...opts };
  const preset = presetOf(variant, opts), format = formatOf(variant, opts);
  const rest = v.optionDefs.filter((d) => d.group !== 'match');
  /** On a phone the list of games takes the place of the one chosen. */
  const [listing, setListing] = useState(false);
  const [all, setAll] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    // in, and back to where you came from once the screen behind this can be used again
    const from = document.activeElement;
    heading.current?.focus({ preventScroll: true });
    return () => queueMicrotask(() => from instanceof HTMLElement && from.focus({ preventScroll: true }));
  }, []);
  const list = useRef<HTMLDivElement>(null), detail = useRef<HTMLDivElement>(null);
  useEscape(true, onDone);
  useLayoutEffect(() => {
    detail.current?.scrollTo(0, 0);
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [variant, listing]);
  const row = (d: OptionDef) => <OptionRow key={d.key} def={d} value={full[d.key]!} onChange={(x) => onConfig(variant, { ...opts, [d.key]: x })} />;
  // the first few are the lengths most tables play; the rest need more than a word to say what they are
  const [usual, special] = [v.formats.slice(0, 3), v.formats.slice(3)];
  return (
    <section class={`choose-game${listing ? ' listing' : ''}`} aria-labelledby="choose-title">
      <header>
        <h2 id="choose-title" ref={heading} tabIndex={-1}>{t('Choose the game')}</h2>
        {note ? <p class="soft">{note}</p> : null}
        <button class="btn primary" onClick={onDone}>{t('Done')}</button>
      </header>
      <button class="game-now" aria-expanded={listing} onClick={() => setListing(!listing)}>
        <RuleMark id={variant} size={25} />
        <span><b>{tr(v.name)}</b><small>{t('Choose from {n} rulesets', { n: VARIANT_LIST.length })}</small></span>
        <Icon name="down" />
      </button>
      <div class="games" ref={list} role="group" aria-label={t('Rulesets')}>
        {VARIANT_LIST.map((x) => (
          <button key={x.id} aria-pressed={variant === x.id} onClick={() => {
            if (x.id !== variant) onConfig(x.id);
            setListing(false);
          }}>
            <RuleMark id={x.id} size={25} />
            <span><b>{tr(x.name)}</b><small>{tr(x.tagline)}</small></span>
          </button>
        ))}
      </div>
      <div class="game-detail" ref={detail}>
        <div class="game-intro">
          <div>
            <h3>{tr(v.name)} {nativeName(v) ? <small lang="zh-Hant">{nativeName(v)}</small> : null}</h3>
            <p class="soft">{tr(v.description)}</p>
          </div>
          <button class="btn small" onClick={() => readRules(variant)}><Icon name="book" size={18} />{t('Read the rules')}</button>
        </div>
        {/* a ruleset with a single set of rules (Competition Rules) has nothing to choose here */}
        {rest.length ? (
          <div class="choice">
            <h4>{t('Table rules')}{preset ? null : <small>{t('Your own combination of rules.')}</small>}</h4>
            <Cards label={t('Table rules')} list={v.presets} current={preset} onPick={(p) => onConfig(variant, withPreset(variant, opts, p))} />
          </div>
        ) : null}
        <div class="choice">
          <h4>{t('Length')}{format ? null : <small>{t('Your own length and stakes.')}</small>}</h4>
          <Cards label={t('Match format')} list={usual} current={format} onPick={(f) => onConfig(variant, withFormat(variant, opts, f))} />
          {special.length ? <Cards label={t('More match formats')} list={special} current={format} brief onPick={(f) => onConfig(variant, withFormat(variant, opts, f))} /> : null}
          {format && special.includes(format) ? <p class="soft" aria-live="polite">{tr(format.description)}</p> : null}
        </div>
        <div class="rows">
          {v.optionDefs.filter((d) => d.group === 'match').map(row)}
          {timing && onTiming ? (
            <label class="row">
              <span>{t('Turn timer')}<small>{t('When time runs out, the house plays a safe move for you.')}</small></span>
              <Select value={timing.enabled ? String(timing.turn) : ''} options={[['', t('Off')], ...[...new Set([...CLOCKS, ...(timing.enabled ? [timing.turn] : [])])].sort((a, b) => a - b).map((n): [string, string] => [String(n), t('{n} second|{n} seconds', { n })])]} onPick={(x) => onTiming(x ? clock(Number(x)) : UNTIMED)} />
            </label>
          ) : null}
          {rest.length ? (
            <button class="row" aria-expanded={all} onClick={() => setAll(!all)}>
              <span>{t('Every other rule')}</span>
              <span class="pick">{t('{n} option|{n} options', { n: rest.length })}<Icon name="down" size={18} /></span>
            </button>
          ) : null}
          {all ? rest.map(row) : null}
        </div>
        {lengthNote(variant, opts) ? <p class="soft">{lengthNote(variant, opts)}</p> : null}
      </div>
    </section>
  );
}
