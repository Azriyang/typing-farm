# -*- coding: utf-8 -*-
"""
P3a：后山草场（24×18）—— 农场北侧山壁开一条山道，牛/鸡白天上山吃草。
为什么不放在农场内部：农场北区已被"住宅+畜舍+庭院"塞满，任何 ≥3×8 的空地都在主路南侧、
离畜舍 8 格以上且紧贴主田，几何上不成立（详见设计稿 §1）。
输出：p3a-pasture.png / p3a-ascii.txt
"""
import os
import sys
import importlib.util
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
V1 = os.path.join(os.path.dirname(HERE), "map-design-v1", "gen-maps.py")
spec = importlib.util.spec_from_file_location("gm", V1)
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

px = gm.px
rgb = gm.rgb
font = gm.font
INK = gm.INK
PAPER = gm.PAPER
BG = gm.BG
SUB = gm.SUB
h = gm.h

PW, PH = 24, 18
T = 26

SHED_ROOF = '#7a5a3c'
SHED_WALL = '#c8b48c'
HEDGE = '#3d6b33'


def build_pasture():
    g = [['t' for _ in range(PW)] for _ in range(PH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                g[y][x] = ch

    def put(x, y, ch):
        g[y][x] = ch

    # 草地
    fill(2, 2, PW - 3, PH - 3, ',')
    # 入口山道（南侧），对应农场 (12,1)
    fill(11, 12, 12, PH - 1, '.')
    # 放牧区围栏（西半）
    for x in range(4, 11):
        put(x, 3, '+'); put(x, 9, '+')
    for y in range(3, 10):
        put(4, y, '+'); put(10, y, '+')
    for x in range(5, 10):
        put(x, 4, ','); put(x, 5, ','); put(x, 6, ','); put(x, 7, ','); put(x, 8, ',')
    put(7, 9, ',')          # 闸门
    # 水槽 + 草料架（围栏内，不可走）
    put(5, 4, 'w'); put(6, 4, 'w')
    put(9, 7, 'h'); put(9, 8, 'h')
    # 小棚（东半）
    fill(15, 3, 18, 6, 'S')
    put(16, 6, 'd')
    # 采集点
    put(3, 13, 'F')
    put(20, 12, 'F')
    put(15, 14, 'G')        # 蘑菇
    put(19, 15, 'G')
    # 岩石
    put(3, 5, 'R'); put(20, 7, 'R'); put(21, 10, 'R')
    # 树点缀（不挡路）
    for tx, ty in ((17, 11), (6, 14), (21, 14), (13, 3), (13, 8)):
        put(tx, ty, 't')
    # 出口
    put(11, PH - 1, '^')
    put(12, PH - 1, '^')
    return g


FENCE_C = ('#8a6a45', '#a3815a', '#6d5236')
GRASS_C = ('#6f9e4a', '#7fb157', '#5d8a3c')
DIRT_C = ('#b08657', '#c39a68', '#9a7248')


def tile(d, ch, x, y, ox, oy):
    x0, y0 = ox + x * T, oy + y * T
    if ch == ',':
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        for i in range(3):
            sx = x0 + 3 + h(x, y, i) % (T - 6)
            sy = y0 + 3 + h(x, y, i + 9) % (T - 6)
            px(d, sx, sy, 1, 1, rgb(GRASS_C[2]))
        if h(x, y, 33) % 3 == 0:
            px(d, x0 + 8, y0 + 7, 1, 4, rgb(GRASS_C[1]))
    elif ch == '.':
        px(d, x0, y0, T, T, rgb(DIRT_C[0]))
        for i in range(3):
            sx = x0 + 4 + h(x, y, i + 3) % (T - 8)
            sy = y0 + 4 + h(x, y, i + 13) % (T - 8)
            px(d, sx, sy, 2, 1, rgb(DIRT_C[2]))
    elif ch == 't':
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 11, y0 + 15, 4, 10, '#54402c')
        px(d, x0 + 8, y0 + 8, 10, 7, HEDGE)
        px(d, x0 + 5, y0 + 11, 16, 5, HEDGE)
        px(d, x0 + 4, y0 + 13, 18, 3, '#345c2b')
        px(d, x0 + 8, y0 + 5, 9, 4, '#4f8a3e')
        px(d, x0 + 9, y0 + 4, 5, 3, '#5b9a48')
    elif ch == '+':
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 1, y0 + 9, T - 2, 3, rgb(FENCE_C[0]))
        px(d, x0 + 1, y0 + 9, T - 2, 1, rgb(FENCE_C[1]))
        px(d, x0 + 1, y0 + 17, T - 2, 2, rgb(FENCE_C[0]))
        px(d, x0 + 3, y0 + 6, 3, 14, rgb(FENCE_C[2]))
        px(d, x0 + T - 10, y0 + 6, 3, 14, rgb(FENCE_C[2]))
    elif ch == 'w':                       # 水槽：石沿 + 水面
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 2, y0 + 6, T - 4, 15, '#8f8a80')
        px(d, x0 + 4, y0 + 8, T - 8, 11, '#3f7fa8')
        px(d, x0 + 4, y0 + 9, T - 8, 2, '#5fa0c6')
        px(d, x0 + 2, y0 + 6, T - 4, 2, '#a8a49a')
    elif ch == 'h':                       # 草料架：木架 + 干草
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 3, y0 + 8, T - 6, 12, '#c8a06a')
        px(d, x0 + 3, y0 + 8, T - 6, 2, '#e0c48a')
        for i in range(4):
            px(d, x0 + 4, y0 + 12 + i * 2, T - 8, 1, '#a8834f')
        px(d, x0 + 2, y0 + 6, 2, 16, '#6d5236')
        px(d, x0 + T - 4, y0 + 6, 2, 16, '#6d5236')
    elif ch == 'F':                       # 野花
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        for i, c in enumerate(('#e8e0d0', '#f0c96a', '#d9625a')):
            px(d, x0 + 6 + i * 5, y0 + 9 + (i % 2) * 3, 3, 3, c)
            px(d, x0 + 7 + i * 5, y0 + 12 + (i % 2) * 3, 1, 4, '#3d6b33')
    elif ch == 'G':                       # 蘑菇
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 11, y0 + 14, 4, 8, '#e8e0d0')
        px(d, x0 + 7, y0 + 9, 12, 6, '#b5563f')
        px(d, x0 + 9, y0 + 10, 3, 2, '#f0c9a8')
    elif ch == 'R':                       # 岩石
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))
        px(d, x0 + 5, y0 + 10, 16, 11, '#8f8a80')
        px(d, x0 + 5, y0 + 10, 16, 3, '#a8a49a')
        px(d, x0 + 8, y0 + 13, 5, 3, '#7b766c')
    elif ch in '^':
        px(d, x0, y0, T, T, rgb('#c9a76a'))
        px(d, x0 + 3, y0 + 4, T - 6, T - 8, '#42301f')
        px(d, x0 + 9, y0 + 7, 4, 9, rgb('#c9a76a'))
        px(d, x0 + 6, y0 + 8, 10, 3, rgb('#c9a76a'))
    else:
        px(d, x0, y0, T, T, rgb(GRASS_C[0]))


def render(g, out="p3a-pasture.png"):
    W, H = PW * T, PH * T
    img = Image.new("RGB", (W + 300, H + 118), BG)
    d = ImageDraw.Draw(img)
    d.text((22, 12), "后山草场 · 24 × 18 格", font=font(20), fill=INK)
    d.text((22, 40), "从农场 (12,1) 的山道进来；牛/鸡白天在这里吃草，晚上回圈", font=font(11, False), fill=SUB)
    ox, oy = 22, 60
    px(d, ox - 4, oy - 4, W + 8, H + 8, rgb('#3a2a1c'))
    # 地块
    for y in range(PH):
        for x in range(PW):
            tile(d, g[y][x], x, y, ox, oy)
    # 小棚（建筑块）
    xs = [x for y in range(PH) for x in range(PW) if g[y][x] == 'S']
    ys = [y for y in range(PH) for x in range(PW) if g[y][x] == 'S']
    if xs:
        bx, by = ox + min(xs) * T, oy + min(ys) * T
        bw, bh = (max(xs) - min(xs) + 1) * T, (max(ys) - min(ys) + 1) * T
        px(d, bx, by, bw, bh, rgb(SHED_WALL))
        px(d, bx, by, bw, int(bh * 0.46), rgb(SHED_ROOF))
        px(d, bx, by, bw, 3, rgb('#8f6b47'))
        px(d, bx, by, bw, 3, rgb('#483426'))
        px(d, bx, by + bh - 3, bw, 3, rgb('#483426'))
        px(d, bx, by, 3, bh, rgb('#483426'))
        px(d, bx + bw - 3, by, 3, bh, rgb('#483426'))
        for y in range(PH):
            for x in range(PW):
                if g[y][x] == 'd':
                    tx, ty = ox + x * T, oy + y * T
                    px(d, tx + 5, ty + 4, T - 10, T - 6, '#5e4526')
                    px(d, tx + 5, ty + 4, T - 10, 2, '#3a2a1c')
    # 标注
    d.ellipse([ox + 11 * T + T // 2 - 12, oy + 16 * T + T // 2 - 12,
               ox + 11 * T + T // 2 + 12, oy + 16 * T + T // 2 + 12],
              fill=PAPER, outline=INK, width=3)
    d.text((ox + 11 * T + T // 2, oy + 16 * T + T // 2), "↑", font=font(14), fill=INK, anchor="mm")
    # 面板
    pxn = W + 36
    d.text((pxn, oy), "规则", font=font(13), fill=INK)
    ty = oy + 22
    for line in ("· 唯一入口 (11,17) → 农场 (12,1)",
                 "· 围栏闸门 (7,9)，水槽 (5..6,4)",
                 "· 草料架 (9,7..8)：补充饲料",
                 "· 小棚门 (16,6)：工具/避雨",
                 "· 采集：野花 ×2、蘑菇 ×2",
                 "· 放牧不减打字量，只减体力",
                 "· 场内最远 24 步（< 一屏 26）"):
        d.text((pxn, ty), line, font=font(10, False), fill=(70, 58, 44))
        ty += 17
    img.save(os.path.join(HERE, out))
    print("saved", out, img.size)


def validate(g):
    walkch = ',.^'
    W, H = PW, PH
    start = (11, PH - 2)
    assert g[start[1]][start[0]] in walkch
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and g[ny][nx] in walkch:
                seen.add((nx, ny))
                q.append((nx, ny))
    allw = {(x, y) for y in range(H) for x in range(W) if g[y][x] in walkch}
    print(f"\n=== 后山草场 {W}x{H} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    # 门
    fronts = [(16 + dx, 6 + dy) for dx, dy in ((0, 1), (1, 0), (-1, 0), (0, -1))
              if g[6 + dy][16 + dx] in walkch]
    print(f"小棚门 (16,6) → 门前 {fronts} {'OK' if fronts else '死门'}")
    # 采集点
    for ch in 'FG':
        pts = [(x, y) for y in range(H) for x in range(W) if g[y][x] == ch]
        for (x, y) in pts:
            adj = sum(1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (x + dx, y + dy) in seen)
            print(f"  采集点 {ch} ({x},{y}) 可站邻格 {adj}")
    # 最远步数
    dist = {start: 0}
    q = [start]
    while q:
        nxt = []
        for (x, y) in q:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dist and g[ny][nx] in walkch:
                    dist[(nx, ny)] = dist[(x, y)] + 1
                    nxt.append((nx, ny))
        q = nxt
    print(f"  最远步数 {max(dist.values())}（到闸门 (7,9)：{dist.get((7,9))}，到小棚门 {dist.get((16,7))}）")
    return len(allw - seen) == 0


def ascii_dump(g):
    W = PW
    lines = ["    " + "".join(str(x // 10 % 10) if x % 5 == 0 else " " for x in range(W)),
             "    " + "".join(str(x % 10) if x % 5 == 0 else " " for x in range(W))]
    lines += [f"{y:>2}  " + "".join(r) for y, r in enumerate(g)]
    open(os.path.join(HERE, "p3a-ascii.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    g = build_pasture()
    validate(g)
    ascii_dump(g)
    render(g)
