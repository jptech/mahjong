/** The zungjung chapter of the rule book in Chinese. The English is in `rules/`. */
import type { GuideText } from '../../types.ts';

export const zungjung: GuideText = {
  summary: 'Alan Kwan 设计的中庸麻将，鼓励在一手牌里组合多个番种。最先打出那张胡牌的人可能要负责付分，哪怕后来点炮的是别人。',
  facts: [
    '136 张牌，没有花牌。末尾留 14 张不摸。',
    '四组牌加一对将、七对子或十三幺九都可以胡。',
    '只能吃上家的牌。碰、杠、胡不限哪一家。多家同时要胡，按轮次由最先轮到的一家胡。',
    '起始 2,000 分，默认打 16 局。每局都换庄。',
  ],
  sections: {
    adding: {
      title: '只取一种拆法',
      body: [
        '取得分最高的拆法。符合的番种全部相加，每种只计一次。番牌例外，有几副就计几次。同一系列的番种，例如二杠和三杠，只计最高的一个。',
        '总分达到 320 或以上，按 320 计。如果有单个番种达到 320 或以上，就只计其中最高的一个，超过 320 也照计。',
        '例如[123m123p123s789p55s]，有平和（5）和三色同顺（35）。如果一组牌都没亮出，还有门前清（5），共 45 分。',
        '又如门清的[112233m445566p77z]，按七对子算是 30 分。拆成四副顺子，则有两般高 60 分、平和 5 分、门前清 5 分。取这 70 分，不再加七对子。',
      ],
    },
    pay: {
      title: '大牌由谁付分？',
      body: [
        '胡牌的人一共收三倍的牌分。自摸，或者牌分不超过 25 时，三家各付一份。点炮胡更大的牌时，两家各付 25，其余由负责的一家付清。以上面 45 分的牌为例，就是 25 + 25 + 85 = 135。',
        '往回看，直到胡牌者上一次打出的牌为止，那张牌也算在内。在这段时间里，谁最先打出这张胡牌，就由谁负责。如果最先打出的是胡牌者自己，三家平摊。加杠被抢时，由加杠的人负责。',
        '流局不付分。胡自己以前打过的牌，没有任何处罚。',
        '假设北家和东家各打出一张风牌，接着南家和西家都打出[3s]。如果北家胡西家这张牌，要由南家负责。如果北家当时打的不是风牌，而是[3s]，就由三家平摊。',
      ],
    },
  },
  scoring: [
    {
      title: '牌型和花色',
      items: {
        'Plain Hand': '胡了牌，但没有其他番种。例如你坐南家，亮出[333z]，其余是[123m456p789s55m]。开启五分起胡的选项后，这种牌不能胡。',
        'All Chows': '四副顺子，什么牌作将都可以。吃牌不影响。',
        'Concealed Hand': '四组牌的牌型，没有吃碰或明杠。可以有暗杠，也可以点炮胡。',
        'All Simples': '只有 2 到 8 的数牌。',
        'Mixed One Suit': '一种花色加字牌。',
        'All One Suit': '只有一种花色，没有字牌。',
        'Nine Gates': '听牌时手里正好是[1112345678999m]，任何一种花色都可以。胡该花色的任意一张。',
        'Seven Pairs': '七个对子，没有开杠的四张相同的牌可以算两对。不另计门前清。',
        'Thirteen Orphans': '每种幺九牌和字牌各一张，再加其中任意一张。不另计门前清和混幺九。',
      },
    },
    {
      title: '箭牌和风牌',
      intro: '番牌可以与更大的风牌、箭牌番种相加。这一类和下面各类中，杠都算作刻子。',
      items: {
        'Value Honors': '箭牌或自己门风的刻子，每副都计。圈风不加分。',
        'Small Three Dragons': '两副箭牌刻子，第三种箭牌作将。',
        'Big Three Dragons': '三副箭牌刻子。三副番牌另加 30 分。',
        'Small Three Winds': '两副风牌刻子，另一种风牌作将。',
        'Big Three Winds': '三副风牌刻子。',
        'Small Four Winds': '三副风牌刻子，第四种风牌作将。',
        'Big Four Winds': '四副风牌刻子。单独计 400 分。',
        'All Honors': '只有风牌和箭牌。',
      },
    },
    {
      title: '刻子和杠',
      intro: '靠别人点炮凑成的刻子算明刻。暗刻类和杠类各只计最高的一个番种。',
      items: {
        'All Pungs': '四组牌都是刻子或杠。',
        'Two Concealed Pungs': '两副完全靠自己摸成的刻子。',
        'Three Concealed Pungs': '三副暗刻。',
        'Four Concealed Pungs': '四副暗刻。如果点炮的牌凑成的是将，仍然可以点炮胡。',
        'One Kong': '开了一副杠，明杠暗杠都算。',
        'Two Kongs': '开了两副杠。',
        'Three Kongs': '开了三副杠。',
        'Four Kongs': '开了四副杠。',
      },
    },
    {
      title: '相同和连续的牌组',
      intro: '相同顺子、三色同刻、连刻这几类，各只计最高的一个番种。',
      items: {
        'Identical Chows': '同一花色两副相同的顺子。',
        'Two Pairs of Identical Chows': '两种不同的顺子，各有两副。',
        'Three Identical Chows': '三副相同的顺子。',
        'Four Identical Chows': '四副相同的顺子。',
        'Three Similar Chows': '三种花色各有一副数字相同的顺子。',
        'Two Similar Pungs and a Pair': '两种花色有数字相同的刻子，第三种花色的同一数字作将。',
        'Three Similar Pungs': '三种花色各有一副数字相同的刻子。',
        'Nine-Tile Straight': '同一花色的三副顺子，从 1 连到 9。',
        'Three Consecutive Pungs': '同一花色三副数字相连的刻子。',
        'Four Consecutive Pungs': '同一花色四副数字相连的刻子。',
      },
    },
    {
      title: '幺九',
      intro: '这一类只计符合条件的最高的一个番种。',
      items: {
        'Mixed Outside Hand': '每组牌和将都带 1、9 或字牌。',
        'Pure Outside Hand': '每组牌和将都带 1 或 9。',
        'Terminals and Honors': '只有幺九牌和字牌，牌型是对对和或七对子。',
        'All Terminals': '每张牌都是 1 或 9。',
      },
    },
    {
      title: '胡牌时机',
      items: {
        'Final Draw': '摸最后一张牌胡牌。如果开杠补牌正好摸完牌墙，也算。',
        'Final Discard': '胡最后一张弃牌。',
        'Kong Replacement': '开杠后，用补进的牌胡牌。',
        'Robbing a Kong': '胡别人加杠时加上的那张牌。',
        'Heavenly Hand': '庄家起手的牌直接胡牌。',
        'Earthly Hand': '胡庄家打出的第一张牌，并且之前没有人开杠。',
      },
    },
  ],
  houseRules: [
    '“标准”预设一分就能胡。“五分起胡”预设最少要五分。',
    '本桌采用中庸麻将 3.3 版的正式付分方法，自动按得分最高的拆法计分。',
  ],
};
