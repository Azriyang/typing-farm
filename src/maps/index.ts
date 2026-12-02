/* ============================================================
   maps/ — 地图数据源（docs/maps/*.txt → src/maps/data.ts 自动生成）
   ------------------------------------------------------------
   字符 → TileId 的映射集中在这里，禁止在 world.ts 里手写坐标数组。
   同一字符在不同场景含义不同（如 B：农场=鸡舍，森林=野莓），
   所以映射按场景区分。
   ============================================================ */

import { T } from '../world';
import type { SceneId } from '../types';
import type { TileId } from '../world';
import { FARM_MAP, TOWN_MAP, FOREST_MAP, PASTURE_MAP, WINDMILL_MAP } from './data';

export interface MapData {
  rows: string[];
  w: number;
  h: number;
}

/** B3 接入的三个场景；Phase 4 的草场/风车先导出备用 */
export const SCENE_MAP_TEXT: Record<string, string> = {
  farm: FARM_MAP,
  town: TOWN_MAP,
  forest: FOREST_MAP,
  pasture: PASTURE_MAP,
  windmill: WINDMILL_MAP
};

/** 解析一张 ASCII 地图：按行切分，校验每行等长 */
export function parseMap(raw: string): MapData {
  const rows = raw.split(/\r?\n/).filter((r) => r.length > 0);
  if (!rows.length) return { rows: [], w: 0, h: 0 };
  const w = rows[0].length;
  for (const r of rows) if (r.length !== w) throw new Error(`地图行宽不一致：${r.length} != ${w}`);
  return { rows, w, h: rows.length };
}

/** 建筑块（从 ASCII 地图同一字母的连续区域解析） */
export interface MapBuilding {
  ch: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 从 ASCII 地图里找出所有建筑块（同字母连通区域的外接矩形）。
 * B/C/M/P（农场）、E/F/G/I/K/R/V/X（镇子）等；门字母单独由门表处理。
 */
const BUILDING_CHARS: Record<string, Set<string>> = {
  farm: new Set(['H', 'B', 'C', 'M', 'P']),
  town: new Set(['E', 'F', 'G', 'I', 'K', 'R', 'V', 'X']),
  pasture: new Set(['S'])
};

export function mapBuildings(scene: string): MapBuilding[] {
  const raw = SCENE_MAP_TEXT[scene];
  if (!raw) return [];
  const map = parseMap(raw);
  const chars = BUILDING_CHARS[scene];
  if (!chars) return [];
  const seen = new Set<number>();
  const out: MapBuilding[] = [];
  const at = (x: number, y: number) => map.rows[y]?.[x] ?? '';
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const ch = at(x, y);
      if (!chars.has(ch) || seen.has(y * map.w + x)) continue;
      // flood fill 同字母连通块
      const stack: Array<[number, number]> = [[x, y]];
      let minX = x, maxX = x, minY = y, maxY = y;
      seen.add(y * map.w + x);
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
          const k = ny * map.w + nx;
          if (seen.has(k) || at(nx, ny) !== ch) continue;
          seen.add(k);
          stack.push([nx, ny]);
        }
      }
      out.push({ ch, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
    }
  }
  return out;
}

/**
 * 从 ASCII 地图提取可砍/可采资源点的格子坐标（按字符分类）。
 * 地形树 `t` 是边界林带，不做可砍节点；`s` 树桩、`A` 果树、`g` 花坛才是交互点。
 */
export function mapResourceSpots(scene: string): Record<string, Array<[number, number]>> {
  const raw = SCENE_MAP_TEXT[scene];
  if (!raw) return {};
  const map = parseMap(raw);
  const chars: Record<string, string[]> = {
    stump: ['s'], fruitTree: ['A'], hedge: ['g'], rock: ['R']
  };
  const out: Record<string, Array<[number, number]>> = {};
  for (const [kind, list] of Object.entries(chars)) {
    out[kind] = [];
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      if (list.includes(map.rows[y][x])) out[kind].push([x, y]);
    }
  }
  return out;
}

/** 从地图找出所有门字符的坐标（含所属建筑字母） */
export function mapDoors(scene: string): Array<{ ch: string; x: number; y: number }> {
  const raw = SCENE_MAP_TEXT[scene];
  if (!raw) return [];
  const map = parseMap(raw);
  const out: Array<{ ch: string; x: number; y: number }> = [];
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
    const ch = map.rows[y][x];
    if (isDoorChar(scene, ch)) out.push({ ch, x, y });
  }
  return out;
}

/** 装饰道具字符：路灯 / 信箱 / 出货箱 / 井 / 水槽 / 花坛 / 树桩 / 果树 */
export const PROP_CHARS = new Set(['l', 'm', 'o', 'W', 'w', 'g', 's', 'A', 'n', 'h', 'F', 'G', 'R']);

/** 某格上的原始字符（用于分辨同一种 TileId 下的不同道具） */
export function charAt(scene: string, x: number, y: number): string {
  const raw = SCENE_MAP_TEXT[scene];
  if (!raw) return '';
  const rows = raw.split(/\r?\n/).filter((r) => r.length > 0);
  return rows[y]?.[x] ?? '';
}

/** 字符 → TileId（按场景）。未列出的字符默认 GRASS（可走） */
export function charToTile(ch: string, scene: SceneId | string): TileId {
  // 通用地形（所有场景一致）
  switch (ch) {
    case ',': return T.GRASS;
    case '.': return T.PATH;
    case '=': return T.PATH;
    case '+': return T.HEDGE;   // 栅栏：可走数口径不含它（, . = _ > f 共 733 格）
    case '~': return T.WATER;
    case '_': return T.SAND;
    case 't': return T.TREE;
    case '>': return T.PATH;      // 南出口（可走）
    case '^': return T.PATH;      // 北门（可走）
    case 'f': return T.SOIL;      // 农田
    case 'u': return T.LADDER;    // 矿洞口
    case '%': case '#': return T.CLIFF; // 山壁：独立岩体 tile，与树区分
    case 'g': return T.HEDGE;     // 花坛：实体道具，可走数口径不含它
    case 'A': return T.TREE;      // 果树
    case 'l': case 'm': case 'o': case 'W': return T.HEDGE; // 装饰道具：实体阻挡（w 在草场是水槽，在农场是风车门）
    case 's': return T.TREE;      // 树桩（阻挡）
  }

  if (scene === 'farm') {
    switch (ch) {
      case 'H': return T.ROOF;             // 小屋墙体
      case 'D': case 'b': case 'c': case 'p': return T.DOOR;  // 住宅/鸡舍/牛棚/温室门
      case 'w': return T.DOOR;             // 风车门（2026-12-02：原先误归入"水槽"道具，导致风车进不去）
      case 'B': case 'C': case 'M': case 'P': return T.ROOF;
    }
  }
  if (scene === 'town') {
    switch (ch) {
      case 'E': case 'F': case 'G': case 'I': case 'K':
      case 'R': case 'V': case 'X': return T.ROOF;
      case 'Q': return T.HEDGE;  // 喷泉：阻挡（本体由 drawFountain 画在建筑层，不画灌木）
      case 'd': return T.DOOR;
      // 2026-12-02：删掉 `M` 入口。它原先落在镇子主路正中、周围没有建筑，
      // 渲染成一扇"浮空门"。风车入口改到农场东侧那栋的门 w (34,17)。
      case 'n': return T.HEDGE;   // 公告板：实体阻挡
    }
  }
  if (scene === 'forest') {
    switch (ch) {
      case 'B': case 'C': case 'U': return T.TREE; // 野莓/枯枝/蘑菇
    }
  }
  if (scene === 'pasture') {
    switch (ch) {
      case 'S': return T.ROOF;
      case 'd': return T.DOOR;
      case 'h': return T.HEDGE;
      case 'w': return T.HEDGE;  // 水槽：草场专属道具（农场里的 w 是风车门，见上）
      case 'F': return T.HEDGE;  // 野花丛：装饰阻挡（D5）
      case 'G': return T.TREE;
      case 'R': return T.TREE;   // 岩石：纯装饰，阻挡（D5）
    }
  }
  if (scene === 'windmill') {
    switch (ch) {
      case 'W': return T.WALL_IN;
      case 'D': return T.DOOR;
      case 'M': case 'H': case 'N': case 'S': case 'F': case 'B': return T.FLOOR;
    }
  }
  return T.GRASS;
}

/** 门字符（需要单独识别，用于场景切换落点） */
export const DOOR_CHARS = new Set(['D', 'b', 'c', 'p', 'd']);

/** 场景专属门字符：`w` 在农场是风车门，在草场是水槽 —— 不能混进全局表 */
export function isDoorChar(scene: string, ch: string): boolean {
  if (DOOR_CHARS.has(ch)) return true;
  return scene === 'farm' && ch === 'w';
}
