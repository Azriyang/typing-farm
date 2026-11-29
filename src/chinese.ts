/* ============================================================
   chinese.ts — 中文打字词库
   ------------------------------------------------------------
   中文模式：看汉字、用输入法（IME）打出整句。
   与英文词库（words.ts）同构，但难度按中文特点评分（字数+复杂度），
   不照搬英文的左右手交替算法。

   分类 8 类：前 6 类与英文农活对齐，life/story 是中文模式特有。
   自定义词库存 localStorage，独立于英文词库，互不干扰。
   ============================================================ */

import { storage } from './platform';

export type ChineseTier = 1 | 2 | 3;
export type ChineseCat = 'farm' | 'chop' | 'mine' | 'cut' | 'fish' | 'animal' | 'life' | 'story';

export const CHINESE_CATS: ChineseCat[] = [
  'farm', 'chop', 'mine', 'cut', 'fish', 'animal', 'life', 'story'
];

export const CHINESE_CAT_LABEL: Record<ChineseCat, string> = {
  farm: '耕作', chop: '砍树', mine: '挖矿', cut: '割草',
  fish: '钓鱼', animal: '照料', life: '生活', story: '剧情'
};

export interface ChineseSentence {
  text: string;      // 要打出的汉字（纯汉字，不含标点）
  hint: string;      // 提示/译文
  cat: ChineseCat;
  tier: ChineseTier;
}

export interface ChineseSet {
  id: string;
  name: string;
  bind: 'all' | ChineseCat;
  sentences: ChineseSentence[];
  enabled: boolean;
}

/* ---------------- 难度评分（中文专用） ---------------- */

/** 3 档难度带，独立于英文 7 档 */
export const CHINESE_BANDS = [
  { min: 0, max: 6, label: '短句' },
  { min: 6, max: 12, label: '中句' },
  { min: 12, max: 999, label: '长句' }
] as const;

/** 常见易字（笔画少、高频），给难度减分 */
const EASY_CHARS = new Set('的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联什认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类八离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严龙飞');
/** 罕见字（笔画多、低频），给难度加分 */
const RARE_CHARS = new Set('曦曦麟麟饕餮魑魅魍魉邂逅踌躇磅礴磅礴囫囵荏苒翩跹旖旎氤氲缱绻 criticism 巍峨峥嵘浩瀚嶙峋');

const scoreCache = new Map<string, number>();

/**
 * 中文句子难度分：以字数为基准，按字词复杂度微调。
 * - 易字多 → 减分（"的了一声"比"曦光乍现"容易）
 * - 罕见字 → 加分
 * - 重复字 → 减分（"走走走"比"散步"容易）
 * 分数大致等于字数，方便映射到 3 档。
 */
export function chineseDifficulty(text: string): number {
  const cached = scoreCache.get(text);
  if (cached != null) return cached;
  const chars = Array.from(text);
  const n = chars.length;
  if (n === 0) return 0;

  let s = n;
  let easy = 0, rare = 0, repeat = 0;
  for (let i = 0; i < n; i++) {
    const ch = chars[i];
    if (EASY_CHARS.has(ch)) easy++;
    if (RARE_CHARS.has(ch)) rare++;
    if (i > 0 && ch === chars[i - 1]) repeat++;
  }
  s -= easy * 0.05;
  s += rare * 0.6;
  s -= repeat * 0.4;
  // 易字减分不能压过字数主导：至少保留 85% 的字数
  s = Math.max(s, n * 0.85);

  const result = Math.max(1, Math.round(s * 10) / 10);
  scoreCache.set(text, result);
  return result;
}

/** 难度分 → 3 档索引（0/1/2） */
export function chineseBandOf(text: string): number {
  const s = chineseDifficulty(text);
  const i = CHINESE_BANDS.findIndex((b) => s >= b.min && s < b.max);
  return i < 0 ? 2 : i;
}

/** 难度分 → tier（1/2/3） */
export function chineseTierOf(text: string): ChineseTier {
  return (chineseBandOf(text) + 1) as ChineseTier;
}

/** 一组句子落在各档的数量（词库界面预览） */
export function chineseDistribution(sentences: Array<string | ChineseSentence>): number[] {
  const out = [0, 0, 0];
  for (const s of sentences) {
    const text = typeof s === 'string' ? s : s.text;
    out[chineseBandOf(text)]++;
  }
  return out;
}

/* ---------------- 内置句子表 ---------------- */

const S = (text: string, hint: string, cat: ChineseCat, tier: ChineseTier): ChineseSentence =>
  ({ text, hint, cat, tier });

const BUILT_IN: ChineseSentence[] = [
  /* farm 耕作 */
  S('我去田里干活', '去农田劳动', 'farm', 1),
  S('种子发芽了', '种子开始生长', 'farm', 1),
  S('给花浇点水', '给植物浇水', 'farm', 1),
  S('鸡下了两个蛋', '母鸡产蛋', 'farm', 1),
  S('春天来了该播种了', '春天播种', 'farm', 2),
  S('我把菜地翻了一遍', '翻整菜地', 'farm', 2),
  S('这些萝卜可以卖了', '收成出售', 'farm', 2),
  S('我把木头堆在屋后', '堆放木材', 'farm', 2),
  S('清晨的阳光照在刚翻好的泥土上', '清晨的农田', 'farm', 3),
  S('我把今天的收成拿到集市上卖', '赶集卖货', 'farm', 3),
  S('田里的庄稼今年长得特别好', '丰收在望', 'farm', 3),

  /* chop 砍树 */
  S('我去砍一棵树', '砍树', 'chop', 1),
  S('这棵树真粗', '大树难砍', 'chop', 1),
  S('斧头有点钝了', '工具磨损', 'chop', 2),
  S('我把木头劈成了两半', '劈柴', 'chop', 2),
  S('老树桩还在院子边上', '老树桩', 'chop', 2),
  S('砍倒的大树可以做很多木板', '木材用途', 'chop', 3),
  S('森林里的老树需要好几下才砍得倒', '大树耐久', 'chop', 3),

  /* mine 挖矿 */
  S('我下矿洞挖矿', '挖矿', 'mine', 1),
  S('这块石头很硬', '矿石硬度', 'mine', 1),
  S('矿洞里有铜矿和铁矿', '矿石种类', 'mine', 2),
  S('最深一层藏着宝石', '深层宝藏', 'mine', 2),
  S('铁匠说这些矿石能打好几把工具', '矿石用途', 'mine', 3),
  S('矿洞深处的岩壁上有闪闪发光的晶簇', '晶簇', 'mine', 3),

  /* cut 割草 */
  S('我去割一片草', '割草', 'cut', 1),
  S('杂草长出来了', '杂草', 'cut', 1),
  S('镰刀割过的地方很整齐', '割草效果', 'cut', 2),
  S('我把田边的杂草清理干净了', '清理杂草', 'cut', 2),
  S('割下来的草可以喂给牛羊吃', '牧草用途', 'cut', 3),

  /* fish 钓鱼 */
  S('河边钓鱼真不错', '钓鱼', 'fish', 1),
  S('鱼咬钩了快提竿', '咬钩反应', 'fish', 1),
  S('今天钓到了几条鱼', '钓鱼收获', 'fish', 2),
  S('小雨天鱼儿更容易上钩', '天气与钓鱼', 'fish', 2),
  S('傍晚坐在河边等着鱼儿咬钩很惬意', '河边垂钓', 'fish', 3),

  /* animal 照料 */
  S('我给牛喂点草', '喂牛', 'animal', 1),
  S('鸡舍里有鸡蛋', '捡蛋', 'animal', 1),
  S('每天摸摸羊它会更开心', '抚摸动物', 'animal', 2),
  S('牛棚里的草料够了', '牲畜饲料', 'animal', 2),
  S('把动物照顾好它们才会产出好东西', '心情与品质', 'animal', 3),

  /* life 生活 */
  S('今天天气真好', '日常问候', 'life', 1),
  S('镇上真热闹', '小镇繁华', 'life', 1),
  S('明天会下雨吗', '询问天气', 'life', 1),
  S('广场上大家在聊天', '小镇广场', 'life', 2),
  S('秋天的树叶变黄了', '秋天景色', 'life', 2),
  S('铁匠说这把锄头还能再用几年', '工具与铁匠', 'life', 3),
  S('村民们正在为丰收祭做准备', '节日筹备', 'life', 3),

  /* story 剧情 */
  S('爷爷留下的信', '爷爷的信', 'story', 1),
  S('镇上的四季好像出了问题', '四季异常', 'story', 2),
  S('她把花种在院子边', '种花的姑娘', 'story', 2),
  S('爷爷说土地要好好待', '爷爷的教诲', 'story', 2),
  S('爷爷留下遗物藏着小镇的秘密', '主线剧情', 'story', 3),
  S('小河的水位最近好像变低了', '河流异常', 'story', 3),
  S('找到所有遗物才能明白爷爷的心意', '遗物收集', 'story', 3)
];

/* ---------------- 自定义词库 ---------------- */

const CUSTOM_KEY = 'typing-farm-chinese-sets-v1';

let customSets: ChineseSet[] = [];
let libraryVersion = 0;

/** 把任意输入规范成句子条目（过滤空/非汉字，去重） */
export function normalizeChineseSentences(raw: unknown): ChineseSentence[] {
  if (!Array.isArray(raw)) return [];
  const out: ChineseSentence[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    let text = '', hint = '', cat: ChineseCat = 'life';
    if (typeof item === 'string') {
      // 支持 "句子 提示" 格式：按第一个空白分割
      const m = item.trim().split(/\s+/);
      text = m[0] ?? '';
      hint = m.slice(1).join(' ') || text;
    } else if (item && typeof item === 'object') {
      const o = item as Partial<ChineseSentence>;
      text = typeof o.text === 'string' ? o.text : '';
      hint = typeof o.hint === 'string' ? o.hint : '';
      if (o.cat && CHINESE_CATS.includes(o.cat)) cat = o.cat;
    }
    // 只保留含汉字的句子，去掉标点
    text = text.replace(/[^\u4e00-\u9fa5]/g, '').slice(0, 40);
    if (text.length < 2 || seen.has(text)) continue;
    seen.add(text);
    // 对象输入若带合法 tier 就沿用，纯字符串才按字数自动分档
    const keepTier = typeof item === 'object' && item !== null &&
      [1, 2, 3].includes((item as Partial<ChineseSentence>).tier as number)
      ? (item as Partial<ChineseSentence>).tier as ChineseTier
      : chineseTierOf(text);
    out.push({ text, hint: hint.trim() || text, cat, tier: keepTier });
  }
  return out;
}

function loadCustom(): void {
  try {
    const raw = storage.get(CUSTOM_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Array<Partial<ChineseSet> & { sentences?: unknown }>;
    if (!Array.isArray(data)) return;
    customSets = data
      .filter((s) => s && typeof s.id === 'string')
      .map((s) => ({
        id: s.id as string,
        name: s.name ?? '未名词库',
        bind: (s.bind ?? 'all') as ChineseSet['bind'],
        enabled: s.enabled !== false,
        sentences: normalizeChineseSentences(s.sentences ?? [])
      }))
      .filter((s) => s.sentences.length > 0);
  } catch {
    customSets = [];
  }
}

loadCustom();

export function getChineseSets(): ChineseSet[] {
  return customSets;
}

export function persistChinese(): void {
  libraryVersion++;
  storage.set(CUSTOM_KEY, JSON.stringify(customSets));
}

export function upsertChinese(set: ChineseSet): void {
  const i = customSets.findIndex((s) => s.id === set.id);
  if (i >= 0) customSets[i] = set;
  else customSets.push(set);
  persistChinese();
}

export function removeChinese(id: string): void {
  customSets = customSets.filter((s) => s.id !== id);
  persistChinese();
}

export function toggleChinese(id: string): void {
  const s = customSets.find((x) => x.id === id);
  if (s) s.enabled = !s.enabled;
  persistChinese();
}

/* ---------------- 取词（洗牌袋） ---------------- */

/** key → 洗好但未用完的索引袋 */
const bags = new Map<string, number[]>();
let bagVersion = -1;

function shuffle(n: number): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 收集某类某档的候选句子（自定义优先，内置兜底） */
function candidates(cat: ChineseCat, tier: ChineseTier): ChineseSentence[] {
  const fromCustom: ChineseSentence[] = [];
  for (const set of customSets) {
    if (!set.enabled) continue;
    if (set.bind !== 'all' && set.bind !== cat) continue;
    for (const s of set.sentences) {
      if (s.tier === tier) fromCustom.push(s);
    }
  }
  const fromBuiltIn = BUILT_IN.filter((s) => s.cat === cat && s.tier === tier);
  return fromCustom.length ? fromCustom : fromBuiltIn;
}

/** 各分类各档的可用句数（词库界面覆盖表） */
export function chineseBandStats(cat: ChineseCat): number[] {
  return CHINESE_BANDS.map((_, i) => candidates(cat, (i + 1) as ChineseTier).length);
}

/** 取一句中文：按 cat+tier 洗牌袋，一轮内不重复 */
export function pickChinese(cat: ChineseCat, tier: ChineseTier, _seed?: number): ChineseSentence {
  if (bagVersion !== libraryVersion) {
    bags.clear();
    bagVersion = libraryVersion;
  }
  const key = `${cat}:${tier}`;
  let pool = candidates(cat, tier);
  // 该档无句 → 向邻近档借
  if (pool.length === 0) {
    for (const t of [tier, 1, 2, 3] as ChineseTier[]) {
      pool = candidates(cat, t);
      if (pool.length) break;
    }
  }
  if (pool.length === 0) {
    pool = BUILT_IN; // 终极兜底
  }

  let bag = bags.get(key);
  if (!bag || bag.length === 0) {
    bag = shuffle(pool.length);
    bags.set(key, bag);
  }
  const idx = bag.pop() ?? 0;
  return pool[idx % pool.length];
}

/** 中文句子时限：每字给英文 2.2 倍时间（IME 输入更慢） */
export function chineseTimeLimit(len: number, base: number, perChar: number): number {
  return base + perChar * 2.2 * len;
}
