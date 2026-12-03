/* ============================================================
   words.ts — 词库系统
   ------------------------------------------------------------
   设计要点：
   1. 打什么词 与 做什么事 解耦。动作只声明「需要一个多难的词」。
   2. 难度 = 价值。值钱的东西要求更难的词。
   3. 难度不只看长度：重复字符、字符多样性、左右手交替都计入。
      zzzz 和 plow 一样长，但难度天差地别。
   4. 自定义词库按难度分自动归档；取词用洗牌袋，一轮内不重复。
   ============================================================ */

import type { Word } from './types';
import { storage } from './platform';
import { CET4_WORDS } from './cet4';
import type { WordEntry } from './cet4';
import { hasSeen, isMastered, remainingNewQuota, markSeen } from './learning';

export type { WordEntry };

export type WordCategory = 'farm' | 'chop' | 'mine' | 'cut' | 'fish' | 'animal';

export const CATEGORY_LABEL: Record<WordCategory, string> = {
  farm: '耕作',
  chop: '砍树',
  mine: '挖矿',
  cut: '割草',
  fish: '钓鱼',
  animal: '照料'
};

/* ---------------- 难度评分 ---------------- */

/** 标准指法的左手键位 */
const LEFT_HAND = new Set('qwertasdfgzxcvb');

const scoreCache = new Map<string, number>();

/**
 * 打字难度分。以字母数为基础，再按真实手感修正：
 * - 连续重复字符：按住一个键连打，很容易 → 减分
 * - 字符多样性低：来回就那几个键 → 减分
 * - 同手连击：左手或右手连续敲，比交替慢 → 加分
 * - 罕见字母（q/z/x/j）：每个不同的罕见字母少量加分
 *
 * 校准目标：正常单词的分数 ≈ 字母数；zzzz 这类词远低于字母数。
 */
export function difficulty(word: string): number {
  const cached = scoreCache.get(word);
  if (cached != null) return cached;

  const n = word.length;
  if (n === 0) return 0;

  let s = n;

  let repeats = 0;
  for (let i = 1; i < n; i++) if (word[i] === word[i - 1]) repeats++;
  s -= repeats * 0.8;

  const unique = new Set(word).size;
  s -= (1 - unique / n) * n * 0.5;

  let sameHand = 0;
  for (let i = 1; i < n; i++) {
    if (LEFT_HAND.has(word[i - 1]) === LEFT_HAND.has(word[i])) sameHand++;
  }
  s += sameHand * 0.25;

  let rare = 0;
  for (const ch of new Set(word)) if ('qzxj'.includes(ch)) rare++;
  s += rare * 0.3;

  // 数字与符号：数字行/组合键比字母慢，少量加分
  let digits = 0, symbols = 0;
  for (const ch of word) {
    if (/[0-9]/.test(ch)) digits++;
    else if (/[^a-z ]/.test(ch)) symbols++;
  }
  s += digits * 0.2 + symbols * 0.4;

  const result = Math.max(1, Math.round(s * 100) / 100);
  scoreCache.set(word, result);
  return result;
}

/* ---------------- 词义 ---------------- */

/**
 * 每个英文词的中文释义。
 * 打字面板显示的是「词义」而不是「动作名」——
 * 否则 sown（已播种）会被标成「开垦」，反而记错。
 */
const WORD_ZH: Record<string, string> = {
  /* farm */
  sow: '播种', hoe: '锄地', dig: '挖', reap: '收割', seed: '种子', grow: '生长',
  soil: '土壤', weed: '杂草', yield: '收成', grain: '谷物', water: '浇水', plant: '种植',
  ripen: '成熟', shade: '阴凉', sprout: '发芽', bundle: '捆扎', garden: '菜园',
  manure: '肥料', sown: '已播种', loam: '壤土', husk: '谷壳', harvest: '收获',
  fertile: '肥沃', orchard: '果园', produce: '出产', blossom: '开花', compost: '堆肥',
  drizzle: '细雨', seedling: '幼苗', moisture: '水分', irrigate: '灌溉', farmland: '农田',
  sunlight: '阳光', cultivate: '耕作', bountiful: '丰盛', greenhouse: '温室',
  harvesting: '收割中', prosperous: '兴旺', agriculture: '农业', cultivation: '栽培',

  /* chop */
  axe: '斧头', saw: '锯子', fell: '伐倒', hew: '砍削', bark: '树皮', chop: '砍',
  trunk: '树干', split: '劈开', stump: '树桩', cleave: '劈裂', timber: '木材',
  lumber: '木料', branch: '树枝', shatter: '粉碎', splinter: '木屑', woodland: '林地',
  hardwood: '硬木', chainsaw: '油锯', heartwood: '心材', timberline: '林线',
  lumberjack: '伐木工',

  /* mine */
  ore: '矿石', pick: '镐', rock: '岩石', mine: '矿', deep: '深处', shaft: '竖井',
  stone: '石头', geode: '晶洞', quarry: '采石场', tunnel: '隧道', rubble: '碎石',
  cavern: '洞穴', marble: '大理石', boulder: '巨石', crystal: '水晶', granite: '花岗岩',
  mineral: '矿物', pickaxe: '镐', bedrock: '基岩', gemstone: '宝石', excavate: '挖掘',
  magma: '岩浆', garnet: '石榴石', quartz: '石英',
  tunneling: '掘进', quarrying: '采石', excavation: '开挖',

  /* cut */
  cut: '切割', mow: '刈草', snip: '剪断', trim: '修剪', grass: '草', shear: '剪切',
  hack: '劈砍', mown: '已刈割',
  slice: '切片', slash: '挥砍', swath: '一束', prune: '剪枝', scythe: '长柄镰',
  machete: '砍刀', thistle: '蓟', bramble: '荆棘', thicket: '灌木丛', pruning: '修枝',
  undergrowth: '下层灌木', overgrowth: '蔓生', shrubbery: '灌木', clearance: '清理',
  vegetation: '植被', wilderness: '荒野',

  /* fish */
  tug: '猛拉', net: '渔网', cast: '抛竿', hook: '鱼钩', line: '鱼线', reel: '收线',
  bait: '鱼饵', pond: '池塘', pull: '拉扯', drag: '拖拽', haul: '拖上来', yank: '猛拽',
  land: '拉上岸', float: '浮标', shore: '岸边', catch: '捕获', heave: '用力拉',
  splash: '溅水', bobber: '浮子', ripple: '涟漪', strike: '咬钩', tackle: '钓具',
  battle: '搏斗', silver: '银色', golden: '金色', trophy: '战利品', angler: '垂钓者',
  current: '水流', halibut: '大比目鱼', harpoon: '鱼叉', mariner: '水手',
  mackerel: '鲭鱼', seabream: '鲷鱼', undertow: '暗流', riverbank: '河岸',
  tidewater: '潮水', fisherman: '渔夫', struggle: '挣扎', treasure: '宝物',
  monster: '怪物', leviathan: '巨兽', whirlpool: '漩涡', anglerfish: '鮟鱇',
  monstrous: '巨大',

  /* animal */
  hen: '母鸡', cow: '母牛', egg: '蛋', pet: '抚摸', pat: '轻拍', hay: '干草',
  feed: '喂食', milk: '牛奶', coop: '鸡舍', barn: '牛棚', nest: '窝', pail: '提桶',
  herd: '畜群', calf: '小牛', foal: '幼驹', lamb: '羔羊', wool: '羊毛', comb: '梳子',
  clip: '剪下', ewe: '母羊', flock: '羊群', fleece: '羊毛', grazing: '吃草',
  trough: '饲料槽', fodder: '饲料', basket: '篮子', clutch: '一窝蛋', dairy: '乳品',
  bucket: '水桶', stable: '马厩', pasture: '牧场', feather: '羽毛', udder: '乳房',
  rooster: '公鸡', heifer: '小母牛', squeeze: '挤奶', gather: '收集', collect: '收取',
  scratch: '抓挠', gentle: '温和', stroke: '抚摸', milking: '挤奶', livestock: '家畜',
  shepherd: '牧羊人', ruminant: '反刍动物', milkmaid: '挤奶女工', henhouse: '鸡舍'
};

/** 取词义；没有收录就返回空 */
export function zhOf(word: string): string {
  return WORD_ZH[word] ?? '';
}

/* ---------------- 难度档 ---------------- */

export interface Band {
  /** 难度分下限（含） */
  min: number;
  /** 难度分上限（不含） */
  max: number;
  label: string;
}

export const BANDS: Band[] = [
  { min: 0, max: 3.5, label: '入门' },
  { min: 3.5, max: 4.5, label: '轻松' },
  { min: 4.5, max: 5.5, label: '中等' },
  { min: 5.5, max: 6.5, label: '进阶' },
  { min: 6.5, max: 7.5, label: '困难' },
  { min: 7.5, max: 9, label: '高手' },
  { min: 9, max: 999, label: '极限' }
];

/** 价值 → 难度档（价格越高，要打的词越难） */
export function bandForValue(value: number): number {
  if (value < 50) return 0;
  if (value < 100) return 1;
  if (value < 180) return 2;
  if (value < 300) return 3;
  if (value < 450) return 4;
  if (value < 650) return 5;
  return 6;
}

/* ---------------- 内置词库 ---------------- */

const BUILT_IN: Record<WordCategory, string[]> = {
  farm: [
    'sow', 'hoe', 'dig', 'reap', 'seed', 'grow', 'soil', 'weed', 'yield', 'grain',
    'water', 'plant', 'ripen', 'shade', 'sprout', 'bundle', 'garden', 'manure',
    'sown', 'loam', 'husk',
    'harvest', 'fertile', 'orchard', 'produce', 'blossom', 'compost', 'drizzle',
    'seedling', 'moisture', 'irrigate', 'farmland', 'sunlight', 'cultivate',
    'bountiful', 'greenhouse', 'harvesting', 'prosperous', 'agriculture', 'cultivation'
  ],
  chop: [
    'axe', 'saw', 'fell', 'hew', 'bark', 'chop', 'trunk', 'split', 'stump', 'cleave',
    'timber', 'lumber', 'branch', 'shatter', 'splinter', 'woodland', 'hardwood',
    'chainsaw', 'heartwood', 'timberline', 'lumberjack'
  ],
  mine: [
    'ore', 'dig', 'pick', 'rock', 'mine', 'deep', 'shaft', 'stone', 'geode', 'quarry',
    'tunnel', 'rubble', 'cavern', 'marble', 'boulder', 'crystal', 'granite', 'mineral',
    'magma', 'silver', 'garnet', 'quartz',
    'pickaxe', 'bedrock', 'gemstone', 'excavate', 'tunneling', 'quarrying', 'excavation'
  ],
  cut: [
    'cut', 'mow', 'snip', 'trim', 'grass', 'weed', 'shear', 'slice', 'slash', 'swath',
    'hack', 'mown',
    'prune', 'scythe', 'machete', 'thistle', 'bramble', 'thicket', 'pruning',
    'undergrowth', 'overgrowth', 'shrubbery', 'clearance', 'vegetation', 'wilderness'
  ],
  fish: [
    'tug', 'net', 'cast', 'hook', 'line', 'reel', 'bait', 'pond', 'deep', 'pull',
    'drag', 'haul', 'yank', 'land', 'float', 'shore', 'catch', 'heave', 'splash',
    'bobber', 'ripple', 'strike', 'tackle', 'battle', 'silver', 'golden', 'trophy',
    'angler', 'current', 'halibut', 'harpoon', 'mariner', 'mackerel', 'seabream',
    'undertow', 'riverbank', 'tidewater', 'fisherman', 'struggle', 'treasure', 'monster',
    'leviathan', 'whirlpool', 'anglerfish', 'monstrous'
  ],
  animal: [
    'hen', 'cow', 'egg', 'pet', 'pat', 'hay', 'feed', 'milk', 'coop', 'barn',
    'nest', 'pail', 'herd', 'calf', 'foal', 'lamb', 'wool', 'comb', 'clip', 'ewe',
    'flock', 'shear', 'fleece', 'grazing',
    'grain', 'trough', 'fodder', 'basket', 'clutch', 'dairy', 'bucket', 'stable',
    'pasture', 'feather', 'udder', 'rooster', 'heifer',
    'squeeze', 'gather', 'collect', 'scratch', 'gentle', 'stroke', 'milking',
    'livestock', 'shepherd', 'ruminant', 'milkmaid', 'henhouse'
  ]
};

/* ---------------- 内置主题词库（CET-4） ---------------- */

const CET4_KEY = 'typing-farm-cet4-v1';
/** 默认启用四级词汇 */
let cet4Enabled = true;

function loadCet4Flag(): void {
  try {
    const v = storage.get(CET4_KEY);
    if (v === '0') cet4Enabled = false;
    else if (v === '1') cet4Enabled = true;
  } catch {
    /* 忽略 */
  }
}
loadCet4Flag();

export function isCet4Enabled(): boolean {
  return cet4Enabled;
}

export function setCet4Enabled(on: boolean): void {
  cet4Enabled = on;
  libraryVersion++;
  storage.set(CET4_KEY, on ? '1' : '0');
}

export function cet4Count(): number {
  return CET4_WORDS.length;
}

/* ---------------- 自定义词库 ---------------- */

export interface CustomSet {
  id: string;
  name: string;
  bind: 'all' | WordCategory;
  /** 统一用带释义的条目 */
  words: WordEntry[];
  enabled: boolean;
}

const CUSTOM_KEY = 'typing-farm-wordsets-v2';
const CUSTOM_KEY_LEGACY = 'typing-farm-wordsets-v1';

let customSets: CustomSet[] = [];
/** 词库变更计数：洗牌袋据此失效重建 */
let libraryVersion = 0;

/** 英文词条允许的字符：字母（大小写随意）、数字、命令行/代码符号、空格 */
const EN_ENTRY_CHARS = /[a-zA-Z0-9@./_\-:=+*#$(){}[\]<>|~!?"'\\ ]/g;
/** 单个词最大长度（容纳完整命令行，如 tar -zcvf archive.tar.gz dir） */
const EN_MAX_LEN = 128;

/** 清洗词条：过滤非法字符、限制长度，保留原样大小写；返回 null 表示无效 */
function cleanEntry(raw: string): string | null {
  const matched = raw.trim().match(EN_ENTRY_CHARS);
  const w = matched ? matched.join('') : '';
  if (w.length < 2 || w.length > EN_MAX_LEN) return null;
  return w;
}

/** 把旧格式（纯字符串数组）统一成 WordEntry[] */
function toEntries(raw: unknown): WordEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: WordEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    let en = '';
    let zh = '';
    if (typeof item === 'string') {
      en = item;
    } else if (item && typeof item === 'object') {
      const o = item as Partial<WordEntry>;
      en = typeof o.en === 'string' ? o.en : '';
      zh = typeof o.zh === 'string' ? o.zh : '';
    }
    const cleaned = cleanEntry(en);
    if (!cleaned) continue;
    // 按小写去重（RestController 与 restcontroller 视为同一个），保留先出现的原样写法
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ en: cleaned, zh: zh.trim() });
  }
  return out;
}

function loadCustom(): void {
  try {
    const raw = storage.get(CUSTOM_KEY) ?? storage.get(CUSTOM_KEY_LEGACY);
    if (!raw) return;
    const data = JSON.parse(raw) as Array<Partial<CustomSet> & { words: unknown }>;
    if (!Array.isArray(data)) return;
    customSets = data
      .filter((s) => s && typeof s.id === 'string')
      .map((s) => ({
        id: s.id as string,
        name: s.name ?? '未命名词库',
        bind: (s.bind ?? 'all') as CustomSet['bind'],
        enabled: s.enabled !== false,
        words: toEntries(s.words)
      }))
      .filter((s) => s.words.length > 0);
  } catch {
    customSets = [];
  }
}

loadCustom();

export function getCustomSets(): CustomSet[] {
  return customSets;
}

export function persistCustom(): void {
  libraryVersion++;
  storage.set(CUSTOM_KEY, JSON.stringify(customSets));
}

export function setCustomSets(sets: CustomSet[]): void {
  customSets = sets;
  persistCustom();
}

export function upsertCustom(set: CustomSet): void {
  const i = customSets.findIndex((s) => s.id === set.id);
  if (i >= 0) customSets[i] = set;
  else customSets.push(set);
  persistCustom();
}

export function removeCustom(id: string): void {
  customSets = customSets.filter((s) => s.id !== id);
  persistCustom();
}

export function toggleCustom(id: string): void {
  const s = customSets.find((x) => x.id === id);
  if (!s) return;
  s.enabled = !s.enabled;
  persistCustom();
}

/**
 * 解析用户输入。支持两种写法：
 *   1. 带释义：`abandon 放弃` / `abandon,放弃` / `abandon 放弃一`（一行一个）
 *   2. 纯单词：`abandon absorb abstract`（空格/逗号分隔，无释义）
 * 也允许一行里用分号分隔多个条目。
 */
export function normalizeEntries(text: string): WordEntry[] {
  const out: WordEntry[] = [];
  const seen = new Set<string>();

  const push = (en: string, zh: string): void => {
    const w = cleanEntry(en);
    if (!w) return;
    const key = w.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ en: w, zh: zh.trim() });
  };

  for (const rawLine of text.split(/[\n\r;；]+/)) {
    const line = rawLine.trim();
    if (!line) continue;

    // ① 优先用全角 ｜ 显式分隔（适合含空格的命令：chmod 755 file｜改权限）
    const bar = line.indexOf('｜');
    if (bar > 0 && bar < line.length - 1) {
      push(line.slice(0, bar), line.slice(bar + 1));
      continue;
    }

    // ② 旧的「一个英文词 + 解说」形式（无空格的单词/标识符）
    const m = line.match(/^([A-Za-z][A-Za-z0-9@./_\-:=+*#$(){}[\]<>|~!?"'\\]{1,127})[\s,，:：]+(.+)$/);
    if (m) {
      const rest = m[2];
      // 解说里如果还夹着别的英文词，说明是纯单词列表，走下面的分支
      if (!/[A-Za-z]{2,}/.test(rest)) {
        push(m[1], rest);
        continue;
      }
    }

    // ③ 纯单词列表（按空白/逗号切分；注意：带空格的命令必须用 ① 的形式）
    for (const part of line.split(/[\s,，、]+/)) {
      if (/[A-Za-z]/.test(part)) push(part, '');
    }
  }
  return out;
}

/** 兼容旧接口：只取英文词 */
export function normalizeWords(text: string): string[] {
  return normalizeEntries(text).map((e) => e.en);
}

/**
 * 把词条还原成「能被 normalizeEntries 再解析一次」的文本行。
 *
 * 必须用全角 ｜ 而不是空格分隔：含空格的命令（chmod 755 file）用空格拼接后，
 * 再解析会被当成「词 + 释义」拆成 chmod / file 两个碎词，755 直接丢失。
 * 词库回显与 JSON 导入都走这里，否则编辑一次就坏一次。
 */
export function formatEntry(e: WordEntry): string {
  return e.zh ? `${e.en}｜${e.zh}` : e.en;
}

/* ---------------- 候选词 ---------------- */

function inBand(word: string, band: Band): boolean {
  const s = difficulty(word);
  return s >= band.min && s < band.max;
}

/** 该类别是否被自定义词库接管 */
function hasCustom(cat: WordCategory): boolean {
  return customSets.some((s) => s.enabled && s.words.length > 0 && (s.bind === 'all' || s.bind === cat));
}

function customFor(cat: WordCategory, band: Band): WordEntry[] {
  const out: WordEntry[] = [];
  for (const set of customSets) {
    if (!set.enabled) continue;
    if (set.bind !== 'all' && set.bind !== cat) continue;
    for (const w of set.words) if (inBand(w.en, band)) out.push(w);
  }
  return out;
}

/** 农场主题词（内置，自带分类） */
function builtInFor(cat: WordCategory, band: Band): WordEntry[] {
  return BUILT_IN[cat]
    .filter((w) => inBand(w, band))
    .map((w) => ({ en: w, zh: WORD_ZH[w] ?? '' }));
}

/** 四级词汇（内置，不限分类） */
function cet4For(band: Band): WordEntry[] {
  return CET4_WORDS.filter((w) => inBand(w.en, band));
}

/**
 * 取候选词，优先级：
 * 1. 用户启用且绑定该分类的自定义词库
 * 2. 动作主题词（内置分类词）——保证"砍树给砍树的词、钓鱼给钓鱼的词"
 * 3. 四级词汇按档补充（主题词不够时掺入，不会盖掉主题词）
 *
 * 修复："CET-4 开启时完全替换主题词"导致砍树抽到 city、挖矿抽到 wax，
 * 词语跟交互逻辑对不上。现在改为"主题词打底 + CET-4 补充"。
 */
function candidates(cat: WordCategory, band: Band): WordEntry[] {
  if (hasCustom(cat)) return customFor(cat, band);
  const themed = builtInFor(cat, band);
  if (!cet4Enabled) return themed;
  const extra = cet4For(band).filter((e) => !themed.some((t) => t.en === e.en));
  if (themed.length === 0) return extra;
  // 主题词打底 + CET-4 按约 18% 补充（至少 1 个）：
  // 动作语义占主导，同时保留四级词汇的学习价值
  const mix: WordEntry[] = [...themed];
  const want = Math.max(1, Math.round(themed.length * 0.22));
  const cap = themed.length + want;
  for (const e of extra) {
    if (mix.length >= cap) break;
    mix.push(e);
  }
  return mix;
}

/* ---------------- 取词：按学习进度加权 ---------------- */

/** 最近出现过的词，避免紧接着重复同一个（提高间隔，但不再「一轮内绝不重复」） */
const recent: string[] = [];
const RECENT_MAX = 12;

/** 在一组候选里随机取一个，尽量避开刚出现过的 */
function randomFrom(list: WordEntry[]): WordEntry {
  const fresh = list.filter((e) => !recent.includes(e.en));
  const src = fresh.length > 0 ? fresh : list;
  const entry = src[Math.floor(Math.random() * src.length)];
  recent.push(entry.en);
  if (recent.length > RECENT_MAX) recent.shift();
  return entry;
}

/**
 * 按学习状态取词。这是「能记住单词」的核心：
 * - 学过的但没掌握 → 高优先（该复习了），但刚出现过的不选
 * - 没见过的 → 受每日配额限制
 * - 已掌握 → 低优先（偶尔回顾）
 */
function pickByProgress(cat: WordCategory, bandIndex: number): WordEntry | null {
  const b = Math.max(0, Math.min(BANDS.length - 1, bandIndex));

  // 该档没词就向邻近档借
  for (let spread = 0; spread < BANDS.length; spread++) {
    for (const sign of spread === 0 ? [0] : [-1, 1]) {
      const bi = b + sign * spread;
      if (bi < 0 || bi >= BANDS.length) continue;
      const pool = candidates(cat, BANDS[bi]);
      if (pool.length === 0) continue;

      // 刚出现过的词全部排除，保证有间隔
      const available = pool.filter((e) => !recent.includes(e.en));

      const split = (list: WordEntry[]) => {
        const learning: WordEntry[] = [];
        const mastered: WordEntry[] = [];
        const fresh: WordEntry[] = [];
        for (const e of list) {
          if (isMastered(e.en)) mastered.push(e);
          else if (hasSeen(e.en)) learning.push(e);
          else fresh.push(e);
        }
        return { learning, mastered, fresh };
      };

      const first = split(available.length > 0 ? available : pool);

      // 1) 该复习的最优先（70%）
      if (first.learning.length > 0 && Math.random() < 0.7) {
        return randomFrom(first.learning);
      }
      // 2) 新词，受每日配额限制
      if (first.fresh.length > 0 && remainingNewQuota() > 0) {
        return randomFrom(first.fresh);
      }
      // 3) 已掌握的词回顾
      if (first.mastered.length > 0) return randomFrom(first.mastered);
      // 4) 配额用完 → 只复习学过的（允许重复，同一天重复打对不计数）
      if (first.learning.length > 0) return randomFrom(first.learning);

      // 5) 最后一层：整个池子里找学过的（哪怕刚出现过）
      const learned = pool.filter((e) => hasSeen(e.en) && !isMastered(e.en));
      if (learned.length > 0) return randomFrom(learned);

      // 6) 实在没有可复习的（开局第一天）才出新词
      if (first.fresh.length > 0) return randomFrom(first.fresh);
    }
  }
  return null;
}

/** 按类别与难度取一个词条 */
export function pickEntry(cat: WordCategory, bandIndex: number): WordEntry {
  const picked = pickByProgress(cat, bandIndex);
  if (picked) return picked;
  // 极端兜底
  return { en: 'farm', zh: '农场' };
}

/** 兼容旧接口：只要英文词 */
export function pickWord(cat: WordCategory, bandIndex: number): string {
  return pickEntry(cat, bandIndex).en;
}

/** 取一个带中文提示与难度分的 Word */
export function makeWord(cat: WordCategory, bandIndex: number, zh: string): Word {
  const entry = pickEntry(cat, bandIndex);
  // 优先用词条自带的释义，其次查内置词义表，最后退回动作名
  const meaning = entry.zh || WORD_ZH[entry.en] || zh;
  markSeen(entry.en);
  return {
    text: entry.en,
    zh: meaning,
    diff: difficulty(entry.en)
  };
}

/** 取 n 个词。同一组内尽量不重复（连打两遍同一个词太枯燥）。 */
export function makeWords(cat: WordCategory, bandIndex: number, zh: string, n: number): Word[] {
  const out: Word[] = [];
  const used = new Set<string>();
  for (let i = 0; i < n; i++) {
    let w = makeWord(cat, bandIndex, zh);
    // 撞了就再抽几次
    for (let tries = 0; tries < 8 && used.has(w.text); tries++) w = makeWord(cat, bandIndex, zh);
    // 仍撞（词库/学习状态把范围压到极少几个词）→ 从同档候选里挑一个没用过的
    if (used.has(w.text)) {
      const pool = candidates(cat, BANDS[Math.max(0, Math.min(BANDS.length - 1, bandIndex))])
        .filter((e) => !used.has(e.en));
      if (pool.length > 0) {
        const e = pool[Math.floor(Math.random() * pool.length)];
        w = { text: e.en, zh: e.zh || WORD_ZH[e.en] || zh, diff: difficulty(e.en) };
      }
    }
    used.add(w.text);
    out.push(w);
  }
  return out;
}

/* ---------------- 统计与预览 ---------------- */

/** 每档有多少词可用（词库界面的覆盖表） */
export function bandStats(cat: WordCategory): number[] {
  return BANDS.map((b) => candidates(cat, b).length);
}

export function totalWords(cat: WordCategory): number {
  return new Set(candidates(cat, { min: 0, max: 999, label: '' }).map((e) => e.en)).size;
}

/** 一组词落在各难度档的数量（保存自定义词库前的分布预览） */
export function distribution(words: Array<string | WordEntry>): number[] {
  const out = BANDS.map(() => 0);
  for (const w of words) {
    const en = typeof w === 'string' ? w : w.en;
    const s = difficulty(en);
    const i = BANDS.findIndex((b) => s >= b.min && s < b.max);
    if (i >= 0) out[i]++;
  }
  return out;
}
