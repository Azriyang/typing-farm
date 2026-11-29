import { test, ok, eq } from './harness';
import {
  T, FARM_AREAS, PLOT_COUNT, plotTileOf, plotIndexOf, buildScene,
  tileAt, FARM_DOORS
} from '../src/world';

// B4：90 格耕地全部初始可用，坐标来自新 farm-40x30.txt 的 f 格
test('B4 耕地布局安全：90 格、全铺土、不压门', () => {
  buildScene('farm');
  eq(PLOT_COUNT, 90, '总格数 90');
  eq(FARM_AREAS.length, 3, '3 块');
  const sizes = FARM_AREAS.map((a) => a.cols * a.rows);
  eq(sizes.join(','), '18,36,36', '18/36/36');

  // 每格都铺成泥土，且往返换算一致
  const seen = new Set<string>();
  for (let i = 0; i < PLOT_COUNT; i++) {
    const { tx, ty } = plotTileOf(i);
    eq(tileAt(tx, ty), T.SOIL, `第 ${i} 格是泥土`);
    eq(plotIndexOf(tx, ty), i, `第 ${i} 格往返一致`);
    const key = `${tx},${ty}`;
    ok(!seen.has(key), `第 ${i} 格坐标不重复`);
    seen.add(key);
  }
  // 农场内四扇门未被农田覆盖（矿洞入口已迁到山林，不在农场）
  for (const name of ['house', 'coop', 'barn', 'green'] as const) {
    const d = FARM_DOORS[name];
    eq(tileAt(d.tx, d.ty), T.DOOR, `${name} 门未被农田覆盖`);
  }
});
