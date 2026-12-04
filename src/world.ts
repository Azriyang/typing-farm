/* ============================================================
   world.ts — 地图、地形、碰撞、交互目标
   ============================================================ */

import type { Dir, Player, SceneId } from './types';
import { SCENE_MAP_TEXT, parseMap, charToTile } from './maps';
import { genFloor, MINE_W, MINE_H, MW, MUP, MDOWN } from './minegen';

/* 格子边长。原来是 48，缩到 38(≈4/5)：一屏能看到更多地块，人物相对格子更大。
   注意：改这里等于改整个世界坐标的尺度，凡是与格子相关的偏移都必须用 TILE 计算，
   不能写死像素值。 */
export const TILE = 38;
export const MAP_W = 70;
export const MAP_H = 22;
export const VIEW_W = 960;
export const VIEW_H = 600;

/** 小镇从这一列开始（左侧是农场） */
export const TOWN_X = 33;

export const T = {
  GRASS: 0,
  PATH: 1,
  WATER: 2,
  SOIL: 3,
  WALL: 4,
  ROOF: 5,
  DOOR: 6,
  TREE: 7,
  FLOWER: 8,
  /* ---- 室内 ---- */
  /** 木地板 */
  FLOOR: 9,
  /** 石地板（棚舍） */
  FLOOR_STONE: 10,
  /** 室内墙 */
  WALL_IN: 11,
  /** 矿洞岩壁 */
  MINE_WALL: 12,
  /** 矿洞地面 */
  MINE_FLOOR: 13,
  /** 梯子（上下楼） */
  LADDER: 14,
  /** 茂密的边界灌木带：连续实体，不是一丛丛的树 */
  HEDGE: 15,
  /** 沙滩：池塘/海岸边的浅色地面，可走 */
  SAND: 16,
  /** 岩石滩：河岸的碎石地，可走 */
  ROCK: 17,
  /** 山壁：地图北侧/边界的岩体（阻挡），与树区分，让山口一眼可见 */
  CLIFF: 18
} as const;

export type TileId = (typeof T)[keyof typeof T];

/* ---------------- 室内家具 ---------------- */

export type FurnitureKind = 'bed' | 'shelf' | 'table' | 'trough' | 'nest' | 'hay' | 'rug' | 'bench' | 'stove' | 'chest'
  | 'counter' | 'barrel' | 'forge' | 'anvil' | 'blackboard';

export interface Furniture {
  kind: FurnitureKind;
  tx: number;
  ty: number;
  w: number;
  h: number;
  scene: IndoorScene;
}

/**
 * B5：25×15 室内家具表。坐标按 R2 规则从 26 宽布局机械转换：
 * 后墙 y=0..1 / 地板 y=2..13 / 前墙 y=14 / 侧墙 x=0..1 与 x=23..24，门 (12,14)。
 * 家具全部贴墙摆放，不压 (12,13)/(12,14)，房间连通性由 tests/rooms.test.ts 保证。
 */
export const FURNITURE: Furniture[] = [
  // 住宅·主角小屋（木）
  { kind: 'bed', tx: 2, ty: 2, w: 4, h: 3, scene: 'house' },
  { kind: 'shelf', tx: 2, ty: 11, w: 2, h: 1, scene: 'house' },
  { kind: 'stove', tx: 19, ty: 2, w: 3, h: 2, scene: 'house' },
  { kind: 'table', tx: 14, ty: 8, w: 3, h: 2, scene: 'house' },
  { kind: 'chest', tx: 19, ty: 11, w: 2, h: 1, scene: 'house' },
  { kind: 'bench', tx: 16, ty: 5, w: 2, h: 1, scene: 'house' },
  { kind: 'rug', tx: 8, ty: 7, w: 4, h: 3, scene: 'house' },

  // 酒馆（木）
  { kind: 'counter', tx: 3, ty: 3, w: 10, h: 1, scene: 'tavern' },
  { kind: 'barrel', tx: 17, ty: 2, w: 2, h: 2, scene: 'tavern' },
  { kind: 'barrel', tx: 20, ty: 2, w: 2, h: 2, scene: 'tavern' },
  { kind: 'table', tx: 4, ty: 7, w: 2, h: 2, scene: 'tavern' },
  { kind: 'table', tx: 9, ty: 7, w: 2, h: 2, scene: 'tavern' },
  { kind: 'table', tx: 15, ty: 7, w: 2, h: 2, scene: 'tavern' },
  { kind: 'stove', tx: 20, ty: 7, w: 2, h: 1, scene: 'tavern' },

  // 铁匠铺（石）
  { kind: 'forge', tx: 2, ty: 2, w: 3, h: 3, scene: 'smith' },
  { kind: 'anvil', tx: 7, ty: 2, w: 3, h: 2, scene: 'smith' },
  { kind: 'table', tx: 11, ty: 2, w: 4, h: 2, scene: 'smith' },
  { kind: 'barrel', tx: 18, ty: 2, w: 2, h: 2, scene: 'smith' },
  { kind: 'shelf', tx: 2, ty: 11, w: 3, h: 1, scene: 'smith' },
  { kind: 'chest', tx: 19, ty: 11, w: 2, h: 1, scene: 'smith' },

  // 诊所（木）
  { kind: 'bed', tx: 2, ty: 2, w: 4, h: 3, scene: 'clinic' },
  { kind: 'bed', tx: 2, ty: 7, w: 4, h: 3, scene: 'clinic' },
  { kind: 'shelf', tx: 19, ty: 2, w: 3, h: 1, scene: 'clinic' },
  { kind: 'table', tx: 10, ty: 5, w: 4, h: 2, scene: 'clinic' },
  { kind: 'bench', tx: 16, ty: 10, w: 1, h: 1, scene: 'clinic' },
  { kind: 'bench', tx: 19, ty: 10, w: 1, h: 1, scene: 'clinic' },

  // 学堂（木）
  { kind: 'blackboard', tx: 3, ty: 2, w: 10, h: 1, scene: 'school' },
  { kind: 'table', tx: 15, ty: 2, w: 4, h: 2, scene: 'school' },
  { kind: 'table', tx: 3, ty: 6, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 6, ty: 6, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 9, ty: 6, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 12, ty: 6, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 15, ty: 6, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 3, ty: 9, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 6, ty: 9, w: 2, h: 1, scene: 'school' },
  { kind: 'table', tx: 9, ty: 9, w: 2, h: 1, scene: 'school' },
  { kind: 'shelf', tx: 20, ty: 11, w: 2, h: 1, scene: 'school' },

  // 杂货店（木）：4 组货架 + 柜台 + 货箱
  { kind: 'shelf', tx: 2, ty: 2, w: 6, h: 1, scene: 'store' },
  { kind: 'shelf', tx: 10, ty: 2, w: 4, h: 1, scene: 'store' },
  { kind: 'shelf', tx: 15, ty: 2, w: 4, h: 1, scene: 'store' },
  { kind: 'shelf', tx: 20, ty: 2, w: 3, h: 1, scene: 'store' },
  { kind: 'counter', tx: 4, ty: 8, w: 12, h: 1, scene: 'store' },
  { kind: 'chest', tx: 2, ty: 11, w: 2, h: 2, scene: 'store' },
  { kind: 'chest', tx: 19, ty: 11, w: 2, h: 2, scene: 'store' },

  // 教堂（石）：祭坛 + 长椅 + 侧廊
  { kind: 'table', tx: 10, ty: 2, w: 5, h: 2, scene: 'church' },
  { kind: 'bench', tx: 3, ty: 6, w: 7, h: 1, scene: 'church' },
  { kind: 'bench', tx: 15, ty: 6, w: 7, h: 1, scene: 'church' },
  { kind: 'bench', tx: 3, ty: 9, w: 7, h: 1, scene: 'church' },
  { kind: 'bench', tx: 15, ty: 9, w: 7, h: 1, scene: 'church' },
  { kind: 'shelf', tx: 19, ty: 2, w: 3, h: 1, scene: 'church' },

  // 鸡舍（夯土）
  { kind: 'nest', tx: 2, ty: 2, w: 4, h: 2, scene: 'coop' },
  { kind: 'trough', tx: 14, ty: 2, w: 7, h: 1, scene: 'coop' },
  { kind: 'nest', tx: 2, ty: 9, w: 3, h: 1, scene: 'coop' },
  { kind: 'nest', tx: 7, ty: 9, w: 3, h: 1, scene: 'coop' },
  { kind: 'hay', tx: 2, ty: 12, w: 2, h: 1, scene: 'coop' },

  // 牛棚（夯土）
  { kind: 'trough', tx: 2, ty: 2, w: 8, h: 1, scene: 'barn' },
  { kind: 'trough', tx: 14, ty: 2, w: 8, h: 1, scene: 'barn' },
  { kind: 'hay', tx: 2, ty: 11, w: 3, h: 2, scene: 'barn' },
  { kind: 'hay', tx: 19, ty: 11, w: 3, h: 2, scene: 'barn' },
  { kind: 'rug', tx: 8, ty: 7, w: 6, h: 3, scene: 'barn' },

  // 村长家（木）
  { kind: 'bed', tx: 2, ty: 2, w: 4, h: 3, scene: 'elder' },
  { kind: 'chest', tx: 8, ty: 2, w: 3, h: 1, scene: 'elder' },
  { kind: 'table', tx: 12, ty: 2, w: 5, h: 2, scene: 'elder' },
  { kind: 'shelf', tx: 19, ty: 2, w: 2, h: 3, scene: 'elder' },
  { kind: 'stove', tx: 2, ty: 8, w: 3, h: 2, scene: 'elder' },
  { kind: 'bench', tx: 16, ty: 8, w: 1, h: 1, scene: 'elder' },
  { kind: 'table', tx: 16, ty: 11, w: 3, h: 2, scene: 'elder' },

  // 民居 ×3（住宅简化版）
  ...(['house2', 'house3', 'house4'] as const).flatMap((s) => [
    { kind: 'bed' as const, tx: 2, ty: 2, w: 4, h: 3, scene: s },
    { kind: 'shelf' as const, tx: 2, ty: 11, w: 2, h: 1, scene: s },
    { kind: 'stove' as const, tx: 19, ty: 2, w: 3, h: 2, scene: s },
    { kind: 'table' as const, tx: 14, ty: 8, w: 3, h: 2, scene: s },
    { kind: 'chest' as const, tx: 19, ty: 11, w: 2, h: 1, scene: s }
  ]),

  // 温室：24 个槽只占 x3..17 / y6..10，右侧与上下原本全是空白地板，
  // 整间房看起来"又大又空"。这里沿墙补一排温室该有的东西：
  // 右侧种植台+花盆、上方水桶架、左下工具台、右下肥料堆。
  // 全部贴墙或不挡通道（主通道 x18..24 与 x1..2 保持通行）。
  { kind: 'table', tx: 19, ty: 4, w: 5, h: 1, scene: 'greenhouse' },   // 右侧长种植台
  { kind: 'barrel', tx: 19, ty: 6, w: 2, h: 2, scene: 'greenhouse' },  // 水桶
  { kind: 'barrel', tx: 22, ty: 6, w: 2, h: 2, scene: 'greenhouse' },  // 水桶
  { kind: 'table', tx: 19, ty: 9, w: 5, h: 1, scene: 'greenhouse' },   // 第二条种植台
  { kind: 'chest', tx: 19, ty: 11, w: 3, h: 1, scene: 'greenhouse' },  // 种子箱
  { kind: 'shelf', tx: 2, ty: 2, w: 4, h: 1, scene: 'greenhouse' },    // 上方靠墙工具架
  { kind: 'shelf', tx: 19, ty: 2, w: 3, h: 1, scene: 'greenhouse' },   // 上方靠墙工具架
  { kind: 'table', tx: 2, ty: 11, w: 3, h: 1, scene: 'greenhouse' },   // 左下工作台
  { kind: 'barrel', tx: 6, ty: 11, w: 2, h: 2, scene: 'greenhouse' }   // 左下堆料桶
];

export function furnitureAt(scene: SceneId, tx: number, ty: number): Furniture | null {
  for (const f of FURNITURE) {
    if (f.scene !== scene) continue;
    if (tx >= f.tx && tx < f.tx + f.w && ty >= f.ty && ty < f.ty + f.h) return f;
  }
  return null;
}

/** 哪种动物住哪个棚 */
export function sceneOfAnimal(kind: string): 'coop' | 'barn' {
  return kind === 'chicken' ? 'coop' : 'barn';
}

/**
 * 动物在室内的位置：按序号排在房间中部的空地上。
 * 室内场地小，不做游走，固定站位更整齐。
 */
export function indoorAnimalPos(scene: 'coop' | 'barn', index: number): { x: number; y: number } {
  const r = ROOMS[scene];
  const cols = 4;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const startX = r.x0 + 3;
  const startY = r.y0 + 4;
  return {
    x: (startX + col * 3) * TILE + TILE / 2,
    y: (startY + row * 3) * TILE + TILE / 2
  };
}

/**
 * 农场耕地：3 块共 90 格（18/36/36），全部初始可用（B4）。
 * B4 坐标来自 farm-40x30.txt 的 `f` 格：中间 6×3、左 6×6、右 6×6。
 */
export const FARM_AREAS = [
  { x: 13, y: 12, cols: 6, rows: 3 },  // 18 格（中上）
  { x: 5, y: 13, cols: 6, rows: 6 },   // 36 格（左）
  { x: 25, y: 13, cols: 6, rows: 6 }   // 36 格（右）
] as const;

/** 已废弃：耕地不再需要购买（保留导出避免旧代码报错） */
export const AREA_UNLOCK_COST = [0, 0, 0];

/** 兼容旧代码：第一块耕地 */
export const FARM = FARM_AREAS[0];

/**
 * 四种木材来源的分布。
 * 刻意按"离农场由近到远"排：树桩和灌木在近处（开局就能砍），
 * 大树放在外围（要走远、费体力，但一趟拉满）。
 */
/** 大树：4 下才倒，5~8 木材 */
export const BIG_TREE_SPOTS: Array<[number, number]> = [
  [12, 4], [19, 3], [26, 4], [29, 6], [19, 20]
];

/** 小树：2 下，2~3 木材 */
export const SAPLING_SPOTS: Array<[number, number]> = [
  [16, 6], [22, 6], [27, 6], [11, 4], [30, 8]
];

/** 灌木：1 下就倒，1 木材，但两天就长回来 */
export const SHRUB_SPOTS: Array<[number, number]> = [
  [14, 6], [17, 6], [24, 6], [9, 6], [20, 4], [28, 5]
];

/** 老树桩：一次性，挖掉永久消失 */
export const STUMP_SPOTS: Array<[number, number]> = [
  [2, 4], [2, 12], [31, 14]
];

/** 兼容旧代码：所有树的坐标 */
export const TREE_SPOTS: Array<[number, number]> = [
  ...BIG_TREE_SPOTS, ...SAPLING_SPOTS, ...SHRUB_SPOTS, ...STUMP_SPOTS
];

/** 可开采的岩石（动态节点）；原 y8 的四块让位给进镇道路，移到镇西石堆 */
export const ROCK_SPOTS: Array<[number, number]> = [
  [19, 6], [20, 6], [30, 3], [31, 4], [19, 17], [20, 17], [26, 3], [2, 8]
];

/** 鸡舍 / 牛棚（实心，挡路） */
export const BUILDINGS = {
  coop: { x: 3, y: 18, w: 3, h: 2 },
  barn: { x: 8, y: 18, w: 4, h: 2 }
} as const;

/** 小镇建筑（实心，挡路）；kind 用于渲染配色与交互 */
export type TownBuildingKind = 'store' | 'house' | 'tavern' | 'smith' | 'clinic' | 'school' | 'tower';

export interface TownBuilding {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: TownBuildingKind;
  roof: string;
  /** 门在建筑内的相对位置（tile）；有 door 表示能进去 */
  door?: { dx: number; dy: number };
}

/** 北侧一条街 + 南侧民宅，中间是主街与广场。刻意错落：高度、宽度、退进都不齐 */
export const TOWN_BUILDINGS: TownBuilding[] = [
  // ── 广场北侧一圈：底边统一压在 y6，直接贴着广场北沿（y7）──
  { x: 34, y: 3, w: 4, h: 4, kind: 'store',  roof: '#4a8fbe', door: { dx: 1, dy: 3 } },
  { x: 39, y: 3, w: 3, h: 4, kind: 'tavern', roof: '#c9563f', door: { dx: 1, dy: 3 } },
  { x: 44, y: 3, w: 4, h: 4, kind: 'smith',  roof: '#8a8a8a', door: { dx: 1, dy: 3 } },
  { x: 49, y: 3, w: 5, h: 4, kind: 'school', roof: '#a9743f', door: { dx: 2, dy: 3 } },
  { x: 56, y: 3, w: 3, h: 4, kind: 'clinic', roof: '#e8e2d4', door: { dx: 1, dy: 3 } },
  { x: 60, y: 2, w: 3, h: 6, kind: 'tower',  roof: '#6b6b6b' },                          // 钟楼在广场东北角，不挡路

  // ── 南区民宅：朝向各不相同（东 / 北 / 西）──
  { x: 35, y: 10, w: 3, h: 3, kind: 'house', roof: '#c9743f' },
  { x: 35, y: 14, w: 3, h: 3, kind: 'house', roof: '#6fae4e' },
  { x: 39, y: 14, w: 3, h: 3, kind: 'house', roof: '#b06a8f' },
  { x: 48, y: 14, w: 3, h: 3, kind: 'house', roof: '#c9a23f' },   // 紧贴广场南沿
  { x: 52, y: 14, w: 4, h: 3, kind: 'house', roof: '#7a8fb0' },
  { x: 57, y: 14, w: 3, h: 3, kind: 'house', roof: '#9a7a5a' }
];

/** 广场（路网枢纽）：主街从西撞进来，东街从东沿出去 */
export const TOWN_PLAZA = { x: 46, y: 7, w: 9, h: 7 };

/** 广场喷泉（地标，挡路） */
export const TOWN_FOUNTAIN = { x: 49, y: 9, w: 3, h: 3 };

/** 水井（南巷西侧，装饰 + 可打水） */
export const TOWN_WELL = { x: 39, y: 10, w: 2, h: 2 };

/** 小菜园（南巷东侧，镇民自己种的） */
export const TOWN_GARDEN = { x: 44, y: 15, w: 3, h: 2 };

/** 东侧树林范围（镇子自然的东边界） */
export const TOWN_FOREST = { x: 63, y: 2, w: 5, h: 16 };

/** 南巷：从主街末段插到南区 */
export const TOWN_ALLEY = { x: 43, y0: 9, y1: 17 };

/** 村民游走 / 玩家可行走的小镇开放区 */
export const TOWN_OPEN = { x0: 33, y0: 6, x1: 67, y1: 13 };

/** 是否落在小镇区域（排除杂草等） */
export function inTownArea(tx: number): boolean {
  return tx >= TOWN_X - 2;
}

/** 围栏活动区（可走入，动物在其中游走） */
export const PENS = {
  chicken: { x0: 2, y0: 18, x1: 7, y1: 20 },
  cow: { x0: 8, y0: 18, x1: 16, y1: 20 }
} as const;

/** 是否落在畜栏 / 棚舍区域（用于排除杂草生成等） */
export function inAnimalArea(tx: number, ty: number): boolean {
  for (const p of Object.values(PENS)) {
    if (tx >= p.x0 && tx <= p.x1 && ty >= p.y0 && ty <= p.y1) return true;
  }
  for (const b of Object.values(BUILDINGS)) {
    if (tx >= b.x && tx < b.x + b.w && ty >= b.y && ty < b.y + b.h) return true;
  }
  return false;
}

export type ObjectKind = 'bin' | 'order' | 'store' | 'board' | 'well' | 'mailbox'
  | 'hayRack' | 'flowerSpot' | 'mushroomSpot' | 'trough' | 'gate';

export interface WorldObject {
  kind: ObjectKind;
  tx: number;
  ty: number;
  label: string;
}

/**
 * 可交互道具（坐标来自 docs/maps/farm-40x30.txt 的字符）。
 * 路灯 l / 花坛 g / 栅栏 + 是纯装饰，不进这张表。
 */
/** 草场道具（坐标来自 pasture-24x18.txt）：草料架可补饲料、野花/蘑菇可采集、水槽纯装饰 */
export const PASTURE_PROPS: WorldObject[] = [
  { kind: 'hayRack', tx: 9, ty: 7, label: '草料架' },
  { kind: 'hayRack', tx: 9, ty: 8, label: '草料架' },
  { kind: 'flowerSpot', tx: 3, ty: 13, label: '野花' },
  { kind: 'flowerSpot', tx: 20, ty: 12, label: '野花' },
  { kind: 'mushroomSpot', tx: 15, ty: 14, label: '蘑菇' },
  { kind: 'mushroomSpot', tx: 19, ty: 15, label: '蘑菇' },
  { kind: 'trough', tx: 5, ty: 4, label: '水槽' },
  { kind: 'trough', tx: 6, ty: 4, label: '水槽' },
  // 放牧区闸门：围栏下沿 x=7 的那个缺口（D5 设计稿 §2）。
  // 关着时阻挡（动物与玩家都出不去），按一次打开、再按一次关上。
  { kind: 'gate', tx: 7, ty: 9, label: '放牧区闸门' }
];

export const OBJECTS: WorldObject[] = [
  { kind: 'bin', tx: 13, ty: 7, label: '出货箱' },      // o：房子左侧草地，不占庭院通道
  { kind: 'order', tx: 12, ty: 9, label: '订购箱' },  // 庭院左端外侧草地（地图无 order 字符，由 drawObject 画）
  { kind: 'well', tx: 26, ty: 9, label: '水井' },        // W：庭院最右端
  { kind: 'mailbox', tx: 25, ty: 7, label: '信箱' }      // m：房子右侧草地
];

/**
 * 每个场景的地形尺寸（B2 纯重构：当前全部沿用旧 70×22，逐格行为不变；
 * B3 才会把 farm/town 改成 40×30、forest 改成 24×18）。
 */
/** B5：室内 25×15（一屋一屏，相机锁定）；mine 仍是旧 70×22，等 B11 改程序化 */
const INDOOR_SIZE = { w: 25, h: 15 };
export const SCENE_SIZE: Record<SceneId, { w: number; h: number }> = {
  // B3：新地图尺寸（来自 docs/maps/*.txt）
  farm: { w: 40, h: 30 },
  town: { w: 40, h: 30 },
  forest: { w: 24, h: 18 },
  pasture: { w: 24, h: 18 },
  mill: INDOOR_SIZE,
  house: INDOOR_SIZE,
  coop: INDOOR_SIZE,
  barn: INDOOR_SIZE,
  tavern: INDOOR_SIZE,
  smith: INDOOR_SIZE,
  clinic: INDOOR_SIZE,
  school: INDOOR_SIZE,
  store: INDOOR_SIZE,
  church: INDOOR_SIZE,
  elder: INDOOR_SIZE,
  house2: INDOOR_SIZE,
  house3: INDOOR_SIZE,
  house4: INDOOR_SIZE,
  greenhouse: INDOOR_SIZE,
  mine: { w: 32, h: 24 }   // B11：程序化矿洞固定 32×24
};

/** 取当前（或指定）场景尺寸 */
export function sceneSize(id: SceneId = scene): { w: number; h: number } {
  return SCENE_SIZE[id];
}

/** 每场景独立地形数组（B2：为 B3 的多尺寸铺路；当前各场景仍是 70×22） */
const terrains: Partial<Record<SceneId, Uint8Array>> = {};
function terrainOf(id: SceneId = scene): Uint8Array {
  let t = terrains[id];
  if (!t) {
    const { w, h } = SCENE_SIZE[id];
    t = new Uint8Array(w * h);
    terrains[id] = t;
  }
  return t;
}

/** 动态阻挡（树 / 岩石等节点）——按场景隔离，key 用全局唯一的 (场景序号,idx) */
const dynamicBlocked = new Set<string>();
const SCENE_ORDER: SceneId[] = Object.keys(SCENE_SIZE) as SceneId[];
function blockKey(id: SceneId, x: number, y: number): string {
  const { w } = SCENE_SIZE[id];
  return `${SCENE_ORDER.indexOf(id)}:${y * w + x}`;
}
function idx(x: number, y: number): number {
  return y * sceneSize().w + x;
}

export function tileAt(x: number, y: number): TileId {
  const { w, h } = sceneSize();
  if (x < 0 || y < 0 || x >= w || y >= h) return T.TREE;
  return terrainOf()[idx(x, y)] as TileId;
}

function set(x: number, y: number, t: TileId): void {
  const { w, h } = sceneSize();
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  terrainOf()[idx(x, y)] = t;
}

function setRect(x0: number, y0: number, w: number, h: number, t: TileId): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) set(x, y, t);
  }
}

/* ---------------- 场景 ---------------- */

/** 室内房间布局：地板范围 + 门位置（门在底边，用于出入） */
export interface Room {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  floor: TileId;
  door: { tx: number; ty: number };
  /** 进入后站的位置（门内侧一格） */
  spawn: { tx: number; ty: number; dir: Dir };
}

/* ---------------- 室内 ---------------- */

/** B5：可进入的室内场景（12 间）+ 温室/风车（B14/B15） */
export type IndoorScene = 'house' | 'coop' | 'barn' | 'tavern' | 'smith' | 'clinic' | 'school'
  | 'store' | 'church' | 'elder' | 'house2' | 'house3' | 'house4' | 'greenhouse' | 'mill';

/** 小镇店铺场景（进店时店主会出现在柜台后） */
export const SHOP_SCENES: IndoorScene[] = ['tavern', 'smith', 'clinic', 'school', 'store'];

export function isShopScene(id: string): boolean {
  return (SHOP_SCENES as string[]).includes(id);
}

/**
 * B5：12 间室内 + 温室/风车，统一 25×15：
 * 后墙 y=0..1 / 地板 y=2..13 / 前墙 y=14 / 侧墙 x=0..1、x=23..24；
 * 门 (12,14)，进门落点 (12,13)，朝向 up。
 *
 * 注意：房间铺满整张地图。墙上装饰（立面、侧墙、门框）是靠"画到地图外被裁掉"
 * 之外的**画布裁剪区域**处理的——见 render.ts 的 drawIndoorWalls，
 * 相机固定居中，所以地图外的部分本来就不该看见。
 */
function room(floor: TileId): Room {
  return { x0: 0, y0: 0, x1: 24, y1: 14, floor, door: { tx: 12, ty: 14 }, spawn: { tx: 12, ty: 13, dir: 'up' } };
}
export const ROOMS: Record<IndoorScene, Room> = {
  house: room(T.FLOOR),
  coop: room(T.FLOOR_STONE),
  barn: room(T.FLOOR_STONE),
  tavern: room(T.FLOOR),
  smith: room(T.FLOOR_STONE),
  clinic: room(T.FLOOR),
  school: room(T.FLOOR),
  store: room(T.FLOOR),
  church: room(T.FLOOR_STONE),
  elder: room(T.FLOOR),
  house2: room(T.FLOOR),
  house3: room(T.FLOOR),
  house4: room(T.FLOOR),
  greenhouse: room(T.FLOOR),
  mill: room(T.FLOOR_STONE)
};

/** 农场建筑门位置（B3：坐标来自 farm-40x30.txt；house/coop/barn 门内格，green 温室预留） */
export const FARM_DOORS: Record<'house' | 'coop' | 'barn' | 'green' | 'mill' | 'mine', { tx: number; ty: number }> = {
  house: { tx: 19, ty: 7 },
  coop: { tx: 7, ty: 5 },
  barn: { tx: 31, ty: 5 },
  green: { tx: 14, ty: 19 },
  // 风车在农场东侧 (33..36, 13..17)，门字符 w 在 (34,17)
  mill: { tx: 34, ty: 17 },
  // 矿洞入口已迁到山林北口 (13,1)(14,1)，农场不设入口（R9/R10）
  mine: { tx: 13, ty: 1 }
};

/** 场景出口：ASCII 地图上的 > / ^ 字符，走到该格并朝对应方向触发切换 */
export interface SceneExit {
  /** 站在出口格（可走）上朝向该方向交互即切换 */
  dir: Dir;
  to: 'farm' | 'town' | 'forest' | 'pasture';
  /** 切换后在目标场景的落点 */
  spawn: { tx: number; ty: number; dir: Dir };
}

/**
 * B3：场景切换表（唯一的出口事实源，坐标来自 docs/maps/*.txt）。
 *
 * 世界是一条南北直线（2026-12-02 拓扑修正）：
 *   草场 ↑ 农场 ↑ 镇子 ↑ 山林 ↑ 矿洞
 * 一路向南走就能从牧场走到矿洞，不需要绕路或回头。
 *
 * 落点规则：**永远落在目的地门内一格、背对门**，绝不落在出口格上。
 * 旧实现把落点直接放在目的地的出口格上，于是农场南门↓ 落在镇子
 * (19,29)——40×30 地图的最底行。玩家从农场往下走，却从镇子底部钻出来，
 * 而且脚下就是南出口格，再往下一动又弹回农场。镇子↔山林同样如此。
 */
export const SCENE_EXITS: Record<string, SceneExit[]> = {
  farm: [
    // 农场南门 (19,28)(20,28) ↓ → 镇子北门内一格 (19,1)，面朝镇内
    { dir: 'down', to: 'town', spawn: { tx: 19, ty: 1, dir: 'down' } },
    // B10：北面山口 (12,1) ↑ → 草场南口内一格 (11,16)，面朝草场内
    { dir: 'up', to: 'pasture', spawn: { tx: 11, ty: 16, dir: 'up' } }
  ],
  pasture: [
    // 草场南口 (11,17)(12,17) ↓ → 农场北山口内一格 (12,2)
    { dir: 'down', to: 'farm', spawn: { tx: 12, ty: 2, dir: 'down' } }
  ],
  town: [
    // 镇子北门 (19,0)(20,0) ↑ → 农场南门内一格 (19,27)，面朝农场内
    { dir: 'up', to: 'farm', spawn: { tx: 19, ty: 27, dir: 'up' } },
    // 镇子南门 (19,29)(20,29) ↓ → 山林北口内一格 (11,1)，面朝山林内
    { dir: 'down', to: 'forest', spawn: { tx: 11, ty: 1, dir: 'down' } }
  ],
  forest: [
    // 山林北口 (11,0)(12,0) ↑ → 镇子南门内一格 (19,28)，面朝镇内
    { dir: 'up', to: 'town', spawn: { tx: 19, ty: 28, dir: 'up' } }
  ]
};

/** B14：温室 24 个种植位（3 条槽 × 8 格），布局在 25×15 室内 */
export const GREENHOUSE_SLOTS: Array<{ tx: number; ty: number }> = (() => {
  const slots: Array<{ tx: number; ty: number }> = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 8; col++) slots.push({ tx: 3 + col * 2, ty: 6 + row * 2 });
  }
  return slots;
})();
export const GREENHOUSE_PLOT_COUNT = GREENHOUSE_SLOTS.length; // 24
/** B14：温室种植位索引（返回 -1 表示不在槽内） */
export function greenhousePlotIndexOf(tx: number, ty: number): number {
  return GREENHOUSE_SLOTS.findIndex((s) => s.tx === tx && s.ty === ty);
}

/* ---------------- 育苗台（D8 §3） ---------------- */

/** 育苗台一次最多育几株 */
export const NURSERY_CAPACITY = 3;
/** 育苗需要几天（游戏日） */
export const NURSERY_DAYS = 2;

/** 一条育苗记录 */
export interface Seedling {
  /** 种子物品 id（如 seed.turnip） */
  seed: string;
  /** 成熟时刻 = day*1440 + time */
  doneAt: number;
}

/** 能否再放一株（容量判断） */
export function canAddSeedling(list: Seedling[] | undefined): boolean {
  return (list?.length ?? 0) < NURSERY_CAPACITY;
}

/** 育苗完成时刻 */
export function seedlingDoneAt(nowAbs: number): number {
  return nowAbs + NURSERY_DAYS * 1440;
}

/** 已育好、可以直接拿去种的苗 */
export function readySeedlings(list: Seedling[] | undefined, nowAbs: number): Seedling[] {
  return (list ?? []).filter((s) => nowAbs >= s.doneAt);
}

/**
 * 播种时该作物有多少天的生长期要跳过（苗 = 1 天，但最短保留 1 天）。
 * 用于 `plot.stage`：用苗则 stage 从 (days-1) 起算，而不是 0。
 */
export function seedlingStageHeadStart(days: number): number {
  return Math.min(1, Math.max(0, days - 1));
}

/** B12：固定钓位（站格 + 朝向目标水面 + 钓位 id） */
export interface FishSpotDef {
  tx: number;
  ty: number;
  dir: Dir;
  id: 'north' | 'west' | 'south' | 'ice' | 'lake';
  spot: string;
}

export const FISH_SPOTS: FishSpotDef[] = [
  { tx: 7, ty: 22, dir: 'down', id: 'north', spot: '农场池塘北岸' },
  { tx: 3, ty: 25, dir: 'right', id: 'west', spot: '农场池塘西岸' },
  { tx: 7, ty: 28, dir: 'up', id: 'south', spot: '农场池塘南岸' },
  { tx: 8, ty: 10, dir: 'down', id: 'lake', spot: '地下湖钓位 A' },
  { tx: 4, ty: 13, dir: 'right', id: 'lake', spot: '地下湖钓位 B' },
  { tx: 8, ty: 17, dir: 'up', id: 'lake', spot: '地下湖钓位 C' }
];

/** 玩家站在 (tx,ty) 朝 dir 是否是合法钓位；冬季池塘钓位变冰洞（落点格正前方为冰） */
export function fishSpotAt(tx: number, ty: number, dir: Dir): FishSpotDef | null {
  for (const f of FISH_SPOTS) {
    if (f.tx === tx && f.ty === ty && f.dir === dir) return f;
  }
  return null;
}

/** 出口格坐标（用于 tile 高亮/交互判定） */
export const EXIT_TILES: Record<string, Array<{ tx: number; ty: number; dir: Dir }>> = {
  farm: [
    { tx: 19, ty: 28, dir: 'down' }, { tx: 20, ty: 28, dir: 'down' },
    { tx: 12, ty: 1, dir: 'up' }   // B10：北山口（站 (12,2) 朝上触发）
  ],
  pasture: [{ tx: 11, ty: 17, dir: 'down' }, { tx: 12, ty: 17, dir: 'down' }],
  // 2026-12-02 拓扑修正：镇子北门 → 农场，南门 → 山林
  town: [{ tx: 19, ty: 0, dir: 'up' }, { tx: 20, ty: 0, dir: 'up' }, { tx: 19, ty: 29, dir: 'down' }, { tx: 20, ty: 29, dir: 'down' }],
  // 山林已上下翻转：北口 (11,0)(12,0) 接镇子，南端 (13,16)(14,16) 是矿洞入口
  forest: [{ tx: 11, ty: 0, dir: 'up' }, { tx: 12, ty: 0, dir: 'up' }]
};

/* ---------------- 矿洞 ---------------- */

/** 矿洞总层数 */
export { MINE_FLOORS } from './minegen';

/** 当前所在矿洞层（1 起；不在矿洞里时为 0） */
let mineFloor = 0;
export function getMineFloor(): number {
  return mineFloor;
}
export function setMineFloor(n: number): void {
  mineFloor = n;
}

/** 矿洞房间范围（每层相同布局） */
export const MINE_ROOM = {
  x0: 17, y0: 5, x1: 32, y1: 17,
  /** 上行梯子（回上一层 / 回农场） */
  up: { tx: 19, ty: 7 },
  /** 下行梯子（下一层；最深层没有） */
  down: { tx: 30, ty: 15 },
  /** 进入时的落点 */
  spawn: { tx: 19, ty: 8, dir: 'down' as Dir }
};

/** B11：某层的矿脉配置（深度带 + 第 30 层地下湖水晶） */
export type OreKind = 'oreCopper' | 'oreIron' | 'oreGem' | 'oreCrystal';
export function mineOrePlan(floor: number): Array<{ kind: OreKind; count: number }> {
  if (floor >= 30) return [{ kind: 'oreCrystal', count: 5 }];
  const band = floor <= 6 ? 'oreCopper' : floor <= 14 ? 'oreIron' : floor <= 22 ? 'oreGem' : 'oreCrystal';
  const count = floor <= 6 ? 4 + (floor % 3) : floor <= 14 ? 5 + (floor % 3) : floor <= 22 ? 4 + (floor % 3) : 3 + (floor % 3);
  return [{ kind: band, count }];
}

/** 从室内出来时站在门外哪里（新地图的门都开在建筑下沿，落点在门下方一格） */
export function farmExitSpot(id: 'house' | 'coop' | 'barn' | 'green' | 'mill'): { tx: number; ty: number; dir: Dir } {
  const d = FARM_DOORS[id];
  return { tx: d.tx, ty: d.ty + 1, dir: 'down' };
}

/** B3：某格是否是场景出口格，返回对应出口方向（用于朝该方向交互切换场景） */
export function exitDirAt(tx: number, ty: number): Dir | null {
  for (const e of EXIT_TILES[scene] ?? []) {
    if (e.tx === tx && e.ty === ty) return e.dir;
  }
  return null;
}

/** B3：按 (当前场景, 出口方向) 查切换目标 */
export function exitTarget(dir: Dir): SceneExit | null {
  return (SCENE_EXITS[scene] ?? []).find((e) => e.dir === dir) ?? null;
}

let scene: SceneId = 'farm';
export function getScene(): SceneId {
  return scene;
}
export function isIndoor(s: SceneId = scene): boolean {
  return !['farm', 'town', 'forest', 'pasture'].includes(s);
}

/* ---------------- 地图生成 ---------------- */

/** 构建指定场景（会重填 terrain） */
export function buildScene(id: SceneId): void {
  scene = id;
  dynamicBlocked.clear();

  // B3/B10/B15：从 ASCII 地图铺设（数据文件是唯一事实源）
  const mapId = id === 'mill' ? 'windmill' : id;
  if (SCENE_MAP_TEXT[mapId]) {
    const raw = SCENE_MAP_TEXT[mapId];
    const map = parseMap(raw);
    const { w, h } = SCENE_SIZE[id];
    if (map.w !== w || map.h !== h) {
      throw new Error(`地图尺寸不符：${id} 数据 ${map.w}×${map.h}，声明 ${w}×${h}`);
    }
    const t = terrainOf();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        t[idx(x, y)] = charToTile(map.rows[y][x], mapId);
      }
    }
    // 旧地形生成函数保留但不再调用（施工单回滚要求，下个提交可删）
    return;
  }

  if (id === 'farm') { buildFarmTerrain(); return; }
  if (id === 'mine') { buildMineTerrain(); return; }

  // 室内：整张图先填墙，再挖出房间地板
  terrainOf().fill(T.WALL_IN);
  const r = ROOMS[id as IndoorScene];
  setRect(r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1, r.floor);
  // 门
  set(r.door.tx, r.door.ty, T.DOOR);
}

/** B11：矿洞地形来自程序化生成器（种子 = day + floor，由 game.ts 在进入前 seedMineDay 设置） */
function buildMineTerrain(): void {
  const f = genFloor(mineDay, mineFloor);
  currentMine = f;
  const t = terrainOf();
  for (let y = 0; y < MINE_H; y++) {
    for (let x = 0; x < MINE_W; x++) {
      const v = f.tiles[y * MINE_W + x];
      t[idx(x, y)] = v === MW ? T.MINE_WALL : v === MUP || v === MDOWN ? T.LADDER : T.MINE_FLOOR;
    }
  }
  // 运行时梯子/出生点从生成器读出，供 useLadder / 落点使用
  MINE_ROOM.up = f.up;
  MINE_ROOM.down = f.down;
  MINE_ROOM.spawn = { tx: f.up.tx, ty: f.up.ty + 1, dir: 'down' };
}

/** 设置当天种子（进矿洞前调用，buildScene('mine') 时读取） */
export function setMineDay(day: number): void { mineDay = day; }
let mineDay = 1;
let currentMine: ReturnType<typeof genFloor> | null = null;
/** 当前层的生成结果（矿点候选/梯子位置），供 makeMineNodes 使用 */
export function currentMineFloor(): ReturnType<typeof genFloor> | null { return currentMine; }

function buildFarmTerrain(): void {
  terrainOf().fill(T.GRASS);

  /** 确定性噪声：同一坐标永远同一值，保证底图可重绘 */
  const noise = (x: number, y: number): number => {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177) | 0;
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  };

  // 外圈树墙：**两圈全部填满**。
  // 之前第二圈用噪声散开（约 58%），结果看起来是一丛丛带缝的灌木，
  // 一眼就能看到缝。边界要"茂密到一看就走不过去"，所以不留洞。
  for (let x = 0; x < MAP_W; x++) {
    set(x, 0, T.HEDGE);
    set(x, 1, T.HEDGE);
    set(x, MAP_H - 1, T.HEDGE);
    // 倒数第二行：畜栏那一段留出地面。
    // 畜舍门在 y=19，玩家要站在 y=20 才能面对门；这一行如果也种满灌木，
    // 鸡舍和牛棚就永远进不去了（曾经就是这样被挡死的）。畜栏也用到这一行。
    const penStrip = x >= PENS.chicken.x0 && x <= PENS.cow.x1;
    if (!penStrip) set(x, MAP_H - 2, T.HEDGE);
  }
  for (let y = 0; y < MAP_H; y++) {
    set(0, y, T.HEDGE);
    set(1, y, T.HEDGE);
    set(MAP_W - 1, y, T.HEDGE);
    set(MAP_W - 2, y, T.HEDGE);
  }
  // 零散的树（农场外围）：密度压到很低，只当点缀，避免看起来像"有洞"
  for (let y = 2; y < MAP_H - 2; y++) {
    for (let x = 2; x < MAP_W - 2; x++) {
      if (x >= TOWN_X - 2) continue;             // 小镇区域留空
      if (noise(x * 3, y * 5) > 0.975) set(x, y, T.TREE);
    }
  }

  // 农场与小镇的分界树篱：只留主街一个口，其余**全部填满**
  for (let y = 2; y < MAP_H - 1; y++) {
    if (y === 7 || y === 8) continue;
    set(32, y, T.HEDGE);
  }

  // 池塘
  const pcx = 26, pcy = 19, prx = 3.6, pry = 1.9;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const dx = (x - pcx) / prx;
      const dy = (y - pcy) / pry;
      if (dx * dx + dy * dy <= 1) set(x, y, T.WATER);
      // 池塘外一圈沙滩（只覆盖草地，不碰门/路/建筑）
      else if (dx * dx + dy * dy <= 1.75 && tileAt(x, y) === T.GRASS) set(x, y, T.SAND);
    }
  }

  // 小屋 5x4（比镇上的 3x3 大一号，但用同一套形制）
  setRect(3, 2, 5, 3, T.ROOF);
  setRect(3, 5, 5, 1, T.WALL);
  set(5, 5, T.DOOR);

  // 鸡舍 / 牛棚 / 矿洞的门（让玩家能从外面走进去）
  set(FARM_DOORS.coop.tx, FARM_DOORS.coop.ty, T.DOOR);
  set(FARM_DOORS.barn.tx, FARM_DOORS.barn.ty, T.DOOR);
  set(FARM_DOORS.mine.tx, FARM_DOORS.mine.ty, T.DOOR);

  // 小路（农场）+ 向东延伸的进镇主街
  setRect(4, 7, 15, 1, T.PATH);
  for (let x = 4; x <= 18; x++) set(x, 8, T.PATH);
  set(5, 8, T.PATH);
  for (let x = 18; x < MAP_W; x++) { set(x, 7, T.PATH); set(x, 8, T.PATH); }

  // 农田：3 块 90 格全部初始铺好（B3 取消解锁）
  for (const a of FARM_AREAS) setRect(a.x, a.y, a.cols, a.rows, T.SOIL);

  // 小镇南边的河：横贯全镇，小渔在这儿钓鱼
  for (let x = 33; x < MAP_W - 1; x++) {
    set(x, 19, T.WATER);
    set(x, 20, T.WATER);
  }
  // 河岸（可走的石滩）：y18 靠河，保持 PATH 让人能沿河走；
  // 再往北一格 y17 铺岩滩，形成"碎石滩"地貌带。
  for (let x = 33; x < MAP_W - 1; x++) {
    if (tileAt(x, 18) === T.GRASS) set(x, 18, T.PATH);
    if (tileAt(x, 17) === T.GRASS) set(x, 17, T.ROCK);
  }

  // 小镇路网：主街 → 广场 → 东街，南巷插到民宅区
  setRect(33, 8, 13, 1, T.PATH);                  // 主街 x33-45
  setRect(TOWN_PLAZA.x, TOWN_PLAZA.y, TOWN_PLAZA.w, TOWN_PLAZA.h, T.PATH);  // 广场
  setRect(55, 8, 8, 1, T.PATH);                   // 东街 x55-62（x63 起是树林）
  for (let y = TOWN_ALLEY.y0; y <= TOWN_ALLEY.y1; y++) {
    if (tileAt(TOWN_ALLEY.x, y) === T.GRASS) set(TOWN_ALLEY.x, y, T.PATH);
  }

  // 东侧树林：镇子的自然东边界，填满（留一道稀疏的内缘做过渡）
  for (let y = TOWN_FOREST.y; y < TOWN_FOREST.y + TOWN_FOREST.h; y++) {
    for (let x = TOWN_FOREST.x; x < TOWN_FOREST.x + TOWN_FOREST.w; x++) {
      // 最内侧一列用噪声留点缺口，看起来像林子边缘而不是一堵墙
      const inner = x === TOWN_FOREST.x;
      if (inner && noise(x * 7, y * 11) < 0.35) continue;
      set(x, y, T.TREE);
    }
  }

  // 小菜园：镇民自己种的那块（踩实的土）
  setRect(TOWN_GARDEN.x, TOWN_GARDEN.y, TOWN_GARDEN.w, TOWN_GARDEN.h, T.SOIL);

  // 花丛（可走过）
  const flowers: Array<[number, number]> = [
    [7, 10], [8, 14], [6, 14], [16, 14], [17, 6], [6, 11], [9, 9],
    [33, 6], [63, 6], [33, 12], [64, 12], [36, 12], [58, 9], [45, 12]
  ];
  for (const [x, y] of flowers) if (tileAt(x, y) === T.GRASS) set(x, y, T.FLOWER);
}

/** 兼容旧调用：建农场 */
export function buildMap(): void {
  buildScene('farm');
}

/* ---------------- 碰撞 ---------------- */

/** B3：ASCII 地图已自带建筑/道具阻挡，旧 70×22 坐标表暂不生效（B4/B5 重摆后再启用） */
const LEGACY_FARM_BLOCKERS = false;

const BLOCKED: Record<number, boolean> = {
  [T.WATER]: true,
  [T.WALL]: true,
  [T.ROOF]: true,
  [T.DOOR]: true,
  [T.TREE]: true,
  [T.HEDGE]: true,
  [T.WALL_IN]: true,
  [T.MINE_WALL]: true,
  [T.LADDER]: true,
  [T.CLIFF]: true
};

export function setNodeBlock(tx: number, ty: number, blocked: boolean): void {
  const key = blockKey(scene, tx, ty);
  if (blocked) dynamicBlocked.add(key);
  else dynamicBlocked.delete(key);
}

/**
 * 指定场景的动态阻挡（不依赖模块内部的 `scene`）。
 * 用于"状态存在 GameState、但写入时机可能早于 buildScene"的情况，比如草场闸门。
 */
export function setSceneBlock(id: SceneId, tx: number, ty: number, blocked: boolean): void {
  const key = blockKey(id, tx, ty);
  if (blocked) dynamicBlocked.add(key);
  else dynamicBlocked.delete(key);
}

export function isBlockedTile(x: number, y: number): boolean {
  const { w, h } = sceneSize();
  if (x < 0 || y < 0 || x >= w || y >= h) return true;
  if (BLOCKED[tileAt(x, y)]) return true;
  if (dynamicBlocked.has(blockKey(scene, x, y))) return true;
  // 室内家具阻挡（地毯可走）
  const f = furnitureAt(scene, x, y);
  if (f && f.kind !== 'rug') return true;
  // B3：farm/town/forest 已从 ASCII 地图加载，建筑/道具已画进地形，
  // 旧的 70×22 坐标表（OBJECTS/BUILDINGS/TOWN_BUILDINGS/TOWN_FOUNTAIN）不可再叠加阻挡，
  // 否则会错误封死新地图的格子。这些坐标等 B4/B5 重摆后再按新地图启用。
  if (scene === 'farm' && LEGACY_FARM_BLOCKERS) {
    for (const o of OBJECTS) if (o.tx === x && o.ty === y) return true;
    for (const b of Object.values(BUILDINGS)) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return true;
    }
    for (const b of TOWN_BUILDINGS) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return true;
    }
    if (x >= TOWN_FOUNTAIN.x && x < TOWN_FOUNTAIN.x + TOWN_FOUNTAIN.w
      && y >= TOWN_FOUNTAIN.y && y < TOWN_FOUNTAIN.y + TOWN_FOUNTAIN.h) return true;
  }
  return false;
}

/** 以脚部为中心的碰撞盒 */
export function canStand(px: number, py: number): boolean {
  const hw = 12, hh = 9;
  const pts: Array<[number, number]> = [
    [px - hw, py - hh],
    [px + hw - 1, py - hh],
    [px - hw, py + 2],
    [px + hw - 1, py + 2]
  ];
  for (const [x, y] of pts) {
    if (isBlockedTile(Math.floor(x / TILE), Math.floor(y / TILE))) return false;
  }
  return true;
}

/* ---------------- 耕地 ---------------- */

/** 每个区域的地块数 */
export function areaSize(k: number): number {
  const a = FARM_AREAS[k];
  return a ? a.cols * a.rows : 0;
}

/** 全局地块索引 → 所属区域 */
export function plotAreaOf(index: number): number {
  let i = index;
  for (let k = 0; k < FARM_AREAS.length; k++) {
    const n = areaSize(k);
    if (i < n) return k;
    i -= n;
  }
  return 0;
}

/** 该区域是否已解锁（B3：90 格全部初始可用，恒为 true；保留签名兼容旧调用） */
export function areaUnlocked(_k: number, _farmUnlocked: number): boolean {
  return true;
}

export function isFarmTile(tx: number, ty: number): boolean {
  // 耕地只存在于农场场景
  if (scene !== 'farm') return false;
  for (const a of FARM_AREAS) {
    if (tx >= a.x && tx < a.x + a.cols && ty >= a.y && ty < a.y + a.rows) return true;
  }
  return false;
}

export function plotIndexOf(tx: number, ty: number): number {
  let offset = 0;
  for (const a of FARM_AREAS) {
    if (tx >= a.x && tx < a.x + a.cols && ty >= a.y && ty < a.y + a.rows) {
      return offset + (ty - a.y) * a.cols + (tx - a.x);
    }
    offset += a.cols * a.rows;
  }
  return -1;
}

export function plotTileOf(index: number): { tx: number; ty: number } {
  let i = index;
  for (const a of FARM_AREAS) {
    const n = a.cols * a.rows;
    if (i < n) {
      return { tx: a.x + (i % a.cols), ty: a.y + Math.floor(i / a.cols) };
    }
    i -= n;
  }
  const a = FARM_AREAS[0];
  return { tx: a.x, ty: a.y };
}

export const PLOT_COUNT = FARM_AREAS.reduce((n, a) => n + a.cols * a.rows, 0);

/** 把某块耕地铺成泥土（买地解锁时调用） */
export function unlockArea(k: number): void {
  const a = FARM_AREAS[k];
  if (!a) return;
  setRect(a.x, a.y, a.cols, a.rows, T.SOIL);
}

/* ---------------- 交互目标 ---------------- */

export interface Target {
  kind: 'plot' | 'object' | 'door' | 'shopdoor' | 'bed' | 'shelf' | 'ladder' | 'bench' | 'stove' | 'chest' | 'service';
  /** 服务类型（service 时有效） */
  service?: string;
  /** 小镇店铺类型（shopdoor 时有效） */
  shop?: TownBuildingKind;
  tx: number;
  ty: number;
  plotIndex: number;
  object?: WorldObject;
}

const DIR_VEC: Record<Dir, [number, number]> = {
  down: [0, 1],
  up: [0, -1],
  left: [-1, 0],
  right: [1, 0]
};

/** 玩家当前面朝的格子 */
export function facingTile(p: Player): { tx: number; ty: number } {
  const [dx, dy] = DIR_VEC[p.dir];
  const tx = Math.floor(p.x / TILE);
  const ty = Math.floor((p.y - 6) / TILE);
  return { tx: tx + dx, ty: ty + dy };
}

export function targetAt(tx: number, ty: number): Target | null {
  const t = tileAt(tx, ty);
  if (t === T.DOOR) return { kind: 'door', tx, ty, plotIndex: -1 };
  // 小镇建筑的门（不是 tile，靠建筑坐标判定）
  for (const b of TOWN_BUILDINGS) {
    if (b.door && tx === b.x + b.door.dx && ty === b.y + b.door.dy) {
      return { kind: 'shopdoor', tx, ty, plotIndex: -1, shop: b.kind };
    }
  }
  if (t === T.LADDER) return { kind: 'ladder', tx, ty, plotIndex: -1 };
  // B3：场景出口格（> / ^）——按朝向触发切换，用 door 目标统一走 useDoor
  if (exitDirAt(tx, ty)) return { kind: 'door', tx, ty, plotIndex: -1 };
  // 室内家具
  const f = furnitureAt(scene, tx, ty);
  if (f) {
    // 病床：诊所属「看病」，住宅属「睡觉」
    if (f.kind === 'bed') {
      if (scene === 'clinic') return { kind: 'service', tx, ty, plotIndex: -1, service: 'clinic' };
      return { kind: 'bed', tx, ty, plotIndex: -1 };
    }
    if (f.kind === 'shelf') return { kind: 'shelf', tx, ty, plotIndex: -1 };
    if (f.kind === 'bench') return { kind: 'bench', tx, ty, plotIndex: -1 };
    if (f.kind === 'stove') return { kind: 'stove', tx, ty, plotIndex: -1 };
    if (f.kind === 'chest') return { kind: 'chest', tx, ty, plotIndex: -1 };
    // 小镇店铺的服务点
    if (f.kind === 'counter') return { kind: 'service', tx, ty, plotIndex: -1, service: 'tavern' };
    if (f.kind === 'anvil') return { kind: 'service', tx, ty, plotIndex: -1, service: 'smith' };
    if (f.kind === 'blackboard') return { kind: 'service', tx, ty, plotIndex: -1, service: 'school' };
  }
  // 草场道具：草料架/野花/蘑菇可交互
  if (scene === 'pasture') {
    for (const o of PASTURE_PROPS) {
      if (o.tx === tx && o.ty === ty) return { kind: 'object', tx, ty, plotIndex: -1, object: o };
    }
  }
  // B14：温室种植位（24 格，映射成 plotIndex = 90 + slot）
  if (scene === 'greenhouse') {
    const gi = greenhousePlotIndexOf(tx, ty);
    if (gi >= 0) return { kind: 'plot', tx, ty, plotIndex: PLOT_COUNT + gi };
    return null;
  }

  // 农场专属：物件与耕地
  if (scene === 'farm') {
    for (const o of OBJECTS) {
      if (o.tx === tx && o.ty === ty) {
        return { kind: 'object', tx, ty, plotIndex: -1, object: o };
      }
    }
    const pi = plotIndexOf(tx, ty);
    if (pi >= 0) return { kind: 'plot', tx, ty, plotIndex: pi };
  }
  return null;
}

/** 该格子是否可以长杂草 / 放节点 */
export function isOpenGround(tx: number, ty: number): boolean {
  const t = tileAt(tx, ty);
  if (t !== T.GRASS && t !== T.FLOWER) return false;
  // 耕地（含尚未解锁的那块）不长杂草
  if (isFarmTile(tx, ty)) return false;
  for (const o of OBJECTS) if (o.tx === tx && o.ty === ty) return false;
  if (dynamicBlocked.has(blockKey(scene, tx, ty))) return false;
  return true;
}
