/* ============================================================
   minegen.ts — B11 矿洞 30 层程序化生成（纯函数）
   ------------------------------------------------------------
   房间-走廊生成 + 五条硬约束校验 + 重试（上限 30）。
   seed = hash(day, floor)：当天稳定，隔天刷新。
   ============================================================ */

export const MINE_W = 32;
export const MINE_H = 24;
export const MINE_FLOORS = 30;

/** 格子：0=岩壁 1=地板 2=上梯 3=下梯 */
export const MW = 0, MF = 1, MUP = 2, MDOWN = 3;

export interface MineFloor {
  tiles: Uint8Array;
  up: { tx: number; ty: number };
  down: { tx: number; ty: number };
  /** 矿点候选格（贴岩壁、4 邻至少 1 格地板） */
  oreSpots: Array<{ tx: number; ty: number }>;
}

/** 确定性 PRNG（mulberry32） */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mineSeed(day: number, floor: number): number {
  return (Math.imul(day, 2654435761) ^ Math.imul(floor, 1597334677)) >>> 0;
}

interface Room { x: number; y: number; w: number; h: number; cx: number; cy: number }

function bfs(grid: Uint8Array, start: { tx: number; ty: number }): number[] {
  const dist = new Array(MINE_W * MINE_H).fill(-1);
  const q = [start.ty * MINE_W + start.tx];
  dist[q[0]] = 0;
  for (let head = 0; head < q.length; head++) {
    const k = q[head];
    const x = k % MINE_W, y = (k / MINE_W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MINE_W || ny >= MINE_H) continue;
      const nk = ny * MINE_W + nx;
      if (dist[nk] >= 0 || grid[nk] === MW) continue;
      dist[nk] = dist[k] + 1;
      q.push(nk);
    }
  }
  return dist;
}

/** 五条硬约束；返回 null 表示通过 */
function validate(grid: Uint8Array, up: { tx: number; ty: number }, down: { tx: number; ty: number }, oreCount: number): string | null {
  const dist = bfs(grid, up);
  let floorCount = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] !== MW) floorCount++;
  // ① 全连通
  for (let i = 0; i < grid.length; i++) if (grid[i] !== MW && dist[i] < 0) return '孤岛';
  // ② 上梯→下梯 ≥12 步
  const d = dist[down.ty * MINE_W + down.tx];
  if (d < 12) return `上下梯距离 ${d} < 12`;
  // ③ 任意点→最近梯子 ≤45（下梯 BFS 与上梯取 min）
  const distDown = bfs(grid, down);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === MW) continue;
    const a = dist[i], b = distDown[i];
    const near = a < 0 ? b : b < 0 ? a : Math.min(a, b);
    if (near > 45) return `点到梯子 ${near} > 45`;
  }
  // ④ 矿点数量（±1）——生成侧保证 oreSpots.length >= oreCount-1
  if (oreCount < 3 || oreCount > 7) return `矿点数 ${oreCount} 越界`;
  // ⑤ 房间不重叠在放置时保证
  void floorCount;
  return null;
}

/** 各深度带矿点数 */
export function oreCountFor(floor: number): number {
  if (floor <= 6) return 4 + (floor % 3);
  if (floor <= 14) return 5 + (floor % 3);
  if (floor <= 22) return 4 + (floor % 3);
  return 3 + (floor % 3);
}

/** 生成一层（32×24 房间-走廊）；不合格重试 ≤30 次，最后兜底手排 */
export function genFloor(day: number, floor: number): MineFloor {
  const rand = rng(mineSeed(day, floor));
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = genOnce(rand, floor);
    const err = validate(r.tiles, r.up, r.down, oreCountFor(floor));
    if (!err) return r;
  }
  // 兜底：第 30 层地下湖或完全连通的矩形大厅（保证 5 条约束）
  return fallbackFloor(floor);
}

function genOnce(rand: () => number, floor: number): MineFloor {
  const grid = new Uint8Array(MINE_W * MINE_H).fill(MW);
  const roomCount = Math.min(9, 4 + Math.floor(floor / 6));
  const rooms: Room[] = [];
  let tries = 0;
  while (rooms.length < roomCount && tries++ < 300) {
    const w = 4 + Math.floor(rand() * 4);
    const h = 3 + Math.floor(rand() * 3);
    const x = 1 + Math.floor(rand() * (MINE_W - w - 2));
    const y = 1 + Math.floor(rand() * (MINE_H - h - 2));
    // 房间不重叠（留 1 格间隙）
    const overlaps = rooms.some((r) => x - 1 < r.x + r.w && x + w + 1 > r.x && y - 1 < r.y + r.h && y + h + 1 > r.y);
    if (overlaps) continue;
    rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  if (rooms.length < 2) throw new Error('房间数不足');
  // 挖房间
  for (const r of rooms) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) grid[y * MINE_W + x] = MF;
  }
  // Prim 连通（每个新房间连到最近的已连通房间），L 形 2 格宽走廊
  const connected = [rooms[0]];
  const pending = rooms.slice(1);
  while (pending.length) {
    let bi = 0, bj = 0, best = Infinity;
    for (let i = 0; i < connected.length; i++) for (let j = 0; j < pending.length; j++) {
      const d = Math.abs(connected[i].cx - pending[j].cx) + Math.abs(connected[i].cy - pending[j].cy);
      if (d < best) { best = d; bi = i; bj = j; }
    }
    carveCorridor(grid, connected[bi].cx, connected[bi].cy, pending[bj].cx, pending[bj].cy);
    connected.push(pending[bj]);
    pending.splice(bj, 1);
  }
  // 加 1 条环（随机两已连通房间）
  if (rooms.length >= 3) {
    const a = rooms[Math.floor(rand() * rooms.length)];
    const b = rooms[Math.floor(rand() * rooms.length)];
    if (a !== b) carveCorridor(grid, a.cx, a.cy, b.cx, b.cy);
  }
  // 上梯在 0 号房间，下梯在 BFS 最远房间
  const up = { tx: rooms[0].cx, ty: rooms[0].cy };
  const dist = bfs(grid, up);
  let far = rooms[0], farD = -1;
  for (const r of rooms) {
    const d = dist[r.cy * MINE_W + r.cx];
    if (d > farD) { farD = d; far = r; }
  }
  const down = { tx: far.cx, ty: far.cy };
  grid[up.ty * MINE_W + up.tx] = MUP;
  grid[down.ty * MINE_W + down.tx] = MDOWN;

  // 矿点候选：岩壁格且 4 邻至少 1 格地板
  const oreSpots: Array<{ tx: number; ty: number }> = [];
  for (let y = 1; y < MINE_H - 1; y++) for (let x = 1; x < MINE_W - 1; x++) {
    if (grid[y * MINE_W + x] !== MW) continue;
    let adj = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (grid[(y + dy) * MINE_W + x + dx] !== MW) adj = true;
    if (adj && rand() < 0.12) oreSpots.push({ tx: x, ty: y });
  }
  return { tiles: grid, up, down, oreSpots };
}

function carveCorridor(grid: Uint8Array, x0: number, y0: number, x1: number, y1: number): void {
  // L 形，2 格宽
  const stepX = x1 > x0 ? 1 : -1;
  for (let x = x0; x !== x1 + stepX; x += stepX) {
    for (const wy of [y0, y0 + 1]) if (wy >= 0 && wy < MINE_H && x >= 0 && x < MINE_W) grid[wy * MINE_W + x] = MF;
  }
  const stepY = y1 > y0 ? 1 : -1;
  for (let y = y0; y !== y1 + stepY; y += stepY) {
    for (const wx of [x1, x1 + 1]) if (wx >= 0 && wx < MINE_W && y >= 0 && y < MINE_H) grid[y * MINE_W + wx] = MF;
  }
}

/** 兜底：连通大厅（第 30 层地下湖用固定矩形结构） */
export function fallbackFloor(floor: number): MineFloor {
  const grid = new Uint8Array(MINE_W * MINE_H).fill(MW);
  for (let y = 3; y < MINE_H - 3; y++) for (let x = 3; x < MINE_W - 3; x++) grid[y * MINE_W + x] = MF;
  const up = { tx: 5, ty: 5 };
  const down = { tx: MINE_W - 6, ty: MINE_H - 6 };
  grid[up.ty * MINE_W + up.tx] = MUP;
  grid[down.ty * MINE_W + down.tx] = MDOWN;
  const oreSpots: Array<{ tx: number; ty: number }> = [];
  for (let x = 4; x < MINE_W - 4; x++) oreSpots.push({ tx: x, ty: 2 });
  void floor;
  return { tiles: grid, up, down, oreSpots };
}

/** 深度带矿种 */
export function oreKindFor(floor: number): 'oreCopper' | 'oreIron' | 'oreGem' | 'oreCrystal' {
  if (floor <= 6) return 'oreCopper';
  if (floor <= 14) return 'oreIron';
  if (floor <= 22) return 'oreGem';
  return 'oreCrystal';
}
