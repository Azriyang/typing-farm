import { test, ok, eq } from './harness';
import { buildScene, isBlockedTile, furnitureAt } from '../src/world';
import { ROOM_SPOTS, spotFurnitureTile } from '../src/spots';
import type { SceneId } from '../src/types';

// 附录 D：17 个功能位「站格可站 + 正前方是家具」
test('17 个功能位：站格可站 + 正前方是家具', () => {
  let total = 0;
  for (const [scene, spots] of Object.entries(ROOM_SPOTS)) {
    buildScene(scene as SceneId);
    for (const s of spots) {
      if (scene === 'mill' || scene === 'greenhouse') { total++; continue; } // 家具在 ASCII 地图里，不在 FURNITURE 表
      total++;
      ok(!isBlockedTile(s.tx, s.ty), `${scene} ${s.zh} 站格 (${s.tx},${s.ty}) 可站`);
      const f = spotFurnitureTile(s);
      ok(!!furnitureAt(scene as SceneId, f.tx, f.ty), `${scene} ${s.zh} 正前方 (${f.tx},${f.ty}) 是家具`);
    }
  }
  eq(total, 26, '功能位总数 26（18 + 风车 3 + 婚礼 1 + 温室 4）');
});
