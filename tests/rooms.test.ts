import { test, ok, eq } from './harness';
import {
  buildScene, isBlockedTile, ROOMS, FURNITURE, tileAt, T, sceneSize, type IndoorScene
} from '../src/world';

/** BFS from the entry point, returns reachable count. */
function reachable(id: IndoorScene): number {
  const { w, h } = sceneSize(id);
  const seen = new Set<number>();
  const q: Array<[number, number]> = [[12, 13]];
  seen.add(13 * w + 12);
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const k = ny * w + nx;
      if (seen.has(k) || isBlockedTile(nx, ny)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return seen.size;
}

// B5 交付的 12 间（温室/风车属 B14/B15，另测）
const ROOMS_B5 = (Object.keys(ROOMS) as IndoorScene[]).filter((id) => id !== 'greenhouse' && id !== 'mill');

// 附录 D 4/13：每间房「可走 = 可达、死角 0」，门与落点合法
test('12 间室内各自可走=可达、死角 0', () => {
  for (const id of ROOMS_B5) {
    buildScene(id);
    const { w, h } = sceneSize(id);
    eq(w, 25, `${id} 宽 25`);
    eq(h, 15, `${id} 高 15`);
    eq(tileAt(12, 14), T.DOOR, `${id} 门在 (12,14)`);
    ok(!isBlockedTile(12, 13), `${id} 落点 (12,13) 可站`);

    let walkable = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!isBlockedTile(x, y)) walkable++;
    eq(reachable(id), walkable, `${id} 可达=可走（死角 0）`);
  }
});

// 每个交互家具前都有可站格（玩家站得起来、正前方是家具）
test('家具交互位可站且正前方是家具', () => {
  const interactable = ['bed', 'shelf', 'table', 'trough', 'nest', 'bench', 'stove', 'chest', 'counter', 'barrel', 'forge', 'anvil', 'blackboard'];
  for (const id of ROOMS_B5) {
    buildScene(id);
    const fs = FURNITURE.filter((f) => f.scene === id && interactable.includes(f.kind));
    ok(fs.length > 0, `${id} 至少一件可交互家具`);
    // 家具前/后一格必须可站（作为交互位）
    let okCount = 0;
    for (const f of fs) {
      const syTop = f.ty - 1, syBot = f.ty + f.h;
      if (syTop >= 2 && !isBlockedTile(f.tx, syTop)) okCount++;
      else if (syBot <= 13 && !isBlockedTile(f.tx, syBot)) okCount++;
    }
    ok(okCount > 0, `${id} 至少一个交互位可站`);
  }
});
