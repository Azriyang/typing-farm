import { test, ok, eq } from './harness';
import { mapDoors, charAt } from '../src/maps';
import { buildScene, tileAt, T, isBlockedTile, FARM_DOORS } from '../src/world';

/**
 * 2026-12-02 回归：镇子路中间曾有一个孤立的 `M`（风车入口），
 * 周围没有建筑，渲染成一扇"浮空门"。
 *
 * 现在的约定：
 *   ① 镇子地图不再有 `M` 入口；
 *   ② 风车入口在农场东侧那栋楼的门 `w` (34,17)；
 *   ③ 所有室外门字符都必须紧贴一栋建筑（门上方一格是 ROOF），否则就是浮空门。
 */

test('镇子地图没有孤立的风车入口 M', () => {
  const { w, h } = { w: 40, h: 30 };
  const stray: string[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (charAt('town', x, y) === 'M') stray.push(`(${x},${y})`);
  }
  eq(stray.length, 0, `镇子里的 M 入口应为 0，实际 ${stray.join(' ')}`);
});

test('风车门 w 是可交互的真门，且门前可站', () => {
  buildScene('farm');
  const d = FARM_DOORS.mill;
  eq(charAt('farm', d.tx, d.ty), 'w', `风车门字符 (${d.tx},${d.ty}) 是 w`);
  eq(tileAt(d.tx, d.ty), T.DOOR, '风车门是 DOOR 而不是水槽道具');
  ok(!isBlockedTile(d.tx, d.ty + 1), `风车门前 (${d.tx},${d.ty + 1}) 可走`);
});

test('所有室外门都贴着建筑，没有浮空门', () => {
  for (const scene of ['farm', 'town'] as const) {
    buildScene(scene);
    for (const door of mapDoors(scene)) {
      // 门的上方一格应当是建筑体（ROOF），否则说明门悬在空地上
      const above = tileAt(door.x, door.y - 1);
      eq(above, T.ROOF, `${scene} 门 (${door.x},${door.y}) 上方是建筑体（实际 ${above}）`);
    }
  }
});
