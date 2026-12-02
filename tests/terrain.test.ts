import { test, ok, eq } from './harness';
import {
  buildScene, tileAt, isBlockedTile, T, FARM_DOORS, sceneSize
} from '../src/world';

// B3：新地图的每扇门都站得住，门前一格可走
test('新地图门与门前格可站', () => {
  buildScene('farm');
  const farmDoors = [FARM_DOORS.house, FARM_DOORS.coop, FARM_DOORS.barn, FARM_DOORS.green, FARM_DOORS.mill];
  for (const d of farmDoors) {
    ok(tileAt(d.tx, d.ty) === T.DOOR, `farm 门 (${d.tx},${d.ty}) 仍是 DOOR`);
    ok(!isBlockedTile(d.tx, d.ty + 1), `farm 门前 (${d.tx},${d.ty + 1}) 可走`);
  }
  // 池塘沙滩可走
  let sand = 0;
  const farm = sceneSize('farm');
  for (let y = 0; y < farm.h; y++) for (let x = 0; x < farm.w; x++) {
    if (tileAt(x, y) === T.SAND) { sand++; ok(!isBlockedTile(x, y), '沙滩可走'); }
  }
  ok(sand > 0, '池塘周边生成了沙滩');
});

// 附录 D 11：全场景连通性（可走 = 可达、孤立 0）
test('场景连通：farm/town/forest/pasture 可走=可达、孤立 0', () => {
  // B10：农场北山口 +1；住宅缩到 8×5 → 754
  // 2026-12-02：镇子路中间的假风车门删除，667 → 668
  const expected: Record<string, number> = { farm: 754, town: 668, forest: 208, pasture: 229 };
  for (const id of ['farm', 'town', 'forest', 'pasture'] as const) {
    buildScene(id);
    const { w, h } = sceneSize(id);
    let walkable = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!isBlockedTile(x, y)) walkable++;
    eq(walkable, expected[id], `${id} 可走数`);

    let start: [number, number] | null = null;
    for (let y = 0; y < h && !start; y++) for (let x = 0; x < w; x++) {
      if (!isBlockedTile(x, y)) { start = [x, y]; break; }
    }
    ok(!!start, `${id} 有可走起点`);
    const seen = new Set<number>();
    const q: Array<[number, number]> = [start!];
    seen.add(start![1] * w + start![0]);
    while (q.length) {
      const [x, y] = q.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (seen.has(k) || isBlockedTile(nx, ny)) continue;
        seen.add(k);
        q.push([nx, ny]);
      }
    }
    eq(seen.size, walkable, `${id} 可达=可走`);
  }
});
