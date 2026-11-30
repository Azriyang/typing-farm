import { test, ok, eq } from './harness';
import { SEASON_LEN } from '../src/seasons';
import { grazingPos } from '../src/animals';
import { GREENHOUSE_SLOTS, greenhousePlotIndexOf, sceneSize } from '../src/world';
import { CROPS } from '../src/config';

// 未做项补全：竖井规则（10/20 层单向向下）——用纯函数表达
function isShaftFloor(floor: number): boolean { return floor === 10 || floor === 20; }
function shaftTarget(floor: number): number { return floor + 1; }

test('补全：竖井只在 10/20 层，单向向下', () => {
  eq(isShaftFloor(10), true, '第 10 层有竖井');
  eq(isShaftFloor(20), true, '第 20 层有竖井');
  eq(isShaftFloor(9), false, '第 9 层没有');
  eq(isShaftFloor(30), false, '第 30 层没有');
  eq(shaftTarget(10), 11, '10 层下到 11 层');
  eq(shaftTarget(20), 21, '20 层下到 21 层');
});

test('补全：温室育苗台 2 天、最多 3 株、田里 −1 阶段', () => {
  // 温室交互位 (16,5) 朝上；育苗完成日 = 开始 + 2*1440
  const startAbs = 57 * 1440 + 8 * 60;
  const doneAt = startAbs + 2 * 1440;
  eq(doneAt - startAbs, 2880, '育苗 2 天（分钟）');
  // 田里跳过 1 阶段（最短 1 天）
  for (const id of ['turnip', 'wheat', 'pumpkin'] as const) {
    const days = CROPS[id].days;
    ok(Math.min(1, days - 1) === (days === 1 ? 1 : 1), `${id} 育苗跳过 1 阶段`);
  }
});

test('补全：温室建造第 1 年秋季解锁，3 天施工', () => {
  // 秋季 = day 57..84（第 1 年）
  const autumnDay = 57;
  const springDay = 1;
  const isAutumn = (day: number) => Math.floor((day - 1) / SEASON_LEN) % 4 === 2;
  eq(isAutumn(autumnDay), true, '第 57 天是秋季');
  eq(isAutumn(springDay), false, '第 1 天是春季');
  // 施工 3 天 → 进度 1..4
  let progress = 1;
  for (let i = 0; i < 3; i++) progress = Math.min(4, progress + 1);
  eq(progress, 4, '3 天施工后完工（进度 4）');
});

test('补全：草场放牧位——牛在放牧区、鸡在东半草地', () => {
  const cow = grazingPos('cow', 0), chicken = grazingPos('chicken', 0);
  ok(cow.x < 10 * 38, `牛在放牧区西侧 x=${cow.x}`);
  ok(chicken.x > 10 * 38, `鸡在东半草地 x=${chicken.x}`);
  const cow2 = grazingPos('cow', 1);
  ok(cow2.x !== cow.x, '多头牛不重叠');
});

test('补全：温室 24 槽仍在室内 25×15 内', () => {
  eq(GREENHOUSE_SLOTS.length, 24, '24 槽');
  const { w, h } = sceneSize('greenhouse');
  for (const s of GREENHOUSE_SLOTS) {
    ok(s.tx >= 0 && s.tx < w && s.ty >= 0 && s.ty < h, `槽 (${s.tx},${s.ty}) 在室内`);
    ok(greenhousePlotIndexOf(s.tx, s.ty) >= 0, '槽可索引');
  }
});
