import { test, ok, eq } from './harness';
import { CROPS, CROP_ORDER } from '../src/config';
import { SEASON_LEN, seasonOfDay, canPlantAt } from '../src/seasons';
import { getDef, sellPrice } from '../src/items';
import type { ItemStack } from '../src/types';

// B9：28 天季
test('一季 28 天，一年 112 天', () => {
  eq(SEASON_LEN, 28, '季长 28');
  eq(seasonOfDay(1), 'spring', '第 1 天春');
  eq(seasonOfDay(28), 'spring', '第 28 天仍是春');
  eq(seasonOfDay(29), 'summer', '第 29 天夏');
  eq(seasonOfDay(113), 'spring', '第 113 天新一年春');
});

// 附录 D 6：15 种作物 G/天 与 D13 表一致（漂移 0）
test('作物 G/天 与重配平表一致', () => {
  const expected: Record<string, number> = {
    turnip: 30, onion: 41.67, potato: 36.11, strawberry: 80,
    pepper: 46.67, tomato: 53.89, corn: 58.21, melon: 67.08,
    cabbage: 45, eggplant: 49.17, pumpkin: 71.46,
    spinach: 37.5, carrot: 38.33, radish: 40, broccoli: 55
  };
  for (const [id, g] of Object.entries(expected)) {
    const c = CROPS[id as keyof typeof CROPS];
    ok(Math.abs(c.price / c.days - g) < 0.2, `${id} G/天 ${(c.price / c.days).toFixed(2)} ≈ ${g}`);
  }
  // 小麦是显式例外（B15），这里不参与
});

// B9：草莓/番茄/玉米复收字段
test('复收作物只有草莓/番茄/玉米，天数正确', () => {
  const regrowIds = CROP_ORDER.filter((id) => !!CROPS[id].regrow);
  eq(regrowIds.join(','), 'strawberry,tomato,corn', '复收作物集合');
  eq(CROPS.strawberry.regrow, 5, '草莓 +5');
  eq(CROPS.tomato.regrow, 4, '番茄 +4');
  eq(CROPS.corn.regrow, 5, '玉米 +5');
  // 复收收益 = 售价 ×0.6（品质 1 的 0.7 倍不适用，单独标记）
  const def = getDef('crop.strawberry');
  const regrowStack: ItemStack = { id: 'crop.strawberry', kind: 'crop', qty: 1, quality: 1, regrow: true };
  eq(sellPrice(regrowStack), Math.round((def?.price ?? 0) * 0.6), '复收售价 ×0.6');
});

// 附录 D 5：canPlantAt 4 季 × 2 场景矩阵
test('canPlantAt：冬季露天禁播 + 温室专属', () => {
  const normal = CROPS.turnip;
  const warm = CROPS.spinach; // greenhouseOnly
  for (const s of ['spring', 'summer', 'autumn', 'winter'] as const) {
    eq(canPlantAt(normal, s, 'farm'), s !== 'winter', `普通作物 ${s} 露天`);
    eq(canPlantAt(normal, s, 'greenhouse'), true, `普通作物 ${s} 温室`);
    eq(canPlantAt(warm, s, 'farm'), false, `温室专属 ${s} 露天拒绝`);
    eq(canPlantAt(warm, s, 'greenhouse'), true, `温室专属 ${s} 温室可种`);
  }
});

// 2026-12-03 定案：温室专属作物是 **4 种**（菠菜/胡萝卜/芜菁/西兰花）。
// 山茶是普通冬季花卉——冬季社交筹码，设成专属会让第 1 年秋季前拿不到花。
// 注意：冬季露天本来禁播（canPlantAt 的 season 规则），所以山茶也只能在温室种，
// 但这跟"温室专属"是两个不同的字段。
test('温室专属作物 = 4 种，山茶不在其中', () => {
  const only = (Object.keys(CROPS) as Array<keyof typeof CROPS>).filter((id) => CROPS[id].greenhouseOnly);
  eq(only.length, 4, `温室专属 ${only.length} 种：${only.join('/')}`);
  eq(only.sort().join(','), 'broccoli,carrot,radish,spinach', '四种温室专属');
  ok(!CROPS.camellia.greenhouseOnly, '山茶不是温室专属');
  // 秋季露天可种（证明它不是"spot 限定"），冬季受季节规则限制
  eq(canPlantAt(CROPS.camellia, 'autumn', 'farm'), true, '山茶秋季露天可种');
  eq(canPlantAt(CROPS.camellia, 'winter', 'greenhouse'), true, '山茶冬季温室可种');
});
