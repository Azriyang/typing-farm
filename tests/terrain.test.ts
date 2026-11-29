import { test, ok } from './harness';
import { buildScene, tileAt, isBlockedTile, T, FARM_DOORS, PENS, MAP_W, MAP_H } from '../src/world';

// 新地貌：池塘沙滩与河岸岩滩不能破坏可玩性
test('新地貌不封死门与畜栏通道', () => {
  buildScene('farm');

  // 门必须仍是门
  for (const [name, d] of Object.entries(FARM_DOORS)) {
    ok(tileAt(d.tx, d.ty) === T.DOOR, `${name} 门仍是 DOOR`);
  }
  // 畜栏通道 y=MAP_H-2 在 x2..16 保持可走（鸡舍牛棚唯一入口）
  for (let x = PENS.chicken.x0; x <= PENS.cow.x1; x++) {
    ok(!isBlockedTile(x, MAP_H - 2), `畜栏通道 (${x},${MAP_H - 2}) 可走`);
  }
  // 沙滩存在且可走
  let sand = 0;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (tileAt(x, y) === T.SAND) { sand++; ok(!isBlockedTile(x, y), '沙滩可走'); }
  }
  ok(sand > 0, '池塘周边生成了沙滩');
  // 岩滩存在且可走
  let rock = 0;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (tileAt(x, y) === T.ROCK) { rock++; ok(!isBlockedTile(x, y), '岩滩可走'); }
  }
  ok(rock > 0, '小镇河岸生成了岩滩');
});
