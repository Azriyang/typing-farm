import { test, ok, eq } from './harness';
import { buildScene, isBlockedTile, sceneSize, SCENE_EXITS, EXIT_TILES } from '../src/world';

/**
 * 场景切换回归（2026-12-02 修）：
 * 根因是落点直接放在目的地的出口格上——从农场往下走会落在镇子最底行 (19,29)，
 * 既是地图边缘、又是南出口格，一动就弹回去。
 *
 * 这里锁定四条规则：
 *   ① 落点在目的地地图内、可走；
 *   ② 落点本身不是出口格（否则立刻被弹回）；
 *   ③ 落点方向与"进门后往里走"一致（从北门进 → 朝下；从南门进 → 朝上）；
 *   ④ 世界是一条南北直线：草场 ↑ 农场 ↑ 镇子 ↑ 山林。
 */

const OPPOSITE: Record<string, string> = { up: 'down', down: 'up', left: 'right', right: 'left' };

test('场景切换落点：可走、不踩出口格', () => {
  for (const [from, exits] of Object.entries(SCENE_EXITS)) {
    for (const ex of exits) {
      buildScene(ex.to as never);
      const { w, h } = sceneSize(ex.to as never);
      const { tx, ty } = ex.spawn;
      ok(tx >= 0 && ty >= 0 && tx < w && ty < h, `${from}→${ex.to} 落点 (${tx},${ty}) 在 ${w}×${h} 内`);
      ok(!isBlockedTile(tx, ty), `${from}→${ex.to} 落点 (${tx},${ty}) 可走`);

      const onExit = (EXIT_TILES[ex.to] ?? []).some((t) => t.tx === tx && t.ty === ty);
      ok(!onExit, `${from}→${ex.to} 落点 (${tx},${ty}) 不是出口格（否则一动就弹回）`);
    }
  }
});

test('场景切换落点朝向：从北门进朝下、从南门进朝上', () => {
  for (const [from, exits] of Object.entries(SCENE_EXITS)) {
    for (const ex of exits) {
      // 落点靠上（前 1/3）→ 应该朝下往里走；靠下（后 1/3）→ 应该朝上往里走
      const { h } = sceneSize(ex.to as never);
      const { ty, dir } = ex.spawn;
      if (ty < h / 3) eq(dir, 'down', `${from}→${ex.to} 落在上方，应朝下（实际 ${dir}）`);
      else if (ty > (h * 2) / 3) eq(dir, 'up', `${from}→${ex.to} 落在下方，应朝上（实际 ${dir}）`);
    }
  }
});

test('世界是一条南北直线：草场↑农场↑镇子↑山林↑矿洞', () => {
  const farm = SCENE_EXITS.farm;
  const town = SCENE_EXITS.town;
  const forest = SCENE_EXITS.forest;
  const pasture = SCENE_EXITS.pasture;

  // 农场南门 → 镇子；镇子北门 → 农场（一对，互相咬合）
  const farmToTown = farm.find((e) => e.dir === 'down');
  ok(!!farmToTown && farmToTown.to === 'town', '农场南门通向镇子');
  const townToFarm = town.find((e) => e.dir === 'up');
  ok(!!townToFarm && townToFarm.to === 'farm', '镇子北门通向农场');

  // 镇子南门 → 山林；山林北口 → 镇子
  const townToForest = town.find((e) => e.dir === 'down');
  ok(!!townToForest && townToForest.to === 'forest', '镇子南门通向山林');
  const forestToTown = forest.find((e) => e.dir === 'up');
  ok(!!forestToTown && forestToTown.to === 'town', '山林北口通向镇子');

  // 农场北山口 → 草场；草场南口 → 农场
  const farmToPasture = farm.find((e) => e.dir === 'up');
  ok(!!farmToPasture && farmToPasture.to === 'pasture', '农场北山口通向草场');
  ok(pasture.some((e) => e.dir === 'down' && e.to === 'farm'), '草场南口通向农场');

  // 反向咬合：每条 A→B 都能从 B 回到 A
  for (const [from, exits] of Object.entries(SCENE_EXITS)) {
    for (const ex of exits) {
      const back = (SCENE_EXITS[ex.to] ?? []).find((r) => r.to === from);
      ok(!!back, `${from}→${ex.to} 存在回程 ${ex.to}→${from}`);
      if (back) ok(back.spawn.dir === OPPOSITE[ex.dir], `${ex.to}→${from} 的触发方向与去程相反`);
    }
  }
});
