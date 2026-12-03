/* ============================================================
   config.ts — 作物、词库、数值
   ============================================================ */

import type { CropDef, CropId, Word } from './types';
import { isEn } from './i18n';

export const CROPS: Record<CropId, CropDef> = {
  turnip: {
    id: 'turnip', zh: '萝卜', en: 'turnip',
    days: 6, price: 180, seed: 60,
    leaf: '#5aa84f', fruit: '#f2f0e4', shape: 'root', emoji: '🥬',
    season: 'spring'
  },
  potato: {
    id: 'potato', zh: '土豆', en: 'potato',
    days: 9, price: 325, seed: 110,
    leaf: '#4f9d4a', fruit: '#c99a5b', shape: 'root', emoji: '🥔',
    season: 'spring'
  },
  cabbage: {
    id: 'cabbage', zh: '卷心菜', en: 'cabbage',
    days: 9, price: 405, seed: 135,
    leaf: '#6fae4e', fruit: '#a8d06a', shape: 'round', emoji: '🥬',
    season: 'autumn'
  },
  tomato: {
    id: 'tomato', zh: '番茄', en: 'tomato',
    days: 9, price: 485, seed: 165,
    leaf: '#63a84f', fruit: '#e34b3d', shape: 'round', emoji: '🍅',
    season: 'summer', regrow: 4
  },
  corn: {
    id: 'corn', zh: '玉米', en: 'corn',
    days: 14, price: 815, seed: 280,
    leaf: '#5f9e48', fruit: '#f2c649', shape: 'long', emoji: '🌽',
    season: 'summer', regrow: 5
  },
  pumpkin: {
    id: 'pumpkin', zh: '南瓜', en: 'pumpkin',
    days: 24, price: 1715, seed: 585,
    leaf: '#4a8f3e', fruit: '#e8933a', shape: 'gourd', emoji: '🎃',
    season: 'autumn'
  },
  strawberry: {
    id: 'strawberry', zh: '草莓', en: 'strawberry',
    days: 14, price: 1120, seed: 385,
    leaf: '#4c9a44', fruit: '#e8456b', shape: 'berry', emoji: '🍓',
    season: 'spring', regrow: 5
  },
  spinach: {
    id: 'spinach', zh: '菠菜', en: 'spinach',
    days: 6, price: 225, seed: 75,
    leaf: '#3f7a44', fruit: '#5aa84f', shape: 'leafy', emoji: '🥗',
    season: 'winter', greenhouseOnly: true
  },

  /* ---------------- 新增作物 ---------------- */
  // 春季
  onion: {
    id: 'onion', zh: '洋葱', en: 'onion',
    days: 6, price: 250, seed: 80,
    leaf: '#6a9a4e', fruit: '#d8b0d8', shape: 'root', emoji: '🧅',
    season: 'spring'
  },
  // 夏季
  pepper: {
    id: 'pepper', zh: '辣椒', en: 'pepper',
    days: 6, price: 280, seed: 95,
    leaf: '#4f9a44', fruit: '#d93a2b', shape: 'long', emoji: '🌶️',
    season: 'summer'
  },
  melon: {
    id: 'melon', zh: '西瓜', en: 'melon',
    days: 24, price: 1610, seed: 540,
    leaf: '#4a8f3e', fruit: '#5aa84f', shape: 'gourd', emoji: '🍉',
    season: 'summer'
  },
  // 秋季
  eggplant: {
    id: 'eggplant', zh: '茄子', en: 'eggplant',
    days: 6, price: 295, seed: 100,
    leaf: '#4a8a44', fruit: '#6b4a8a', shape: 'long', emoji: '🍆',
    season: 'autumn'
  },
  // 冬季（原本只有菠菜一种，补到 4 种）
  carrot: {
    id: 'carrot', zh: '胡萝卜', en: 'carrot',
    days: 6, price: 230, seed: 75,
    leaf: '#5a9a48', fruit: '#e8823a', shape: 'root', emoji: '🥕',
    season: 'winter', greenhouseOnly: true
  },
  radish: {
    id: 'radish', zh: '芜菁', en: 'radish',
    days: 6, price: 240, seed: 80,
    leaf: '#6aa84e', fruit: '#e8e0e8', shape: 'root', emoji: '🥬',
    season: 'winter', greenhouseOnly: true
  },
  broccoli: {
    id: 'broccoli', zh: '西兰花', en: 'broccoli',
    days: 9, price: 495, seed: 165,
    leaf: '#3f7a44', fruit: '#4a8a4a', shape: 'leafy', emoji: '🥦',
    season: 'winter', greenhouseOnly: true
  },

  /* ---------------- 花卉：社交筹码，不是经济作物 ---------------- */
  tulip: {
    id: 'tulip', zh: '郁金香', en: 'tulip',
    days: 8, price: 45, seed: 70,
    leaf: '#5a9a48', fruit: '#e86a9a', shape: 'flower', emoji: '🌷',
    season: 'spring', kind: 'flower'
  },
  lily: {
    id: 'lily', zh: '百合', en: 'lily',
    days: 8, price: 45, seed: 70,
    leaf: '#5a9a48', fruit: '#f2eef8', shape: 'flower', emoji: '🌸',
    season: 'summer', kind: 'flower'
  },
  daisy: {
    id: 'daisy', zh: '雏菊', en: 'daisy',
    days: 8, price: 45, seed: 70,
    leaf: '#5a9a48', fruit: '#f5e07a', shape: 'flower', emoji: '🌼',
    season: 'autumn', kind: 'flower'
  },
  // B15：小麦（G/天 22.9 是显式例外，价值在面粉/面包之后，别"修"它）
  wheat: {
    id: 'wheat', zh: '小麦', en: 'wheat',
    days: 14, price: 160, seed: 120, yield: 2,
    leaf: '#c8b45c', fruit: '#e8cc72', shape: 'long', emoji: '🌾',
    season: 'spring'
  },
  camellia: {
    // 山茶**不是**温室专属：它是冬季社交筹码（45G、8 天、送礼加好感）。
    // 设成 greenhouseOnly 会让玩家在第 1 年秋季前完全拿不到花，送礼链断档。
    // 施工单 B8 写"5 种温室专属"含山茶，2026-12-03 定为 4 种（见 build-log）。
    id: 'camellia', zh: '山茶', en: 'camellia',
    days: 8, price: 45, seed: 70,
    leaf: '#4a7a44', fruit: '#d94a4a', shape: 'flower', emoji: '🌺',
    season: 'winter', kind: 'flower'
  }
};

/** 商店与图鉴顺序：按季节分组，同季按生长期从短到长，花卉排在每季末尾 */
export const CROP_ORDER: CropId[] = [
  // 春
  'turnip', 'onion', 'potato', 'strawberry', 'wheat', 'tulip',
  // 夏
  'pepper', 'tomato', 'corn', 'melon', 'lily',
  // 秋
  'cabbage', 'eggplant', 'pumpkin', 'daisy',
  // 冬
  'carrot', 'spinach', 'radish', 'broccoli', 'camellia'
];

/* ---------------- 词库 ---------------- */

export const WORDS = {
  till: [
    { text: 'hoe', zh: '锄地' },
    { text: 'till', zh: '翻耕' },
    { text: 'plow', zh: '犁地' },
    { text: 'dig', zh: '挖土' },
    { text: 'spade', zh: '铲土' },
    { text: 'furrow', zh: '开沟' },
    { text: 'break', zh: '破土' },
    { text: 'loosen', zh: '松土' }
  ] as Word[],

  water: [
    { text: 'water', zh: '浇水' },
    { text: 'irrigate', zh: '灌溉' },
    { text: 'sprinkle', zh: '洒水' },
    { text: 'drench', zh: '浇透' },
    { text: 'splash', zh: '泼水' },
    { text: 'moisten', zh: '润湿' },
    { text: 'soak', zh: '浸透' }
  ] as Word[],

  harvest: [
    { text: 'harvest', zh: '收获' },
    { text: 'gather', zh: '采集' },
    { text: 'reap', zh: '收割' },
    { text: 'pick', zh: '采摘' },
    { text: 'pluck', zh: '摘取' },
    { text: 'collect', zh: '收拢' }
  ] as Word[]
};

/* ---------------- 数值 ---------------- */

export const CFG = {
  /** 一天开始时间（分钟） */
  DAY_START: 6 * 60,
  /** 22:00 之后劳作，体力消耗翻倍 */
  NIGHT_FROM: 22 * 60,
  /** 体力上限 */
  STAMINA_MAX: 100,
  /** 初始金币 */
  START_COINS: 150,
  /** 初始种子 */
  START_SEEDS: { turnip: 6 } as Partial<Record<CropId, number>>,

  /** 单次农活的体力 / 时间消耗 */
  COST: {
    till: { stamina: 4, time: 10 },
    plant: { stamina: 3, time: 10 },
    water: { stamina: 2, time: 10 },
    harvest: { stamina: 5, time: 15 }
  },

  /** 品质 → 售价倍率，索引 = 星级 - 1 */
  QUALITY_MULT: [0.7, 0.85, 1.0, 1.25, 1.55, 1.9],

  /** 连击里程碑：达到时回复体力 */
  COMBO_HEAL_AT: [5, 10, 20, 40],
  COMBO_HEAL: 2,

  /** 打字时限：基础 + 每字符 */
  TIME_BASE: 1250,
  TIME_PER_CHAR: 430,

  // 工具升级数值已统一到 tools.ts 的 TIERS_RAW / tierInfo()（B1：删除此处重复且与 tools.ts 矛盾的表）

  /** 晕倒时的医药费比例 */
  FAINT_FEE_RATE: 0.2,

  /** 雨天概率 */
  RAIN_CHANCE: 0.25,

  SAVE_KEY: 'typing-farm-save-v1'
};

export const STAR = ['☆', '★'];

export function stars(q: number): string {
  const n = Math.max(0, Math.min(5, Math.round(q)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}
/* ---------------- 本地化访问器 ---------------- */

/** 作物显示名：英文模式下用 en 字段 */
export function cropName(id: CropId): string {
  const c = CROPS[id];
  if (!c) return id;
  if (!isEn()) return c.zh;
  return c.en.replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

/** 种子显示名 */
export function cropSeedName(id: CropId): string {
  const c = CROPS[id];
  if (!c) return id;
  return isEn() ? cropName(id) + ' Seeds' : c.zh + (c.kind === 'flower' ? '花种' : '种子');
}