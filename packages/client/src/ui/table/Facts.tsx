/** What is being played, in labelled lines, with one button to change it or to read up on it. */
import type { ComponentChildren } from 'preact';
import { getVariant, type VariantId } from '@mahjong/engine';
import { t, tr } from '../../i18n/index.ts';
import { go, returnTo, rulesPage, screen } from '../../state/app.ts';
import type { Changed, Fact } from '../../state/match.ts';
import { Icon } from '../icons.tsx';
import { RULE_ART } from '../ruleArt.ts';
import { TileString } from '../Tile.tsx';
import { Section } from './TableScreen.tsx';

/** One tile to know a ruleset by. */
export function RuleMark({ id, size = 27 }: { id: VariantId; size?: number }) {
  return <span class="rule-mark" aria-hidden="true"><TileString notation={RULE_ART[id].slice(-2)} size={size} /></span>;
}

export function readRules(id: VariantId): void {
  rulesPage.value = id;
  returnTo.value = screen.value;
  go('rules');
}

export function Facts({ id, facts, changed = [], change, children }: { id: VariantId; facts: Fact[]; /** Lines that are different from what you agreed to. */ changed?: Changed[]; change?: () => void; children?: ComponentChildren }) {
  const other = changed.find((c) => c.id === 'game');
  // a change that none of the usual lines shows
  const more = changed.filter((c) => c.id !== 'game' && !facts.some((f) => f.id === c.id));
  return (
    <Section kind="facts">
      <div class="part-head">
        <RuleMark id={id} />
        <h2 class={other ? 'changed' : undefined}>{tr(getVariant(id).name)}{other ? <small>{t('was {before}', { before: other.was })}</small> : null}</h2>
        {change ? <button class="btn small" onClick={change}>{t('Change')}</button> : <button class="btn small bare" onClick={() => readRules(id)}><Icon name="book" size={18} />{t('Rules')}</button>}
      </div>
      <dl>
        {[...facts, ...more].map((f) => {
          const was = changed.find((c) => c.id === f.id)?.was;
          return (
            <div key={f.id} class={was === undefined ? undefined : 'changed'}>
              <dt>{f.label}</dt>
              <dd>{f.value}{was ? <small>{t('was {before}', { before: was })}</small> : null}</dd>
            </div>
          );
        })}
        {children}
      </dl>
    </Section>
  );
}
