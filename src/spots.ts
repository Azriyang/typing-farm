/* ============================================================
   spots.ts — B6 室内功能位（站格 + 朝向 + 触发 + 打字 + 产出）
   ------------------------------------------------------------
   已排功能位：住宅 6 / 杂货 5 / 学校 4 / 教堂 3 = 18。
   坐标按 B5 的 25×15 家具表对齐：站格可站 + 正前方是家具。
   ============================================================ */

import type { SceneId } from './types';

export interface Spot {
  /** 站格 */
  tx: number;
  ty: number;
  /** 面朝方向 */
  dir: 'up' | 'down' | 'left' | 'right';
  /** 功能 id（触发后 game.ts 派发） */
  action: string;
  /** 中文名 */
  zh: string;
  /** 是否每日一次 */
  daily: boolean;
}

export const ROOM_SPOTS: Record<string, Spot[]> = {
  house: [
    { tx: 6, ty: 3, dir: 'left', action: 'sleep', zh: '床', daily: false },
    { tx: 4, ty: 11, dir: 'left', action: 'storage', zh: '仓库', daily: false },
    { tx: 20, ty: 4, dir: 'up', action: 'fridge', zh: '冰箱', daily: false },
    { tx: 20, ty: 4, dir: 'up', action: 'stove', zh: '灶', daily: false },
    { tx: 16, ty: 6, dir: 'up', action: 'recipe', zh: '料理台', daily: false },
    { tx: 15, ty: 7, dir: 'down', action: 'table', zh: '餐桌', daily: false }
  ],
  store: [
    { tx: 4, ty: 3, dir: 'up', action: 'shelfA', zh: '货架 A·种子', daily: false },
    { tx: 12, ty: 3, dir: 'up', action: 'shelfB', zh: '货架 B·工具材料', daily: false },
    { tx: 16, ty: 3, dir: 'up', action: 'shelfC', zh: '货架 C·食材', daily: false },
    { tx: 20, ty: 3, dir: 'up', action: 'shelfD', zh: '货架 D·家具', daily: false },
    { tx: 5, ty: 9, dir: 'up', action: 'counter', zh: '柜台', daily: false }
  ],
  school: [
    { tx: 3, ty: 7, dir: 'up', action: 'class', zh: '上课', daily: true },
    { tx: 7, ty: 3, dir: 'up', action: 'blackboard', zh: '黑板', daily: false },
    { tx: 16, ty: 4, dir: 'up', action: 'podium', zh: '讲台', daily: false },
    { tx: 22, ty: 11, dir: 'left', action: 'bookshelf', zh: '书架', daily: false }
  ],
  greenhouse: [
    { tx: 16, ty: 5, dir: 'up', action: 'nursery', zh: '育苗台', daily: false },
    { tx: 21, ty: 5, dir: 'up', action: 'waterTank', zh: '水槽', daily: false },
    { tx: 15, ty: 8, dir: 'up', action: 'fertilizer', zh: '肥料箱', daily: false },
    { tx: 18, ty: 8, dir: 'up', action: 'toolRack', zh: '工具架', daily: false }
  ],
  mill: [
    { tx: 12, ty: 3, dir: 'up', action: 'millLoad', zh: '上料·磨面粉', daily: false },
    { tx: 12, ty: 8, dir: 'up', action: 'millTake', zh: '取粉', daily: false },
    { tx: 10, ty: 12, dir: 'up', action: 'windGauge', zh: '风力牌', daily: false }
  ],
  church: [
    { tx: 12, ty: 4, dir: 'up', action: 'pray', zh: '祭坛·祈祷', daily: true },
    { tx: 13, ty: 4, dir: 'up', action: 'wedding', zh: '祭坛·婚礼', daily: false },
    { tx: 5, ty: 7, dir: 'up', action: 'pew', zh: '长椅', daily: false },
    { tx: 19, ty: 7, dir: 'up', action: 'aisle', zh: '侧廊', daily: false }
  ]
};

/** 玩家站在 (tx,ty) 朝 dir 是否命中某功能位 */
export function spotAt(scene: SceneId, tx: number, ty: number, dir: string): Spot | null {
  for (const s of ROOM_SPOTS[scene] ?? []) {
    if (s.tx === tx && s.ty === ty && s.dir === dir) return s;
  }
  return null;
}

/** 功能位正前方的家具格坐标 */
export function spotFurnitureTile(s: Spot): { tx: number; ty: number } {
  return {
    tx: s.tx + (s.dir === 'left' ? -1 : s.dir === 'right' ? 1 : 0),
    ty: s.ty + (s.dir === 'up' ? -1 : s.dir === 'down' ? 1 : 0)
  };
}

/** 当日已用过的功能位（scene + spot tx,ty → 天数） */
export type SpotUse = Record<string, number>;
export function spotKey(scene: SceneId, s: Spot): string {
  return `${scene}:${s.tx},${s.ty}`;
}
