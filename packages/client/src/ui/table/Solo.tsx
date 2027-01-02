/** The table before a game against the house, and after one. Everything chosen here is kept (state/solo.ts). */
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { LEVELS } from '@mahjong/ai';
import { getVariant, type Seat } from '@mahjong/engine';
import { t, tr } from '../../i18n/index.ts';
import { bareTable } from '../../scene/bare.ts';
import { go, screen, session, settingsOpen } from '../../state/app.ts';
import { sameGame, tableFacts } from '../../state/match.ts';
import { pointValueOf } from '../../state/money.ts';
import { personaKind, personaName } from '../../state/people.ts';
import { loadSave } from '../../net/local.ts';
import { settings, updateSettings } from '../../state/settings.ts';
import { guestCount, guests, leaveSolo, levels, seatGuest, setGame, setGuestLevel, soloConfig, startSolo } from '../../state/solo.ts';
import { standing, winnings } from '../../state/winnings.ts';
import { ChooseGame } from './ChooseGame.tsx';
import { Facts } from './Facts.tsx';
import { HouseSheet, LevelPicker, YourSheet } from './SeatSheet.tsx';
import { finished, Standings } from './Standings.tsx';
import { seatTitle, Section, TableScreen, type Place } from './TableScreen.tsx';

export function Solo({ open }: { /** Open this table to friends. */ open: () => void }) {
  const config = soloConfig.value;
  const last = finished(session.value, 'local');
  const same = !!last && sameGame(last.view.config, config);
  const key = JSON.stringify(config);
  const bare = useMemo(() => bareTable(config), [key]);
  const view = same ? last.view : bare;
  const [choosing, setChoosing] = useState(false);
  const [seat, setSeat] = useState<number | null>(null);
  const table = { variant: config.variant, config: view.config };
  const cast = guests.value.slice(0, guestCount.value), level = levels.value;
  const common = cast.every((_, i) => level[i] === level[0]) ? level[0]! : null;
  // what is saved goes once another game starts
  const saved = useMemo(() => (last ? null : loadSave()), [!!last]);
  const back = () => {
    leaveSolo();
    go('title');
  };
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || settingsOpen.value || screen.value !== 'setup') return;
      e.preventDefault();
      back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const at = (i: number) => ({ seat: i as Seat, wind: view.players[i]?.wind ?? i, dealer: view.dealer === i });
  const places: Place[] = [
    { ...at(0), kind: 'you', who: settings.value.avatar, name: t('You'), note: seatTitle(at(0).wind), briefNote: seatTitle(at(0).wind), pick: { label: t('Your character'), go: () => setSeat(0) } },
    ...cast.map((id, i): Place => {
      const name = tr(LEVELS.find((l) => l.id === level[i])?.name ?? '');
      return { ...at(i + 1), kind: 'house', who: id, name: personaName(id), brief: personaKind(id), note: t('House player · {level}', { level: name }), briefNote: name, pick: { label: t('Change this player'), go: () => setSeat(i + 1) } };
    }),
  ];
  const sitting = seat !== null && seat > 0 ? cast[seat - 1] : undefined;
  return (
    <TableScreen
      title={last ? t('Game over') : t('New game')}
      onBack={back}
      places={places}
      view={view}
      over={choosing ? <ChooseGame config={config} onConfig={setGame} onDone={() => setChoosing(false)} /> : null}
      foot={<>
        <button class="btn primary big" onClick={startSolo}>{last ? t('Play again') : t('Start the game')}</button>
        {last ? null : <p>{saved ? t('This replaces the {ruleset} game you saved.', { ruleset: tr(getVariant(saved.config.variant).name) })
          : winnings.value && pointValueOf(table) ? t('{standing} against the house so far.', { standing: standing(winnings.value) })
          : t('Your game saves as you play.')}</p>}
      </>}
    >
      {last ? <Standings s={last.s} view={last.view} /> : (
        <Section kind="invite" title={t('Play with friends')} tool={<button class="btn small" onClick={open}>{t('Open the table')}</button>}>
          <p class="soft">{t('You get a code and a link to share. Friends take the other seats.')}</p>
        </Section>
      )}
      <Facts id={config.variant} facts={tableFacts(config.variant, config.opts)} change={() => setChoosing(true)} />
      <Section kind="house" title={t('House players')}>
        <LevelPicker level={common} onLevel={(l) => setGuestLevel(l)} />
        <label class="toggle">
          <span>{t('Play with a coach')}<small>{t('Get a suggested move and a reason at every decision.')}</small></span>
          <input type="checkbox" role="switch" checked={settings.value.coach} onChange={(e) => updateSettings({ coach: e.currentTarget.checked })} />
        </label>
      </Section>
      {seat === 0 ? (
        <YourSheet wind={at(0).wind} avatar={settings.value.avatar} taken={[]} onAvatar={(avatar) => updateSettings({ avatar })} onClose={() => setSeat(null)} />
      ) : null}
      {seat !== null && sitting ? (
        <HouseSheet
          wind={at(seat).wind}
          who={sitting}
          level={level[seat - 1] ?? 'normal'}
          taken={[settings.value.avatar]}
          opens={false}
          alike={common !== null}
          onWho={(id) => id && seatGuest(seat - 1, id)}
          onLevel={(l, everyone) => setGuestLevel(l, everyone ? undefined : seat - 1)}
          onClose={() => setSeat(null)}
        />
      ) : null}
    </TableScreen>
  );
}
