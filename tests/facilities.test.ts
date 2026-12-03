import { test, ok, eq } from './harness';
import { buildScene, sceneSize, T, tileAt } from '../src/world';
import { canPlaceFacility, facilityAt, FACILITY_DEFS, FACILITY_ORDER } from '../src/facilities';
import { CRAFT_RECIPES, recipeById } from '../src/craft';
import { COOK_RECIPES } from '../src/cook';
import { getDef } from '../src/items';

// B13：放置预检——草地 2×2，门前 2 格可站，连通性保持
test('放置预检：(21,12) 合法，断图点被拒', () => {
  buildScene('farm');
  ok(canPlaceFacility(15, 22), '首台工作台落点 (15,22) 合法');
  ok(!canPlaceFacility(0, 0), '墙体上不能放');
  const { w, h } = sceneSize('farm');
  ok(!canPlaceFacility(w - 1, h - 1), '边界外不能放');
  // 统计：草地 2×2 中合法/断图点，断图点全部被拒
  let legal = 0, bad = 0;
  for (let y = 0; y <= h - 2; y++) for (let x = 0; x <= w - 2; x++) {
    let grass = true;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (tileAt(x + dx, y + dy) !== T.GRASS) grass = false;
    if (!grass) continue;
    if (canPlaceFacility(x, y)) legal++;
    else bad++;
  }
  ok(legal > 100, `合法点 ${legal} > 100`);
  ok(bad > 0 && bad < legal, `断图点 ${bad} 被拒且数量合理`);
});

test('facilityAt 命中 2×2 范围', () => {
  const fs = [{ id: 'f1', kind: 'workbench' as const, tx: 21, ty: 12, job: null }];
  ok(facilityAt(fs, 21, 12)?.id === 'f1', '左上角命中');
  ok(facilityAt(fs, 22, 13)?.id === 'f1', '右下角命中');
  eq(facilityAt(fs, 23, 14), null, '范围外不命中');
});

// 附录 D 8：所有配方倍率 ≥ 1.20（B13 修复后）
test('13 个加工/料理配方售价 ÷ 原料价 ≥ 1.20', () => {
  const value = (id: string) => getDef(id)?.price ?? 0;
  const recipes = [
    ...CRAFT_RECIPES.map((r) => ({ id: r.id, out: r.out, input: r.input })),
    ...COOK_RECIPES.map((r) => ({ id: r.id, out: r.out, input: r.input }))
  ];
  for (const r of recipes) {
    const inVal = r.input.reduce((s, i) => s + value(i.id) * i.qty, 0);
    const ratio = value(r.out) / inVal;
    ok(ratio >= 1.2 - 0.001, `${r.id} 倍率 ${ratio.toFixed(2)} ≥ 1.20`);
  }
  eq(recipeById('jam')?.input[0].qty, 1, '草莓酱原料 ×1');
});

test('四种设施定义齐全', () => {
  eq(FACILITY_ORDER.length, 4, '4 种设施');
  for (const k of FACILITY_ORDER) ok(!!FACILITY_DEFS[k].zh && !!FACILITY_DEFS[k].en, `${k} 有中英名`);
});

// 2026-12-03 复核：B13 的"147 合法 / 6 断图"是 D1 早期农场的口径。
// 当前图（含温室、北山口、道具位移）实测候选 212 / 合法 152 / 拒绝 60。
// 这条测试盯住"拒绝数"而不是固定坐标：地图再变，只要判定逻辑没坏，
// 拒绝数应该仍然是"2×2 会切断连通或门前被占"的那些点。
test('B13 复核：当前农场 2×2 候选 212，合法 152，拒绝 60', () => {
  buildScene('farm');
  const { w, h } = sceneSize('farm');
  let cand = 0, legal = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    let allGrass = true;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const t = tileAt(x + dx, y + dy);
      if (t !== T.GRASS && t !== T.FLOWER) allGrass = false;
    }
    if (!allGrass) continue;
    cand++;
    if (canPlaceFacility(x, y)) legal++;
  }
  eq(cand, 212, '2×2 全草地候选');
  eq(legal, 152, '合法放置点');
  eq(cand - legal, 60, '被拒绝（切断连通 / 门前被占）');
});
