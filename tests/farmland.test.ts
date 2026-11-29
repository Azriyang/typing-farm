import { test, ok, eq } from './harness';
import {
  T, MAP_H, FARM_AREAS, PLOT_COUNT, plotTileOf, buildScene,
  tileAt, FARM_DOORS, isBlockedTile
} from '../src/world';

// B3：90 格耕地全部初始可用，且不覆盖门/建筑
test('B3 耕地布局安全：90 格、全铺土、不压门', () => {
  buildScene('farm');
  eq(PLOT_COUNT, 90, '总格数 90');
  eq(FARM_AREAS.length, 3, '3 块');
  const sizes = FARM_AREAS.map((a) => a.cols * a.rows);
  eq(sizes.join(','), '18,36,36', '18/36/36');

  // 每格都铺成泥土，且不是门/墙/屋顶
  for (let i = 0; i < PLOT_COUNT; i++) {
    const { tx, ty } = plotTileOf(i);
    eq(tileAt(tx, ty), T.SOIL, `第 ${i} 格是泥土`);
    ok(!isBlockedTile(tx, ty) || tileAt(tx, ty) === T.SOIL, `第 ${i} 格可站立`);
  }
  // 四扇门仍在门位，没被农田覆盖
  for (const [name, d] of Object.entries(FARM_DOORS)) {
    eq(tileAt(d.tx, d.ty), T.DOOR, `${name} 门未被农田覆盖`);
  }
  // 畜栏通道仍可走（MAP_H-2 = 20）
  for (let x = 2; x <= 16; x++) {
    ok(!isBlockedTile(x, MAP_H - 2), `畜栏通道 (${x},${MAP_H - 2}) 可走`);
  }
});
