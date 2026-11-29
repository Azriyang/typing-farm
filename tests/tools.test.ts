import { test, ok, eq } from './harness';
import { multiTarget, toolShape, wearPerUse, tierInfo } from '../src/tools';

// B2：四档扩格 + 体力/耐久按格扣
test('multiTarget 四档：铜1 / 银3 / 金3 / 秘银9', () => {
  for (const tool of ['hoe', 'can'] as const) {
    eq(multiTarget(tool, 1), 1, `${tool} 铜 1 格`);
    eq(multiTarget(tool, 2), 3, `${tool} 银 3 格`);
    eq(multiTarget(tool, 3), 3, `${tool} 金 3 格`);
    eq(multiTarget(tool, 4), 9, `${tool} 秘银 9 格`);
  }
  // 其他工具不扩格
  eq(multiTarget('axe', 4), 1, '斧头不扩格');
  eq(multiTarget('pick', 4), 1, '镐不扩格');
});

test('toolShape：1×1 / 1×3 / 3×3', () => {
  eq(JSON.stringify(toolShape('hoe', 1)), '{"w":1,"h":1}', '铜 1×1');
  eq(JSON.stringify(toolShape('hoe', 2)), '{"w":1,"h":3}', '银 1×3');
  eq(JSON.stringify(toolShape('hoe', 4)), '{"w":3,"h":3}', '秘银 3×3');
});

test('wearPerUse 按格扣', () => {
  eq(wearPerUse(1, 1), 1, '铜单格 1');
  eq(wearPerUse(1, 3), 3, '铜三格 3');
  eq(wearPerUse(4, 9), 4.5, '秘银九格 0.5×9=4.5');
  eq(wearPerUse(4, 1), 0.5, '秘银单格 0.5');
});

test('90 格浇水：扩格不省体力，总消耗=格数×单格×tier倍率', () => {
  // 单格浇水体力 2（CFG.COST.water.stamina），tier 倍率来自 tierInfo
  const perCell = 2;
  const totalCells = 90;
  const cases = [
    { tier: 1, grids: 1, expect: 180 },  // 铜：90 次 × 1 格 × 2 × 1.0
    { tier: 2, grids: 3, expect: 162 },  // 银：30 次 × 3 格 × 2 × 0.9
    { tier: 3, grids: 3, expect: 153 },  // 金：30 次 × 3 格 × 2 × 0.85
    { tier: 4, grids: 9, expect: 144 }   // 秘银：10 次 × 9 格 × 2 × 0.8
  ];
  for (const c of cases) {
    const ops = Math.ceil(totalCells / c.grids);
    // 与 actionCost 一致：每次保留 1 位小数
    const perOp = Math.round(perCell * tierInfo(c.tier).stamina * c.grids * 10) / 10;
    const total = Math.round(ops * perOp);
    eq(total, c.expect, `tier${c.tier} 90 格总消耗`);
    // 扩格与单格对比：总格数相同，体力只差 tier 倍率，不因扩格额外省
    const singleOps = totalCells;
    const singleTotal = singleOps * Math.round(perCell * tierInfo(c.tier).stamina);
    ok(total <= singleTotal, `tier${c.tier} 扩格不比单格更贵`);
  }
});

test('无效格不计数：形状格数上限与实际格数分离', () => {
  // collectPlots 会过滤越界/未开垦；九格形状最多贡献 9 个有效格，不会超过
  const { w, h } = toolShape('hoe', 4);
  eq(w * h, 9, '九格形状最多 9 个目标');
  ok(multiTarget('hoe', 4) === w * h, 'multiTarget 与形状一致');
});
