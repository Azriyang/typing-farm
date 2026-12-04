# -*- coding: utf-8 -*-
"""
矿洞：30 层程序化生成（房间-走廊）+ 约束校验
seed = hash(day, floor)：当天稳定、隔天刷新
输出：mine-proc.png（浅/中/深 3 层样本）+ 30 层统计
"""
import os
import sys
import hashlib
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
FB = r"C:\Windows\Fonts\msyhbd.ttc"
FR = r"C:\Windows\Fonts\msyh.ttc"

W, H = 32, 24
ROCK, FLOOR, TORCH = 0, 1, 2
UP, DOWN = 3, 4
ORE = {5: 'copper', 6: 'iron', 7: 'gem', 8: 'crystal'}

COL = {
    ROCK: '#3a3128', FLOOR: '#4f4438', TORCH: '#2d251e',
    UP: '#c9a76a', DOWN: '#c9a76a',
    5: '#b06a3c', 6: '#8a8f96', 7: '#d9b03c', 8: '#9fd8e8',
}


def font(sz, bold=False):
    try:
        return ImageFont.truetype(FB if bold else FR, sz)
    except Exception:
        return ImageFont.load_default()


class R:
    def __init__(self, seed):
        self.s = seed & 0xFFFFFFFF

    def next(self):
        self.s = (self.s * 1664525 + 1013904223) & 0xFFFFFFFF
        return self.s

    def rnd(self):
        return self.next() / 4294967296

    def rand(self, a, b):
        return a + self.next() % (b - a + 1)

    def choice(self, seq):
        return seq[self.next() % len(seq)]


def floor_seed(day, floor):
    h = hashlib.sha256(f'{day}:{floor}'.encode()).digest()
    return int.from_bytes(h[:4], 'big')


def gen(seed, depth):
    rng = R(seed)
    g = [[ROCK] * W for _ in range(H)]

    def carve_rect(x0, y0, w, h):
        for y in range(y0, y0 + h):
            for x in range(x0, x0 + w):
                if 0 <= x < W and 0 <= y < H:
                    g[y][x] = FLOOR

    # 房间数随深度增加
    n = min(9, 4 + depth // 6)
    rooms = []
    for _ in range(300):
        if len(rooms) >= n:
            break
        w = rng.rand(4, 7)
        h = rng.rand(3, 5)
        x = rng.rand(1, W - w - 2)
        y = rng.rand(1, H - h - 2)
        ok = True
        for (rx, ry, rw, rh) in rooms:
            if not (x + w + 1 < rx or rx + rw + 1 < x or y + h + 1 < ry or ry + rh + 1 < y):
                ok = False
                break
        if ok:
            rooms.append((x, y, w, h))

    for (x, y, w, h) in rooms:
        carve_rect(x, y, w, h)

    def center(r):
        return (r[0] + r[2] // 2, r[1] + r[3] // 2)

    # 走廊：Prim 连通 + 1 条环
    def corridor(a, b):
        ax, ay = center(a)
        bx, by = center(b)
        if rng.rnd() < 0.5:
            carve_rect(min(ax, bx), ay, abs(ax - bx) + 2, 2)
            carve_rect(bx, min(ay, by), 2, abs(ay - by) + 2)
        else:
            carve_rect(ax, min(ay, by), 2, abs(ay - by) + 2)
            carve_rect(min(ax, bx), by, abs(ax - bx) + 2, 2)

    linked = [0]
    rest = list(range(1, len(rooms)))
    while rest:
        bi, bj, bd = None, None, 10 ** 9
        for i in linked:
            for j in rest:
                ax, ay = center(rooms[i])
                bx, by = center(rooms[j])
                d = abs(ax - bx) + abs(ay - by)
                if d < bd:
                    bi, bj, bd = i, j, d
        corridor(rooms[bi], rooms[bj])
        linked.append(bj)
        rest.remove(bj)
    if len(rooms) >= 3:
        a = rng.choice(linked)
        b = rng.choice([x for x in linked if x != a] or [a])
        if a != b:
            corridor(rooms[a], rooms[b])

    # 上梯 / 下梯
    up_room = 0
    ux, uy = center(rooms[up_room])
    g[uy][ux] = UP

    def bfs(sx, sy):
        dist = {(sx, sy): 0}
        q = [(sx, sy)]
        while q:
            nxt = []
            for (x, y) in q:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dist and g[ny][nx] != ROCK:
                        dist[(nx, ny)] = dist[(x, y)] + 1
                        nxt.append((nx, ny))
            q = nxt
        return dist

    d0 = bfs(ux, uy)
    # 下梯放在离入口最远的房间
    far = max(range(len(rooms)), key=lambda i: d0.get(center(rooms[i]), -1))
    dx_, dy_ = center(rooms[far])
    g[dy_][dx_] = DOWN

    # 矿点：贴在岩壁上、且邻地板
    wall_cells = []
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            if g[y][x] != ROCK:
                continue
            if any(g[y + dy][x + dx] == FLOOR for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                wall_cells.append((x, y))
    rng.shuffle = None
    # 洗牌用同一个 rng
    for i in range(len(wall_cells) - 1, 0, -1):
        j = rng.next() % (i + 1)
        wall_cells[i], wall_cells[j] = wall_cells[j], wall_cells[i]

    if depth <= 6:
        kind, cnt = 5, rng.rand(4, 6)
    elif depth <= 14:
        kind, cnt = 6, rng.rand(5, 7)
    elif depth <= 22:
        kind, cnt = 7, rng.rand(4, 6)
    else:
        kind, cnt = 8, rng.rand(3, 5)
    for (x, y) in wall_cells[:cnt]:
        g[y][x] = kind

    # 火把
    for (x, y) in wall_cells[cnt + 20: cnt + 20 + rng.rand(2, 4)]:
        if g[y][x] == ROCK:
            g[y][x] = TORCH
    return g, (ux, uy), (dx_, dy_), kind


def validate(g, up, down):
    dist = {}
    q = [up]
    dist[up] = 0
    while q:
        nxt = []
        for (x, y) in q:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dist and g[ny][nx] != ROCK:
                    dist[(nx, ny)] = dist[(x, y)] + 1
                    nxt.append((nx, ny))
        q = nxt
    floor = {(x, y) for y in range(H) for x in range(W) if g[y][x] != ROCK}
    miss = floor - set(dist)
    # 任意点到"最近梯子"的真实最短路（从 down 也做一次 BFS）
    def bfs_from(sx, sy):
        dd = {(sx, sy): 0}
        q = [(sx, sy)]
        while q:
            nxt = []
            for (x, y) in q:
                for ddx, ddy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + ddx, y + ddy
                    if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dd and g[ny][nx] != ROCK:
                        dd[(nx, ny)] = dd[(x, y)] + 1
                        nxt.append((nx, ny))
            q = nxt
        return dd
    d1 = bfs_from(down[0], down[1])
    worst = max(min(dist.get(p, 999), d1.get(p, 999)) for p in floor)
    ores = [(x, y) for y in range(H) for x in range(W) if g[y][x] >= 5]
    ores_bad = [p for p in ores if not any((p[0] + dx, p[1] + dy) in dist
                                          for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    return {
        'floor': len(floor), 'miss': len(miss),
        'down_dist': dist.get(down, -1), 'max_from_up': max(dist.values()),
        'worst_to_ladder': worst,
        'ores': len(ores), 'ores_bad': len(ores_bad),
    }


def render(floors, path):
    T = 17
    pad, gap = 26, 22
    w, h = W * T, H * T
    img = Image.new("RGB", (pad * 2 + 3 * w + 2 * gap, 118 + h + 26), (246, 241, 230))
    d = ImageDraw.Draw(img)
    d.text((pad, 16), "矿洞程序化生成 · 浅 / 中 / 深 三层样本", font=font(20, True), fill=(52, 38, 24))
    d.text((pad, 44), "32×24 格；房间 4~9 个 + L 形走廊；上梯(金) / 下梯(金) / 矿点按深度变色",
           font=font(11), fill=(128, 108, 84))
    for i, (g, title) in enumerate(floors):
        ox = pad + i * (w + gap)
        oy = 82
        d.rectangle([ox - 3, oy - 3, ox + w + 2, oy + h + 2], fill='#2d251e')
        for y in range(H):
            for x in range(W):
                c = g[y][x]
                d.rectangle([ox + x * T, oy + y * T, ox + x * T + T - 1, oy + y * T + T - 1],
                            fill=COL[c])
        # 梯子高亮
        for y in range(H):
            for x in range(W):
                if g[y][x] in (UP, DOWN):
                    d.rectangle([ox + x * T + 3, oy + y * T + 3, ox + x * T + T - 4, oy + y * T + T - 4],
                                outline='#e8dcc0', width=2)
        d.text((ox, oy + h + 6), title, font=font(12, True), fill=(52, 38, 24))
    img.save(path)
    print("saved", path, img.size)


if __name__ == "__main__":
    stats = []
    bad = 0
    for depth in range(1, 31):
        seed = floor_seed(1, depth)
        for attempt in range(30):
            g, up, down, kind = gen(seed + attempt * 7919, depth)
            st = validate(g, up, down)
            if st['miss'] == 0 and st['ores_bad'] == 0 and st['down_dist'] >= 12 and st['max_from_up'] <= 90:
                break
        else:
            bad += 1
            st = {'floor': 0, 'miss': 1, 'down_dist': -1, 'max_from_up': 999, 'ores': 0, 'ores_bad': 0}
        stats.append((depth, st, attempt + 1))
    ok = [s for s in stats if s[1]['miss'] == 0]
    print(f"\n=== 30 层生成结果 ===")
    print(f"成功 {len(ok)}/30（重试>0 的：{sum(1 for s in stats if s[2] > 1)} 层）")
    print(f"地板格 {min(s[1]['floor'] for s in ok)}~{max(s[1]['floor'] for s in ok)}")
    print(f"上梯→下梯 {min(s[1]['down_dist'] for s in ok)}~{max(s[1]['down_dist'] for s in ok)} 步（要求 ≥12）")
    print(f"离入口最远 {min(s[1]['max_from_up'] for s in ok)}~{max(s[1]['max_from_up'] for s in ok)} 步")
    print(f"任意点→最近梯子 {min(s[1]['worst_to_ladder'] for s in ok)}~{max(s[1]['worst_to_ladder'] for s in ok)} 步（设计上限 45）")
    print(f"矿点 {min(s[1]['ores'] for s in ok)}~{max(s[1]['ores'] for s in ok)} 个，无邻格 {sum(s[1]['ores_bad'] for s in ok)} 个")

    samples = []
    for depth, name in ((1, "第 1 层 · 浅层（铜）"), (12, "第 12 层 · 中层（铁）"), (28, "第 28 层 · 深层（水晶）")):
        seed = floor_seed(1, depth)
        for attempt in range(30):
            g, up, down, kind = gen(seed + attempt * 7919, depth)
            st = validate(g, up, down)
            if st['miss'] == 0 and st['ores_bad'] == 0 and st['down_dist'] >= 12:
                break
        samples.append((g, f"{name} · 地板{st['floor']} · 梯距{st['down_dist']}步 · 矿{st['ores']}"))
    render(samples, os.path.join(HERE, "mine-proc.png"))
