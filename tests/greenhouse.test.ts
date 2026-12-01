import { test, ok, eq } from './harness';
import { buildScene, tileAt, T, isBlockedTile, GREENHOUSE_SLOTS, GREENHOUSE_PLOT_COUNT, sceneSize, FARM_DOORS, greenhousePlotIndexOf } from '../src/world';

test('B14：温室 24 个种植位，室内 25×15', () => {
  eq(GREENHOUSE_PLOT_COUNT, 24, '24 个种植位');
  const seen = new Set<string>();
  for (const s of GREENHOUSE_SLOTS) {
    const k = `${s.tx},${s.ty}`;
    ok(!seen.has(k), `${k} 不重复`);
    seen.add(k);
    eq(greenhousePlotIndexOf(s.tx, s.ty) >= 0, true, `${k} 可索引`);
  }
  buildScene('greenhouse');
  const { w, h } = sceneSize('greenhouse');
  eq(w, 25, '温室宽 25');
  eq(h, 15, '温室高 15');
  eq(tileAt(12, 14), T.DOOR, '温室门 (12,14)');
  ok(!isBlockedTile(12, 13), '落点可站');
});

test('B14：农场温室外壳与门', () => {
  buildScene('farm');
  eq(tileAt(FARM_DOORS.green.tx, FARM_DOORS.green.ty), T.DOOR, '温室门 (14,19) 可交互');
  // 外壳格是 ROOF（阻挡），门前 (15,28) 可站
  ok(isBlockedTile(13, 17), '温室墙阻挡');
  ok(!isBlockedTile(14, 20), '温室门前可站');
});
