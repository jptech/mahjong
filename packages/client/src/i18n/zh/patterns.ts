/**
 * Scoring patterns in simplified characters. The engine gives every pattern the name it has in its
 * own game (`native`), traditional for Hong Kong and Taiwan, Japanese for Riichi. That name is the
 * translation: the same English "All Pungs" is 对对糊 in Hong Kong and 碰碰胡 in Sichuan.
 */

/** Names that need more than a change of characters, mostly Japanese ones. */
const NAMES: Record<string, string> = {
  '一発': '一发',
  'ダブル立直': '两立直',
  '一盃口': '一杯口',
  '二盃口': '二杯口',
  '役牌 白': '役牌（白板）',
  '役牌 發': '役牌（发财）',
  '役牌 中': '役牌（红中）',
  '役牌 自風': '役牌（自风）',
  '役牌 場風': '役牌（场风）',
  '七対子': '七对子',
  '一気通貫': '一气通贯',
  '混全帯幺九': '混全带幺九',
  '純全帯幺九': '纯全带幺九',
  '対々和': '对对和',
  '国士無双': '国士无双',
  '国士無双十三面': '国士无双十三面',
  '四暗刻単騎': '四暗刻单骑',
  '緑一色': '绿一色',
  'ドラ': '宝牌',
  '赤ドラ': '赤宝牌',
  '裏ドラ': '里宝牌',
  '抜きドラ': '拔北宝牌',
  '白': '白板',
  '發': '发财',
  '中': '红中',
  '單吊': '单钓',
  '么九單吊': '幺九单钓',
};

/** Kinds of bonus set that share one native name. */
const BY_ENGLISH: Record<string, string> = {
  'Seat Flower': '正花（花牌）',
  'Seat Season': '正花（季牌）',
  // the Garden card is this game's own
  'Three bridges': '三桥',
  'Harvest': '丰收',
  'Bells': '铃铛',
  'Two ponds': '双塘',
  'Compass': '罗盘',
  'Weather vane': '风向标',
  'Aviary': '鸟舍',
  'Gale': '大风',
  'Staircase': '阶梯',
  'Garden gate': '园门',
  'Crossed paths': '交叉小径',
  'Twining vines': '缠藤',
  'Flags': '彩旗',
  'Stone steps': '石阶',
  'Odd arches': '单数拱门',
  'Even rows': '双数花畦',
  'Trellis': '花架',
  'Terraces': '梯台',
  'Lanterns': '灯笼',
  'Dovecote': '鸽舍',
  'High summer': '盛夏',
  'Rainbow': '彩虹',
  'Lace': '花边',
  'Seven stars': '七星',
  'Cloud garden': '云中花园',
  'Orchard': '果园',
  'Jokerless': '无百搭',
};

const TRADITIONAL = '門清斷發風場撈魚嶺開槍槓雙連對龍綠國無純蓮寶燈張單釣獨聽絕邊嵌缺萬條東華貳麗義儀羅漢過臺灣環連節輕將賴頂蓋黃滿圓貫驚聲倆榮騎劍鳳齊組階環飄財頭紅硬賬眾團級亂參爾無數番雞兩氣刻變個專闖氣勝么豪廣蘭陽歸獎暗櫻寧鎖樓門搶帶會於視級應廳馬順';
const SIMPLIFIED = '门清断发风场捞鱼岭开枪杠双连对龙绿国无纯莲宝灯张单钓独听绝边嵌缺万条东华贰丽义仪罗汉过台湾环连节轻将赖顶盖黄满圆贯惊声俩荣骑剑凤齐组阶环飘财头红硬账众团级乱参尔无数番鸡两气刻变个专闯气胜幺豪广兰阳归奖暗樱宁锁楼门抢带会于视级应厅马顺';
const SIMPLE = new Map([...TRADITIONAL].map((c, i) => [c, [...SIMPLIFIED][i]!]));

/** One character for another. Enough for the names of patterns and rulesets. */
export const simplified = (text: string): string => [...text].map((c) => SIMPLE.get(c) ?? c).join('');

export function pattern(item: { name: string; native?: string }): string {
  const count = item.name.match(/ ×\d+$/)?.[0] ?? '';
  const name = item.name.slice(0, item.name.length - count.length);
  return (BY_ENGLISH[name] ?? (item.native ? (NAMES[item.native] ?? simplified(item.native)) : item.name)) + count;
}
