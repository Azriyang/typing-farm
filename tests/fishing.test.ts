import { test, ok, eq } from './harness';
import { FISH, pickFish, type FishCtx } from '../src/items';
import { FISH_SPOTS, fishSpotAt, buildScene, tileAt, T, isBlockedTile } from '../src/world';

// B12：3 个池塘钓位可站 + 正前方水面
test('池塘钓位：站位可走、正前方水面', () => {
  buildScene('farm');
  const pond = FISH_SPOTS.filter((f) => f.id !== 'lake');
  eq(pond.length, 3, '池塘 3 个钓位');
  for (const f of pond) {
    ok(!isBlockedTile(f.tx, f.ty), `${f.spot} 站位可走`);
    const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[f.dir];
    eq(tileAt(f.tx + d[0], f.ty + d[1]), T.WATER, `${f.spot} 正前方是水面`);
    ok(!!fishSpotAt(f.tx, f.ty, f.dir), `${f.spot} fishSpotAt 命中`);
  }
});

test('地下湖 3 个钓位齐全', () => {
  const lake = FISH_SPOTS.filter((f) => f.id === 'lake');
  eq(lake.length, 3, '地下湖 3 个钓位');
});

// B12：鱼群三维过滤——不匹配直接不出现
test('鱼群季节/钓位/时段过滤', () => {
  const ctx = (season: 'spring' | 'summer' | 'autumn' | 'winter', spot: 'north' | 'west' | 'south' | 'ice' | 'lake', hour: number): FishCtx => ({ season, spot, hour, weather: 'sunny' });
  // 冬天鲶鱼/鳗鱼（夏季南岸）不应出现；鲟鱼/冰鱼/白鱼（冰洞）才可
  for (let i = 0; i < 20; i++) {
    const f = pickFish(1, ctx('winter', 'ice', 12));
    ok(['sturgeon', 'icefish', 'whitefish', 'carp'].includes(f.id), `冬季冰钓只出冰鱼系/鲤鱼，实际 ${f.id}`);
  }
  // 地下湖只出洞穴系
  for (let i = 0; i < 20; i++) {
    const f = pickFish(1, ctx('spring', 'lake', 12));
    ok(['cavebass', 'blindfish', 'crystalﬁsh', 'carp'].includes(f.id), `地下湖鱼表，实际 ${f.id}`);
  }
  // 夏季南岸夜：鲶鱼/鳗鱼可出，鲑鱼（秋西岸）不可
  const night = pickFish(1, ctx('summer', 'south', 20));
  ok(night.id !== 'salmon', '夏夜南岸不出秋西岸鲑鱼');
});

test('新增 5 种鱼全部存在，价格符合设计', () => {
  const prices: Record<string, number> = {
    icefish: 90, whitefish: 140, cavebass: 120, blindfish: 180, 'crystalﬁsh': 260
  };
  for (const [id, price] of Object.entries(prices)) {
    const f = FISH.find((x) => x.id === id);
    ok(!!f, `${id} 存在`);
    eq(f!.price, price, `${id} 价格`);
  }
});
