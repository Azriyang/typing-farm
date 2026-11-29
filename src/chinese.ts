/* ============================================================
   chinese.ts — 中文打字句子库
   ------------------------------------------------------------
   中文模式：看汉字、用输入法（IME）打出整句。
   句子按难度分 3 档（短/中/长），按农活场景分类，让题目和正在做的事有关联。
   纯文本内置，不涉及任何图片/音频素材，符合零素材原则。
   ============================================================ */

export type ChineseTier = 1 | 2 | 3;

export interface ChineseSentence {
  text: string;      // 要打出的汉字句子（不含标点，避免 IME 输入标点困难）
  hint: string;      // 显示在提示行的白话解释
  cat: ChineseCat;
  tier: ChineseTier;
}

export type ChineseCat = 'farm' | 'life' | 'story' | 'nature';

/* 短句（tier 1）：5~8 字，入门 */
const TIER1: ChineseSentence[] = [
  { text: '今天天气真好', hint: '一句日常问候', cat: 'life', tier: 1 },
  { text: '我去田里干活', hint: '去农田劳动', cat: 'farm', tier: 1 },
  { text: '种子发芽了', hint: '种子开始生长', cat: 'farm', tier: 1 },
  { text: '给花浇点水', hint: '给植物浇水', cat: 'farm', tier: 1 },
  { text: '鸡下了两个蛋', hint: '母鸡产蛋', cat: 'farm', tier: 1 },
  { text: '太阳升起来了', hint: '清晨', cat: 'nature', tier: 1 },
  { text: '风吹过麦田', hint: '田野的风', cat: 'nature', tier: 1 },
  { text: '爷爷留下的信', hint: '关于遗嘱的信', cat: 'story', tier: 1 },
  { text: '镇上真热闹', hint: '小镇很繁华', cat: 'life', tier: 1 },
  { text: '明天会下雨吗', hint: '询问天气', cat: 'life', tier: 1 }
];

/* 中句（tier 2）：9~14 字 */
const TIER2: ChineseSentence[] = [
  { text: '春天来了该播种了', hint: '春天播种', cat: 'farm', tier: 2 },
  { text: '我把菜地翻了一遍', hint: '翻整菜地', cat: 'farm', tier: 2 },
  { text: '这些萝卜可以卖了', hint: '收成出售', cat: 'farm', tier: 2 },
  { text: '牛棚里的草料够了', hint: '牲畜饲料', cat: 'farm', tier: 2 },
  { text: '傍晚的河边很凉快', hint: '河边的傍晚', cat: 'nature', tier: 2 },
  { text: '她把花种在院子边', hint: '种花的姑娘', cat: 'story', tier: 2 },
  { text: '爷爷说土地要好好待', hint: '爷爷的教诲', cat: 'story', tier: 2 },
  { text: '广场上大家在聊天', hint: '小镇广场', cat: 'life', tier: 2 },
  { text: '秋天的树叶变黄了', hint: '秋天的景色', cat: 'nature', tier: 2 },
  { text: '我把木头堆在屋后', hint: '堆放木材', cat: 'farm', tier: 2 }
];

/* 长句（tier 3）：15~22 字 */
const TIER3: ChineseSentence[] = [
  { text: '清晨的阳光照在刚翻好的泥土上', hint: '清晨的农田', cat: 'farm', tier: 3 },
  { text: '爷爷留下遗物藏着小镇的秘密', hint: '主线剧情', cat: 'story', tier: 3 },
  { text: '小河的水位最近好像变低了', hint: '河流的异常', cat: 'story', tier: 3 },
  { text: '村民们正在为丰收祭做准备', hint: '节日筹备', cat: 'life', tier: 3 },
  { text: '冬天的雪把整个田野都盖住了', hint: '雪后的田野', cat: 'nature', tier: 3 },
  { text: '我把今天的收成拿到集市上卖', hint: '赶集卖货', cat: 'farm', tier: 3 },
  { text: '铁匠说这把锄头还能再用几年', hint: '工具与铁匠', cat: 'life', tier: 3 },
  { text: '花园里的花今年开得特别好', hint: '花园的收成', cat: 'nature', tier: 3 }
];

const ALL = [...TIER1, ...TIER2, ...TIER3];

/** 按难度档随机取一句；tier 越大句子越长 */
export function pickChineseSentence(tier: ChineseTier, seed: number): ChineseSentence {
  const pool = ALL.filter((s) => s.tier === tier);
  const list = pool.length ? pool : TIER1;
  return list[Math.abs(Math.floor(seed)) % list.length];
}

/** 农活场景倾向：给一个类别关键词，优先取该类的句子 */
export function pickChineseFor(cat: ChineseCat, tier: ChineseTier, seed: number): ChineseSentence {
  const pool = ALL.filter((s) => s.cat === cat && s.tier === tier);
  if (pool.length) return pool[Math.abs(Math.floor(seed)) % pool.length];
  return pickChineseSentence(tier, seed);
}

/** 中文句子的时限：每字给的时间比英文多（IME 输入更慢） */
export function chineseTimeLimit(len: number, base: number, perChar: number): number {
  return base + perChar * 2.2 * len;
}
