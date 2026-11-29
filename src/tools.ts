/* ============================================================
   tools.ts — 工具定义、等级、升级配方、资源节点
   ============================================================ */

import type { ToolId, NodeKind } from './types';
import type { WordCategory } from './words';
import { isEn, toolNameEn, actionNameEn, nodeNameEn, tierNameEn } from './i18n';

export type ToolTarget = 'soil' | 'crop' | 'tree' | 'rock' | 'weed' | 'water';

export interface ToolDef {
  id: ToolId;
  name: string;
  icon: string;
  target: ToolTarget;
  /** 0 表示初始拥有 */
  price: number;
  stamina: number;
  time: number;
  /** 打哪一类词 */
  wordCat: WordCategory;
  /** 基础难度档（0~6），收割/钓鱼另有按价值计算的档位 */
  band: number;
  /** 一次操作要连打几遍（斧头三连砍） */
  repeat: number;
  /** 时限额外系数（越小越紧） */
  timeScale: number;
  actionLabel: string;
  /** 图鉴里展示的代表词 */
  flavor: string;
}

const TOOLS_RAW: Record<ToolId, ToolDef> = {
  hoe: {
    id: 'hoe', name: '锄头', icon: '🔨', target: 'soil', price: 0,
    stamina: 4, time: 10, wordCat: 'farm', band: 1, repeat: 1, timeScale: 1,
    actionLabel: '开垦', flavor: 'furrow'
  },
  can: {
    id: 'can', name: '水壶', icon: '🚿', target: 'crop', price: 0,
    stamina: 2, time: 10, wordCat: 'farm', band: 0, repeat: 1, timeScale: 1,
    actionLabel: '浇水', flavor: 'sprinkle'
  },
  axe: {
    id: 'axe', name: '斧头', icon: '🪓', target: 'tree', price: 400,
    stamina: 6, time: 20, wordCat: 'chop', band: 3, repeat: 3, timeScale: 0.9,
    actionLabel: '砍树', flavor: 'cleave'
  },
  pick: {
    id: 'pick', name: '镐', icon: '⛏️', target: 'rock', price: 500,
    stamina: 7, time: 25, wordCat: 'mine', band: 4, repeat: 1, timeScale: 0.8,
    actionLabel: '挖石', flavor: 'excavate'
  },
  sickle: {
    id: 'sickle', name: '镰刀', icon: '🌾', target: 'weed', price: 200,
    stamina: 2, time: 5, wordCat: 'cut', band: 0, repeat: 3, timeScale: 0.7,
    actionLabel: '割草', flavor: 'swath'
  },
  rod: {
    id: 'rod', name: '钓竿', icon: '🎣', target: 'water', price: 350,
    stamina: 3, time: 30, wordCat: 'fish', band: 1, repeat: 1, timeScale: 1,
    actionLabel: '钓鱼', flavor: 'bobber'
  }
};

export const TOOL_ORDER: ToolId[] = ['hoe', 'can', 'axe', 'pick', 'sickle', 'rod'];

/** 咬钩后的反应窗口（毫秒），等级越高越宽容 */
export function biteWindow(tier: number): number {
  return 1200 + (tier - 1) * 250;
}

/** 等待咬钩的随机时长范围（毫秒） */
export const BITE_DELAY: [number, number] = [900, 3600];

/* ---------------- 等级 ---------------- */

export interface TierInfo {
  tier: number;
  name: string;
  cost: number;
  wood: number;
  stone: number;
  stamina: number;
  time: number;
  tolerance: number;
  desc: string;
}

/**
 * 英文模式下返回带英文名的副本，这样所有 `TOOLS[x].name` 的调用点
 * 都不用改。Proxy 只拦属性读取，Object.keys 等行为不受影响。
 */
export const TOOLS: Record<ToolId, ToolDef> = new Proxy(TOOLS_RAW, {
  get(target, prop) {
    const def = (target as Record<string, ToolDef>)[prop as string];
    if (!def || typeof def !== 'object') return def;
    if (!isEn()) return def;
    return {
      ...def,
      name: toolNameEn(def.id) ?? def.name,
      actionLabel: actionNameEn(def.actionLabel) ?? def.actionLabel
    };
  }
});


const TIERS_RAW: TierInfo[] = [
  { tier: 1, name: '铜', cost: 0, wood: 0, stone: 0, stamina: 1.0, time: 1.0, tolerance: 0, desc: '朴素但顺手' },
  { tier: 2, name: '银', cost: 600, wood: 8, stone: 0, stamina: 0.9, time: 1.0, tolerance: 1, desc: '打错一次不算失误' },
  { tier: 3, name: '金', cost: 1800, wood: 0, stone: 20, stamina: 0.85, time: 1.25, tolerance: 1, desc: '时限 +25%' },
  { tier: 4, name: '秘银', cost: 4200, wood: 30, stone: 30, stamina: 0.8, time: 1.25, tolerance: 2, desc: '容错 2 次 + 专属能力' }
];

export function tierInfo(tier: number): TierInfo {
  return TIERS[Math.max(0, Math.min(TIERS.length - 1, tier - 1))];
}

/* ---------------- 耐久 ---------------- */

/** 各等级的耐久上限：升级顺带更耐用 */
const TIER_DURABILITY = [100, 140, 180, 240];

export function toolMaxDurability(tier: number): number {
  return TIER_DURABILITY[Math.max(0, Math.min(TIER_DURABILITY.length - 1, tier - 1))];
}

/** 一次劳作消耗的耐久（秘银更省）；grids=实际处理格数，按格扣 */
export function wearPerUse(tier: number, grids = 1): number {
  const per = tier >= 4 ? 0.5 : 1;
  return per * Math.max(1, grids);
}

/**
 * 修理费用：等级越高越贵。
 * 刻意只要金币、不要材料——否则「修工具要石材 → 石材要镐挖 → 镐也坏了」会死锁。
 */
export function repairCost(tier: number): number {
  return tier * 60;
}

/** 耐久低于这个比例就提示「快坏了」 */
export const DURABILITY_WARN = 0.2;

export function durabilityRatio(durability: number, tier: number): number {
  const max = toolMaxDurability(tier);
  return max <= 0 ? 0 : Math.max(0, Math.min(1, durability / max));
}

/** 斧头/镐这类"敲石头"的升级偏石材 */
/**
 * 升级配方。
 * 银→金、金→秘银 需要矿洞产出（铜矿/铁矿/宝石），
 * 这样矿洞才有明确用途——否则它只是又一个能挖石头的地方。
 */
export interface UpgradeMat { wood: number; stone: number; copper: number; iron: number; gem: number; cost: number }

export function upgradeMaterial(tool: ToolId, tier: number): UpgradeMat {
  const t = tierInfo(tier);
  const base: UpgradeMat = { wood: 0, stone: 0, copper: 0, iron: 0, gem: 0, cost: t.cost };

  // 斧/镐不吃木材，只用石材
  if (tool === 'axe' || tool === 'pick') {
    if (tier === 2) return { ...base, stone: 10 };
    if (tier === 3) return { ...base, stone: 18, copper: 4 };
    return { ...base, stone: 26, copper: 6, iron: 4 };
  }

  if (tier === 2) return { ...base, wood: t.wood, stone: t.stone };
  if (tier === 3) return { ...base, wood: t.wood, stone: t.stone, copper: 4 };
  return { ...base, wood: t.wood, stone: t.stone, copper: 6, iron: 4, gem: 2 };
}

/**
 * 一次整地/浇水覆盖的格数（B2 四档）：
 * 铜 1×1=1 / 银 1×3=3 / 金 1×3=3 / 秘银 3×3=9。
 * 只对锄头与水壶有效；播种、收获不扩格。
 */
export function multiTarget(tool: ToolId, tier: number): number {
  if (tool !== 'hoe' && tool !== 'can') return 1;
  if (tier <= 1) return 1;
  if (tier <= 3) return 3;
  return 9;
}

/** 一次覆盖的形状（相对于朝向）：竖直 1×3 或方形 3×3 */
export function toolShape(tool: ToolId, tier: number): { w: number; h: number } {
  const n = multiTarget(tool, tier);
  if (n <= 1) return { w: 1, h: 1 };
  if (n === 3) return { w: 1, h: 3 };
  return { w: 3, h: 3 };
}

/** 一次操作造成的打击数 = 连打词数 */
export function hitCount(tool: ToolId): number {
  if (tool === 'axe') return 3;
  if (tool === 'sickle') return 3;
  return 1;
}

/** 秘银级掉落翻倍 */
export function dropMultiplier(tool: ToolId, tier: number): number {
  return tier >= 4 && (tool === 'pick' || tool === 'axe') ? 2 : 1;
}

/** 该工具一次操作的连打词数 */
export function repeatCount(tool: ToolId): number {
  return TOOLS[tool].repeat;
}

/* ---------------- 资源节点 ---------------- */

export interface NodeDef {
  kind: NodeKind;
  name: string;
  hp: number;
  drop: string;
  dropMin: number;
  dropMax: number;
  regrow: number;
  tool: ToolId;
}

const NODE_RAW: Record<NodeKind, NodeDef> = {
  /* 木材四档：越大的树越费体力，但每点体力换到的木材更多 */
  shrub:     { kind: 'shrub',     name: '灌木', hp: 1, drop: 'mat.wood', dropMin: 1, dropMax: 1, regrow: 2, tool: 'axe' },
  sapling:   { kind: 'sapling',   name: '小树', hp: 2, drop: 'mat.wood', dropMin: 2, dropMax: 3, regrow: 4, tool: 'axe' },
  tree:      { kind: 'tree',      name: '大树', hp: 4, drop: 'mat.wood', dropMin: 5, dropMax: 8, regrow: 7, tool: 'axe' },
  /* 老树桩：挖掉就没了，不会长回来 */
  stump:     { kind: 'stump',     name: '老树桩', hp: 2, drop: 'mat.wood', dropMin: 2, dropMax: 3, regrow: 0, tool: 'axe' },
  rock: { kind: 'rock', name: '岩石', hp: 2, drop: 'mat.stone', dropMin: 2, dropMax: 3, regrow: 5, tool: 'pick' },
  weed: { kind: 'weed', name: '杂草', hp: 1, drop: 'mat.fiber', dropMin: 1, dropMax: 2, regrow: 0, tool: 'sickle' },
  /* 矿洞：不重生，重新进洞才刷新 */
  oreCopper: { kind: 'oreCopper', name: '铜矿脉', hp: 2, drop: 'mat.copper', dropMin: 1, dropMax: 3, regrow: 0, tool: 'pick' },
  oreIron: { kind: 'oreIron', name: '铁矿脉', hp: 3, drop: 'mat.iron', dropMin: 1, dropMax: 2, regrow: 0, tool: 'pick' },
  oreGem: { kind: 'oreGem', name: '宝石矿脉', hp: 4, drop: 'mat.gem', dropMin: 1, dropMax: 2, regrow: 0, tool: 'pick' },
  oreCrystal: { kind: 'oreCrystal', name: '水晶矿脉', hp: 5, drop: 'mat.crystal', dropMin: 1, dropMax: 2, regrow: 0, tool: 'pick' }
};
/** 资源节点：名称本地化 */
export const NODE_DEFS: Record<NodeKind, NodeDef> =
  new Proxy(NODE_RAW, {
    get(target, prop) {
      const def = (target as Record<string, NodeDef>)[prop as string];
      if (!def || typeof def !== 'object') return def;
      if (!isEn()) return def;
      return { ...def, name: nodeNameEn(def.kind) ?? def.name };
    }
  });
/** 工具等级：名称本地化（放在文件末尾，避免引用尚未初始化的 TIERS_RAW） */
export const TIERS: TierInfo[] = new Proxy(TIERS_RAW, {
  get(target, prop) {
    const v = (target as unknown as Record<string, TierInfo>)[prop as string];
    if (!v || typeof v !== 'object') return v;
    if (!isEn()) return v;
    return { ...v, name: tierNameEn(v.name) ?? v.name };
  }
});