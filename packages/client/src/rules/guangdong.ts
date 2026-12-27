/** Guide to this table's suit-only Guangdong Push Down rules. */
import type { VariantGuide } from './content.ts';

export const GUANGDONG: VariantGuide = {
  id: 'guangdong', name: 'Guangdong Push Down', native: '廣東推倒胡',
  summary: 'In Push Down (Tuidaohu), you normally have to draw the winning tile yourself. Runs still count, but you must build them from your own draws. Kongs pay even if the hand ends in a draw.',
  facts: [
    '108 tiles. Three suits with no honors or flowers, and no dead wall.',
    'Four sets and a pair or Seven Pairs. No minimum score.',
    'Pungs and kongs are allowed. No chow calls or wins on ordinary discards.',
    'Start at 100 points and play eight hands by default. The winner deals next. On a draw the dealer stays.',
  ],
  sections: [
    { id: 'waits', title: 'Winning by self-draw', body: [
      'With [45s] you can finish your run by drawing [3s] or [6s]. A discard of either one passes by. Keep both ends open when possible.',
      'By default you may also rob an added kong. Suppose you need [3s] for [45s] and another player adds [3s] to an exposed pung. You can claim it to win. The player adding the tile pays all three shares. A tie goes to the first winner in turn order.',
    ] },
    { id: 'payments', title: 'Two ways to score', body: [
      'A declared kong pays immediately. If you declare [7777p] from your hand, you receive 2 from each opponent. Adding to a pung pays 1 from each. Calling a kong on a discard pays 3 from the discarder alone. A robbed kong never pays.',
      'For a win, add the units below. Each unit is worth one point from each opponent on a self-draw. For example, [222m555m333p666s88s] combines All Simples with All Pungs. Each opponent pays 3, for 9 in total.',
    ] },
  ],
  scoring: [
    { title: 'Patterns', items: [
      { name: 'Plain Hand', native: '平胡', value: '1', description: 'A complete hand with no other pattern.', example: '234m345678p456s99m' },
      { name: 'All Simples', native: '斷么九', value: '1', description: 'Only tiles from 2 through 8.' },
      { name: 'Mixed Outside', native: '混邊', value: '1', description: 'At least one set contains a 1 or 9. A pair alone does not qualify.', example: '123m345678p456s99m' },
      { name: 'All Pungs', native: '碰碰胡', value: '2', description: 'All four sets are pungs or kongs.', example: '222555m333p66688s' },
      { name: 'Seven Pairs', native: '七對', value: '3', description: 'Seven different pairs, without any calls.', example: '1133m2244p556688s' },
      { name: 'Luxury Seven Pairs', native: '豪華七對', value: '5', description: 'Seven pairs with at least one undeclared four of a kind. Replaces Seven Pairs.', example: '111144m6677p8899s' },
      { name: 'All One Suit', native: '清一色', value: '5', description: 'Only Characters, only Dots or only Bamboo.' },
    ] },
    { title: 'Hands scored on their own', intro: 'Only the highest applies. These replace all other patterns.', items: [
      { name: 'All Terminals', native: '清老頭', value: '9', description: 'Only 1s and 9s in any suits.', example: '111999m111p999s11s' },
      { name: 'Nine Gates', native: '九蓮寶燈', value: '10', description: 'A closed [1112345678999m] plus another tile of that suit, in any one suit.', example: '11123455678999m' },
      { name: 'All Green', native: '綠一色', value: '10', description: 'Only green Bamboo tiles from [23468s].', example: '22233344466688s' },
      { name: 'Heavenly Hand', native: '天胡', value: '13', description: 'The dealer wins immediately on the initial deal.' },
      { name: 'Earthly Hand', native: '地胡', value: '13', description: 'A non-dealer wins on their first draw before any call or kong.' },
    ] },
  ],
  houseRules: [
    'This is a 108-tile table without horses or wild tiles. Other Guangdong tables use different sets and bonuses.',
    'Choose 4, 8 or 16 hands. The Quick preset plays four and disables robbing a kong.',
    'Seven Pairs and its luxury form are on by default. You can turn both off together.',
  ],
};
