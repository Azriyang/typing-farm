import { test, ok, eq } from './harness';
import { CROPS } from '../src/config';
import { getDef, FISH } from '../src/items';
import { CRAFT_RECIPES } from '../src/craft';
import { COOK_RECIPES } from '../src/cook';
import { ROOM_SPOTS } from '../src/spots';
import { buildScene, tileAt, T, sceneSize } from '../src/world';

test('B15：小麦 G/天 22.9 是显式例外，不参与作物重配平', () => {
  const w = CROPS.wheat;
  eq(w.season, 'spring', '春播');
  eq(w.days, 14, '14 天');
  eq(w.price, 160, '售价 160');
  eq(w.seed, 120, '种子 120');
  ok(Math.abs((w.price * (w.yield ?? 1)) / w.days - 22.9) < 0.2, `G/天 ${((w.price * (w.yield ?? 1)) / w.days).toFixed(1)} ≈ 22.9`);
});

test('B15：面粉/面包/蛋糕价格与原料倍率 ≥1.20', () => {
  const value = (id: string) => getDef(id)?.price ?? 0;
  const flour = CRAFT_RECIPES.find((r) => r.id === 'flour')!;
  const bread = COOK_RECIPES.find((r) => r.id === 'bread')!;
  const cake = COOK_RECIPES.find((r) => r.id === 'cake')!;
  const ratio = (out: string, input: Array<{ id: string; qty: number }>) =>
    value(out) / input.reduce((s, i) => s + value(i.id) * i.qty, 0);
  ok(ratio('craft.flour', flour.input) >= 1.2, `面粉 ${ratio('craft.flour', flour.input).toFixed(2)}`);
  ok(ratio('food.bread', bread.input) >= 1.2, `面包 ${ratio('food.bread', bread.input).toFixed(2)}`);
  ok(ratio('food.cake', cake.input) >= 1.2, `蛋糕 ${ratio('food.cake', cake.input).toFixed(2)}`);
});

test('B15：风车场景 25×15，三个功能位齐全', () => {
  buildScene('mill');
  const { w, h } = sceneSize('mill');
  eq(w, 25, '宽 25');
  eq(h, 15, '高 15');
  eq(tileAt(12, 14), T.DOOR, '门 (12,14)');
  const spots = ROOM_SPOTS.mill ?? [];
  eq(spots.length, 3, '三个功能位');
  eq(spots.map((s) => s.action).sort().join(','), 'millLoad,millTake,windGauge', '功能位 id');
});

test('B15：新增鱼与作物同属正确类别（wheat 是 crop）', () => {
  ok(!!getDef('seed.wheat'), 'seed.wheat 存在');
  eq(getDef('crop.wheat')?.kind, 'crop', 'wheat 产物是作物');
  ok(FISH.length >= 14, `鱼种 ${FISH.length} ≥14`);
});
