/* ============================================================
   facilities.ts — B13 可放置加工设施（2×2）
   ------------------------------------------------------------
   同一套放置校验：只在农场草地，门前 2 格可站，放置后全图仍连通。
   ============================================================ */

import type { Facility, FacilityKind } from './types';
import { SCENE_SIZE, TILE, T, isBlockedTile, tileAt } from './world';

export interface FacilityDef {
  kind: FacilityKind;
  zh: string;
  en: string;
  icon: string;
  /** 加工组（对应 craft.ts 的 group） */
  group: 'preserve' | 'dairy' | 'textile' | 'smelt';
  cost: number;
  material?: string;
  materialQty?: number;
}

export const FACILITY_DEFS: Record<FacilityKind, FacilityDef> = {
  workbench: { kind: 'workbench', zh: '工作台', en: 'Workbench', icon: '🪚', group: 'preserve', cost: 0 },
  cheeseVat: { kind: 'cheeseVat', zh: '奶酪锅', en: 'Cheese Vat', icon: '🧀', group: 'dairy', cost: 800, material: 'mat.wood', materialQty: 20 },
  spinningWheel: { kind: 'spinningWheel', zh: '纺车', en: 'Spinning Wheel', icon: '🧵', group: 'textile', cost: 1200, material: 'mat.wood', materialQty: 15 },
  furnace: { kind: 'furnace', zh: '熔炉', en: 'Furnace', icon: '🔥', group: 'smelt', cost: 2000, material: 'mat.stone', materialQty: 30 }
};

export const FACILITY_ORDER: FacilityKind[] = ['workbench', 'cheeseVat', 'spinningWheel', 'furnace'];

/** B13：2×2 设施是否可以放在农场 (tx,ty)（左上角） */
export function canPlaceFacility(tx: number, ty: number): boolean {
  const { w, h } = SCENE_SIZE.farm;
  if (tx < 2 || ty < 2 || tx + 2 > w - 2 || ty + 2 > h - 2) return false;
  // 四格都必须是草地
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const t = tileAt(tx + dx, ty + dy);
    if (t !== T.GRASS && t !== T.FLOWER) return false;
  }
  // 门前 2 格（下方）可站
  if (isBlockedTile(tx, ty + 2) || isBlockedTile(tx + 1, ty + 2)) return false;
  // 连通性预检：把 2×2 当阻挡跑 BFS，可走数必须 = 原数 - 4
  let before = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!isBlockedTile(x, y)) before++;
  const blocked = (x: number, y: number) => x >= tx && x < tx + 2 && y >= ty && y < ty + 2;
  let start: [number, number] | null = null;
  for (let y = 0; y < h && !start; y++) for (let x = 0; x < w; x++) {
    if (!blocked(x, y) && !isBlockedTile(x, y)) { start = [x, y]; break; }
  }
  if (!start) return false;
  const seen = new Set<number>();
  const q: Array<[number, number]> = [start];
  seen.add(start[1] * w + start[0]);
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const k = ny * w + nx;
      if (seen.has(k) || blocked(nx, ny) || isBlockedTile(nx, ny)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return seen.size === before - 4;
}

/** 设施中心（像素，用于渲染/交互） */
export function facilityCenter(f: Facility): { x: number; y: number } {
  return { x: (f.tx + 1) * TILE + TILE / 2, y: (f.ty + 1) * TILE + TILE / 2 };
}

/** 玩家面前格子是否落在这台设施的 2×2 范围（含前缘） */
export function facilityAt(facilities: Facility[], tx: number, ty: number): Facility | null {
  for (const f of facilities) {
    if (tx >= f.tx && tx < f.tx + 2 && ty >= f.ty && ty < f.ty + 2) return f;
  }
  return null;
}
