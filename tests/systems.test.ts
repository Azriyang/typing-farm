import { test, ok, eq } from './harness';
import { marketOpen, SEASON_LEN, festivalOfDay } from '../src/seasons';
import { ROOM_SPOTS } from '../src/spots';
import { COOK_RECIPES } from '../src/cook';
import { CRAFT_RECIPES } from '../src/craft';
import { FESTIVALS } from '../src/seasons';

test('B16：五系统齐备（料理/商店/课程/教堂/委托集市）', () => {
  // 料理：3 个基础配方 + 扩展
  ok(COOK_RECIPES.length >= 8, `料理配方 ${COOK_RECIPES.length}`);
  // 商店品类：杂货店 5 个功能位（4 货架 + 柜台）
  const store = ROOM_SPOTS.store ?? [];
  eq(store.length, 5, '杂货店 5 位');
  eq(store.filter((s) => s.action.startsWith('shelf')).length, 4, '4 组货架');
  // 学校课程：周二/周四由 applySpot 检查；功能位存在
  const school = ROOM_SPOTS.school ?? [];
  ok(school.some((s) => s.action === 'class' && s.daily), '上课位每日一次');
  // 教堂：祈祷 + 婚礼
  const church = ROOM_SPOTS.church ?? [];
  ok(church.some((s) => s.action === 'pray' && s.daily), '祈祷每日一次');
  ok(church.some((s) => s.action === 'wedding'), '婚礼位存在');
  // 委托集市：节日开（day%28===0）
  eq(marketOpen(28), true, '第 28 天集市开');
  eq(marketOpen(29), false, '第 29 天集市关');
  eq(marketOpen(1), false, '第 1 天集市关');
});

test('B16：节日 = 每季最后一天 = day%28===0', () => {
  eq(SEASON_LEN, 28, '季长 28');
  eq(festivalOfDay(28)?.id, FESTIVALS.spring.id, '第28天播种祭');
  eq(festivalOfDay(56)?.id, FESTIVALS.summer.id, '第56天夏日祭');
  eq(festivalOfDay(27), null, '第27天不是节日');
});

test('B16：加工组含 mill（风车）', () => {
  ok(CRAFT_RECIPES.some((r) => r.group === 'mill' && r.out === 'craft.flour'), '面粉配方在 mill 组');
});
