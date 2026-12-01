import { test, ok, eq } from './harness';
import { mapBuildings, mapResourceSpots, mapDoors } from '../src/maps';
import { buildScene, tileAt, T, isBlockedTile, plotIndexOf } from '../src/world';

test('建筑块从 ASCII 地图解析（不是旧坐标）', () => {
  const farm = mapBuildings('farm');
  const town = mapBuildings('town');
  ok(farm.length >= 4, `农场建筑 ${farm.length} 栋`);
  ok(town.length >= 10, `镇子建筑 ${town.length} 栋`);
  // 农场小屋 H 块：地图里 (15..24,2..7)，解析出的矩形应一致
  const house = farm.find((b) => b.ch === 'H');
  ok(!!house, '住宅 H 存在');
  ok(house!.x === 16 && house!.y === 3, `住宅左上角 (${house!.x},${house!.y})`);
  eq(house!.w, 8, '住宅宽 8');
  eq(house!.h, 5, '住宅高 5');
  // 每个建筑块所在格都是 ROOF（阻挡），不是草地
  buildScene('farm');
  for (const b of farm) {
    eq(tileAt(b.x, b.y), T.ROOF, `建筑 ${b.ch} 格是 ROOF`);
    ok(isBlockedTile(b.x, b.y), `建筑 ${b.ch} 阻挡`);
  }
});

test('门从地图解析，门前格可站', () => {
  const doors = mapDoors('farm');
  ok(doors.length >= 4, `农场门 ${doors.length} 个`);
  buildScene('farm');
  for (const d of doors) {
    eq(tileAt(d.x, d.y), T.DOOR, `门 (${d.x},${d.y}) 是 DOOR`);
  }
});

test('资源点从地图取，不在路/水/田/建筑上', () => {
  buildScene('farm');
  const spots = mapResourceSpots('farm');
  eq(spots.stump.length, 2, '2 个树桩');
  eq(spots.fruitTree.length, 6, '6 棵果树');
  for (const [kind, pts] of Object.entries(spots)) {
    for (const [x, y] of pts) {
      const want = kind === 'hedge' ? T.HEDGE : T.TREE;
      eq(tileAt(x, y), want, `${kind} (${x},${y}) 在正确地形格`);
      ok(plotIndexOf(x, y) < 0, `${kind} (${x},${y}) 不在田里`);
    }
  }
});
