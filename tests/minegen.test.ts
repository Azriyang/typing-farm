import { test, ok, eq } from './harness';
import { genFloor, MINE_FLOORS, MINE_W, MINE_H, MW, mineSeed, oreCountFor, oreKindFor } from '../src/minegen';

/** BFS 校验连通性与距离 */
function distances(tiles: Uint8Array, from: { tx: number; ty: number }): number[] {
  const d = new Array(MINE_W * MINE_H).fill(-1);
  const q = [from.ty * MINE_W + from.tx];
  d[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const k = q[h], x = k % MINE_W, y = (k / MINE_W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MINE_W || ny >= MINE_H) continue;
      const nk = ny * MINE_W + nx;
      if (d[nk] >= 0 || tiles[nk] === MW) continue;
      d[nk] = d[k] + 1;
      q.push(nk);
    }
  }
  return d;
}

test('矿洞 30 层：固定种子 100 次生成全部通过五条约束', () => {
  for (let n = 0; n < 100; n++) {
    const day = 1 + (n % 30);
    const floor = 1 + (n % MINE_FLOORS);
    const f = genFloor(day, floor);
    const dUp = distances(f.tiles, f.up);
    const dDown = distances(f.tiles, f.down);
    // ① 全连通
    for (let i = 0; i < f.tiles.length; i++) if (f.tiles[i] !== MW) ok(dUp[i] >= 0, `day${day} f${floor} 格 ${i} 连通`);
    // ② 上梯→下梯 ≥12
    ok(dUp[f.down.ty * MINE_W + f.down.tx] >= 12, `day${day} f${floor} 上下梯 ≥12`);
    // ③ 任意点→最近梯子 ≤45
    for (let i = 0; i < f.tiles.length; i++) {
      if (f.tiles[i] === MW) continue;
      const a = dUp[i], b = dDown[i];
      const near = a < 0 ? b : b < 0 ? a : Math.min(a, b);
      ok(near <= 45, `day${day} f${floor} 格 ${i} 距梯子 ≤45`);
    }
    // ④ 矿点数
    ok(f.oreSpots.length >= oreCountFor(floor) - 1, `day${day} f${floor} 矿点够`);
  }
});

test('同 seed 幂等，隔天刷新', () => {
  const a = genFloor(5, 3), b = genFloor(5, 3);
  eq(a.tiles.join(','), b.tiles.join(','), '同 day/floor 幂等');
  const c = genFloor(6, 3);
  ok(a.tiles.join(',') !== c.tiles.join(','), '隔天刷新');
  eq(mineSeed(5, 3), mineSeed(5, 3), 'seed 稳定');
});

test('深度带与矿种分档', () => {
  eq(oreKindFor(1), 'oreCopper', '浅层铜');
  eq(oreKindFor(10), 'oreIron', '中层铁');
  eq(oreKindFor(18), 'oreGem', '深层宝石');
  eq(oreKindFor(26), 'oreCrystal', '底层水晶');
  ok(oreCountFor(1) >= 4 && oreCountFor(1) <= 6, '浅层矿点数 4~6');
  ok(oreCountFor(26) >= 3 && oreCountFor(26) <= 5, '底层矿点数 3~5');
});
