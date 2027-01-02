# Languages

The game is in English and Simplified Chinese. `settings.lang` holds the choice. A new player gets the first language their browser lists that the game speaks, and can switch on the title screen, on the name screen of an invite, or in Settings. A switch takes effect at once, in the middle of a hand if need be.

## Where the words live

Everything is in `packages/client/src/i18n/`. The engine, the bots, saves and the network stay in English and know nothing about languages.

| Text | In the code | Translation |
| --- | --- | --- |
| Sentences the client writes | `t('Discard {tile}', { tile })` | `zh/messages.ts`, by the English sentence |
| Names and labels that arrive as data: rulesets, options, results, house players, rooms | `tr(variant.name)` | `zh/data.ts`, by the English text. `#` stands for a number: `'# Faan'` |
| Scoring patterns | `patternName(item)` | `zh/patterns.ts`, from the pattern's own name (`native`) in simplified characters |
| The rule book | `guide(id)`, `basics()`, `controls()` in `rules/local.ts` | `zh/rules/`, by section id and pattern name |
| Lessons | `localLesson(lesson)` in `tutorial/local.ts` | `zh/lessons.ts`, by lesson id, one entry per beat |

Rules to keep:

- **Write whole sentences.** Never build one from pieces, and never join an English fragment to a translated one. Two cases that read differently are two messages.
- **Use `|` for singular and plural**, chosen by the parameter `n`: `t('{n} tile|{n} tiles', { n })`. Chinese needs one form.
- **Join lists with `listed`, `both` and `clauses`**, which use each language's own marks.
- **The same English can need two translations.** Give one a hidden suffix: `t('Next hand##drill')` shows "Next hand" and translates to 下一题, the plain one to 下一局.
- **Compare ids, never words.** Code that tests `name === 'You'` or an engine reason must test it before it is translated.
- **A new English string needs its Chinese in the same change.** A missing message does not compile. `bun test packages/client/test/localization.test.ts` finds missing data strings, rule book and lesson parts that do not match the English, lost tiles or numbers, traditional characters, and English left in Chinese sentences. `rulebook-zh.test.ts` does the same for the rule book line by line. Read the coach in bulk with `bun packages/client/test/advice-sample.ts 3 --zh`.
- **New characters in headings or buttons** may be missing from the font. The test names them; `bun scripts/assets/fetch-fonts.ts zh` adds them.
- Amounts go through `state/money.ts`, tiles through `tiles/names.ts`, calls through `state/words.ts`. All three follow the language.
- The characters on tiles, seals and wind markers are part of the set and stay as they are in both languages.

## Adding a language

1. Add it to `LANGUAGES` in `i18n/detect.ts` and give it a folder like `i18n/zh/`. `index.ts` exports a `Pack`, and the compiler lists what is missing. `PACKS` in `i18n/index.ts` takes it in.
2. If its script needs a font for headings, add one in `scripts/assets/fetch-fonts.ts` and point `--display` at it under `html[lang=…]` in `styles.css`.
3. Look at every screen at the three sizes. Buttons, the players' cards, the table's facts and the result sheet are the tight places.

## Style of the Chinese

Say what the English means, the way a Chinese player would say it. Do not follow English word order. Short, plain sentences. No slang, no formality: address the player as 你, never 您.

- Full-width punctuation （，。：；？！、“”（））. Chinese and digits or Latin letters have a space between them: `3 番`, `牌墙余 12 张`. No space beside full-width punctuation or beside a `[5p]` tile. `t` tidies the spaces around parameters (`tidy` in `zh/index.ts`).
- Digits stay digits and words stay words: "at least 8 fan" → 至少 8 番, "four sets and a pair" → 四组牌加一对将. The test compares the digits.
- Say 未见 for copies a player has not seen. Never 剩 or 还有: some may be in other hands.
- Quotation marks are “ ”.
- Terms with a fixed Japanese or regional form use the one Chinese players of that game use: 立直, 振听, 宝牌.

### Glossary

| English | Chinese |
| --- | --- |
| Characters / Dots / Bamboo | 万子 / 筒子 / 条子 (五万, 五筒, 五条; red five 赤五) |
| winds, dragons, honors | 风牌 (东风 南风 西风 北风), 箭牌 (红中 发财 白板), 字牌 |
| suited tile, terminal, simple | 数牌, 幺九牌 (1 and 9) , 中张 (2–8) |
| flowers, seasons, bonus tiles | 花牌 (梅兰菊竹), 季牌 (春夏秋冬), 花牌 for both together |
| set | 一组牌 (四组牌加一对将) |
| chow, run, sequence / pung, triplet / kong | 顺子 / 刻子 / 杠 |
| pair (finishing pair) / pair | 将 / 对子 |
| to chow, pung, kong, win, pass | 吃, 碰, 杠, 胡, 过 |
| exposed kong, concealed kong, added kong | 明杠, 暗杠, 加杠 |
| win on a discard / self-draw | 点炮胡 as a category (riichi: 荣和) / 自摸. With 你 as the subject say 胡别人打出的牌: 点炮 is what the discarder does |
| call (a discard) | 吃碰杠 or 鸣牌 (riichi) |
| concealed / exposed (open) | 门清 (hand), 暗 (set) / 明 (set), 副露 (riichi) |
| ready / one tile from ready | 听牌 / 一向听 |
| wait (the tiles) | 听的牌, 听 [2p] 和 [5p] |
| two-sided, closed, edge, single, two-pair wait | 两面听, 嵌张, 边张, 单钓, 对倒 |
| discard (verb, noun) / draw / replacement draw | 打出, 弃牌 / 摸牌 / 补牌 |
| wall, dead wall | 牌墙, 王牌 (riichi), 尾牌 |
| dealer, non-dealer, to keep the deal | 庄家, 闲家, 连庄 |
| discarder (who pays) | 点炮的人 |
| a hand / match / wind round | 一局 / 一场 / 一圈 |
| drawn hand | 流局 |
| seat wind, round wind | 门风 (riichi: 自风), 圈风 (riichi: 场风) |
| points | 分 (fu: 符, base points: 基本点) |
| fan, faan, han / tai / doubles | 番 / 台 / 番 (Classical, Hangzhou, Wuhan "double": 番) |
| limit, cap, fence | 封顶 (满贯 in riichi), 封顶, 勒子 |
| stakes | 倍数 |
| to rob a kong | 抢杠 |
| to lay a tile down as a kong (Wuhan) | 杠出去 |
| any-tile wait, throwing a wild tile on it (Hangzhou) | 爆头, 财飘 |
| last tile | 最后一张 / 海底 |
| minimum | 起胡 (e.g. 3 番起胡); Competition Rules: 起和 |
| limit hand | 封顶牌型 (never 满贯 outside Riichi) |
| table points (Competition Rules) | 标准分 |
| payout table (Hong Kong) | 计分表 |
| unseen / in view | 未见 / 看得到 (not 见光) |
| wild tile | 财神 in Hangzhou, 赖子 in Wuhan, 百搭 for the American joker |
| to reveal a hand (Kawuxing) | 亮倒 |
| dora, indicator, ura dora, red five | 宝牌, 宝牌指示牌, 里宝牌, 赤宝牌 |
| furiten, yaku, honba, uma, ippatsu, kita | 振听, 役, 本场, 顺位马, 一发, 拔北 |
| mangan, haneman, baiman, sanbaiman, yakuman | 满贯, 跳满, 倍满, 三倍满, 役满 |
| nagashi mangan, head bump, double ron | 流局满贯, 头跳, 一炮双响 |
| liability (pao) | 包牌 |
| table (with friends) / table code / invite link | 牌桌 / 桌号 / 邀请链接 |
| host / player / to watch | 房主 / 玩家 / 旁观 |
| house player / to take over a seat | 电脑 (电脑玩家) / 接替 |
| relay / connection | 中转 / 连接 |
| Charleston, Garden card, quint, sextet | 查尔斯顿换牌, 花园牌谱, 五张组, 六张组 |
| missing suit, exchange three, flower pig | 缺门 (定缺), 换三张 (换, not 传, which is for the Charleston), 花猪 |
| play money, going broke | 虚拟货币, 输光 |
| lesson, drill, coach, hints, rule book | 课, 练习, 教练, 提示, 规则手册 |
| house players, the house | 电脑玩家, 电脑 |
| preset, format, house rules | 预设, 赛制, 本桌规则 |

Rulesets: 立直麻将, 三人立直麻将, 香港麻将（旧章）, 四川血战到底, 上海麻将, 台湾十六张, 广东推倒胡, 中庸麻将, 中国古典麻将, 襄阳卡五星, 杭州麻将, 武汉麻将, 国标麻将, 美式麻将.
