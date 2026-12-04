# -*- coding: utf-8 -*-
"""P3b 矿洞 L4 · 地下湖（32×24）：西厅改湖 + 3 个钓位 + 水晶矿点"""
import os
import sys
import importlib.util

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
P2 = os.path.join(os.path.dirname(HERE), "map-design-v2", "gen-p2.py")
spec = importlib.util.spec_from_file_location("p2", P2)
p2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p2)

gm = p2.gm
MW, MH = 32, 24

# 水晶：新矿种（复用 ORE 表，发射青蓝光）
p2.ORE['c'] = ('#9fd8e8', '#d8f2f8')

FISH = [(8, 10, "①", "down"), (4, 13, "②", "right"), (8, 17, "③", "up")]


def build_lake():
    g = [['%' for _ in range(MW)] for _ in range(MH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                g[y][x] = ch

    def put(x, y, ch):
        g[y][x] = ch

    # 入口厅 + 主竖廊
    fill(13, 2, 18, 6, ':')
    fill(15, 6, 16, 13, ':')
    # 西厅：地面环 + 湖
    fill(4, 10, 12, 17, ':')
    fill(5, 11, 11, 16, '~')
    # 东厅：矿
    fill(19, 10, 27, 17, ':')
    # 连接两厅
    fill(13, 13, 14, 14, ':')
    fill(17, 13, 19, 14, ':')
    # 上梯（回 L3）
    put(15, 1, 'u')
    put(16, 1, 'u')

    # 水晶矿点：岩壁里且贴地面
    floors = {(x, y) for y in range(MH) for x in range(MW) if g[y][x] == ':'}
    cand = sorted({(x + dx, y + dy) for (x, y) in floors
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                   if 0 <= x + dx < MW and 0 <= y + dy < MH and g[y + dy][x + dx] == '%'})
    for (x, y) in cand:
        if gm.h(x, y, 4) % 4 == 0:
            g[y][x] = 'c'
    # 火把
    for (x, y) in cand[::29]:
        if g[y][x] == '%':
            g[y][x] = 'x'
    return g


def validate(g):
    walk = lambda ch, x, y: ch in ':u'
    start = (15, 2)
    W, H = MW, MH

    def flood(start):
        seen = {start}
        q = [start]
        while q:
            x, y = q.pop()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and walk(g[ny][nx], nx, ny):
                    seen.add((nx, ny))
                    q.append((nx, ny))
        return seen

    seen = flood(start)
    allw = {(x, y) for y in range(H) for x in range(W) if walk(g[y][x], x, y)}
    print(f"\n=== 矿洞 L4 地下湖 {W}x{H} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    ok = len(allw - seen) == 0
    for (fx, fy, label, face) in FISH:
        tgt = {'up': (fx, fy - 1), 'down': (fx, fy + 1), 'left': (fx - 1, fy), 'right': (fx + 1, fy)}[face]
        st = (fx, fy) in seen
        water = g[tgt[1]][tgt[0]] == '~'
        print(f"  钓位{label} ({fx},{fy}) 可站={st} 朝{face}→{tgt} 是水面={water}")
        ok = ok and st and water
    ores = [(x, y, g[y][x]) for y in range(H) for x in range(W) if g[y][x] in p2.ORE]
    bad = [(x, y) for (x, y, c) in ores
           if not any((x + dx, y + dy) in seen for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    print(f"  矿点 {len(ores)} 个（水晶 {sum(1 for o in ores if o[2]=='c')}），无可站邻格 {len(bad)}")
    ok = ok and not bad
    # 最远步数
    dist = {start: 0}
    q = [start]
    while q:
        nxt = []
        for (x, y) in q:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dist and walk(g[ny][nx], nx, ny):
                    dist[(nx, ny)] = dist[(x, y)] + 1
                    nxt.append((nx, ny))
        q = nxt
    print(f"  最远步数 {max(dist.values())}（东厅角 {dist.get((27,17))}，南岸钓位 {dist.get((8,17))}）")
    ok = ok and max(dist.values()) <= 30
    return ok


def ascii_dump(g):
    W = MW
    lines = ["    " + "".join(str(x // 10 % 10) if x % 5 == 0 else " " for x in range(W)),
             "    " + "".join(str(x % 10) if x % 5 == 0 else " " for x in range(W))]
    lines += [f"{y:>2}  " + "".join(r) for y, r in enumerate(g)]
    open(os.path.join(HERE, "p3b-ascii.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    g = build_lake()
    ok = validate(g)
    ascii_dump(g)
    p2.render(g, "矿洞 第 4 层 · 地下湖（32 × 24）",
              "西厅是湖（3 个钓位），东厅是水晶矿；上梯 (15..16,1) 回 L3；本层没有下层梯",
              os.path.join(HERE, "p3b-lake.png"),
              notes=[("钓位", ["① (8,10) 朝上→北岸水", "② (4,13) 朝左→西岸水",
                               "③ (8,17) 朝上→南岸水", "湖鱼不看季节，但价值中等"]),
                     ("矿点", ["水晶 c（青蓝）：本层独占", "岩壁格，站 4 邻地面敲",
                               "敲完变岩壁，N 天再生"]),
                     ("回程", ["上梯只有 (15..16,1)", "最远 29 步（< 一屏 30）",
                               "下矿 4 层 ≈ 88 步 ≈ 13 秒"])])
    print("ALL OK" if ok else "有失败项")
