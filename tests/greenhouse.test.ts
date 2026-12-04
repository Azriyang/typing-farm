import { test, ok, eq } from './harness';
import {
  buildScene, tileAt, T, isBlockedTile, GREENHOUSE_SLOTS, GREENHOUSE_PLOT_COUNT, sceneSize, FARM_DOORS, greenhousePlotIndexOf,
  NURSERY_CAPACITY, NURSERY_DAYS, canAddSeedling, seedlingDoneAt, readySeedlings, seedlingStageHeadStart
} from '../src/world';
import type { Seedling } from '../src/world';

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

// D8 §3：育苗台——种子 2 天 → 苗；最多 3 株；苗种下去生长 −1 天（最短 1 天）
// 这些规则改坏了不会报错，只会让"提前一天"这个玩法消失或失衡，所以必须锁。
test('育苗台：2 天成熟、最多 3 株', () => {
  eq(NURSERY_DAYS, 2, '育苗需要 2 天');
  eq(NURSERY_CAPACITY, 3, '一次最多 3 株');

  const now = 5 * 1440 + 360;          // 第 5 天 06:00
  const doneAt = seedlingDoneAt(now);
  eq(doneAt - now, 2 * 1440, '完成时刻 = 现在 + 2 天');

  const list: Seedling[] = [];
  ok(canAddSeedling(list), '空台可以放');
  list.push({ seed: 'seed.turnip', doneAt });
  list.push({ seed: 'seed.turnip', doneAt: doneAt + 100 });
  ok(canAddSeedling(list), '2 株还能放');
  list.push({ seed: 'seed.turnip', doneAt: doneAt + 200 });
  ok(!canAddSeedling(list), '3 株后拒绝（容量 3）');

  // 成熟判定
  eq(readySeedlings(list, now).length, 0, '刚到点还没熟');
  eq(readySeedlings(list, doneAt).length, 1, '第 1 株到点成熟');
  eq(readySeedlings(list, doneAt + 200).length, 3, '全熟');
});

test('育苗台：苗让生长周期 −1 天，但最短保留 1 天', () => {
  // 6 天的萝卜 → 用苗后从 stage=1 起算（少 1 天）
  eq(seedlingStageHeadStart(6), 1, '6 天作物用苗后 stage 从 1 起');
  eq(seedlingStageHeadStart(9), 1, '9 天作物同样只减 1 天');
  eq(seedlingStageHeadStart(24), 1, '24 天作物也只减 1 天（只跳过 1 个阶段）');
  // 极端：1 天作物不能被减到 0
  eq(seedlingStageHeadStart(1), 0, '1 天作物不减少（保底 1 天）');
  eq(seedlingStageHeadStart(0), 0, '0 天不出现负数');
});
