# -*- coding: utf-8 -*-
"""
牧场地图设计稿 v2 / P2 阶段 —— 示意图生成器
复用 v1 的地形与建筑画法（gm），新增：水岸细节 / 室内模板 / 山林 / 矿洞。
输出：p2-pond-orchard.png / p2-interiors.png / p2-town.png / p2-forest.png / p2-mine.png
用法：python gen-p2.py
"""
import os
import sys
import importlib.util
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True          # 不在仓库里留 __pycache__

HERE = os.path.dirname(os.path.abspath(__file__))
V1 = os.path.join(os.path.dirname(HERE), "map-design-v1", "gen-maps.py")

spec = importlib.util.spec_from_file_location("gm", V1)
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

TS = 24
INK = gm.INK
PAPER = gm.PAPER
BG = gm.BG
SUB = gm.SUB
px = gm.px
rgb = gm.rgb
font = gm.font

# ---------------------------------------------------------------- 新地形（追加进调色板）
gm.PAL.update({
    ':': ('#4f4438', '#5d5143', '#413830'),   # 矿洞地面
    '%': ('#3a3128', '#473c31', '#2d251e'),   # 矿洞岩壁
    ':' : ('#4f4438', '#5d5143', '#413830'),
    'w': ('#8a6a45', '#a3815a', '#6d5236'),   # 木地板（室内）
    'W': ('#8f8a80', '#a09a8e', '#7b766c'),   # 石地板（室内）
})
ORE = {'o': ('#b06a3c', '#d08a58'), 'i': ('#8a8f96', '#b9bdc4'), 'g': ('#d9b03c', '#f0cc6a')}
DOOR_C = '#5e4526'

Z = {}   # 记录校验信息


# ---------------------------------------------------------------- 自定义字符绘制
def draw_char(d, ch, x0, y0):
    """矿洞 / 山林 / 室内的特有字符；返回 True 表示已处理"""
    if ch in ORE:                                   # 矿点：嵌在岩壁上的矿脉
        base, hi = ORE[ch]
        gm.draw_ground(d, '%', 0, 0, x0, y0)
        px(d, x0 + 4, y0 + 4, 16, 16, rgb('#2d251e'))
        px(d, x0 + 5, y0 + 5, 14, 14, rgb(base))
        px(d, x0 + 5, y0 + 5, 14, 3, rgb(hi))
        px(d, x0 + 7, y0 + 14, 4, 3, rgb('#2d251e'))
        px(d, x0 + 15, y0 + 15, 3, 3, rgb('#2d251e'))
        return True
    if ch == 'x':                                   # 火把（岩壁上的）
        gm.draw_ground(d, '%', 0, 0, x0, y0)
        px(d, x0 + 11, y0 + 10, 3, 11, rgb('#54402c'))
        px(d, x0 + 8, y0 + 4, 9, 7, rgb('#e08b2a'))
        px(d, x0 + 9, y0 + 3, 7, 5, rgb('#f0c96a'))
        px(d, x0 + 11, y0 + 5, 3, 3, rgb('#fff0b8'))
        return True
    if ch == 'v':                                   # 下层梯子
        gm.draw_ground(d, ':', 0, 0, x0, y0)
        px(d, x0 + 7, y0 + 2, 3, 20, rgb('#8a6a45'))
        px(d, x0 + 14, y0 + 2, 3, 20, rgb('#8a6a45'))
        for i in range(4):
            px(d, x0 + 7, y0 + 4 + i * 5, 10, 2, rgb('#a3815a'))
        px(d, x0 + 4, y0 + 2, 16, 2, rgb('#42301f'))
        return True
    if ch == 'u':                                   # 上山口
        gm.draw_ground(d, ':', 0, 0, x0, y0)
        px(d, x0 + 4, y0 + 4, 16, 16, rgb('#c9a76a'))
        px(d, x0 + 4, y0 + 4, 16, 2, rgb('#42301f'))
        px(d, x0 + 9, y0 + 7, 6, 10, rgb('#42301f'))
        px(d, x0 + 7, y0 + 11, 10, 3, rgb('#42301f'))
        return True
    if ch == 'B':                                   # 野莓丛
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        px(d, x0 + 4, y0 + 10, 16, 9, rgb('#3d6b33'))
        px(d, x0 + 6, y0 + 8, 12, 4, rgb('#4f8a3e'))
        for dx, dy in ((7, 12), (12, 13), (10, 15)):
            px(d, x0 + dx, y0 + dy, 2, 2, rgb('#c8443a'))
        return True
    if ch == 'U':                                   # 蘑菇
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        px(d, x0 + 10, y0 + 13, 4, 8, rgb('#e8e0d0'))
        px(d, x0 + 6, y0 + 8, 12, 6, rgb('#b5563f'))
        px(d, x0 + 8, y0 + 9, 3, 2, rgb('#f0c9a8'))
        return True
    if ch == 'C':                                   # 枯枝堆
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        for i, (dx, dy, wd) in enumerate(((5, 12, 14), (7, 16, 11), (6, 9, 9))):
            px(d, x0 + dx, y0 + dy, wd, 2, rgb('#8a6a45'))
        px(d, x0 + 9, y0 + 8, 2, 10, rgb('#6d5236'))
        return True
    if ch == 'l':                                   # 路灯（农场局部图会用到）
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        px(d, x0 + 11, y0 + 9, 2, 11, rgb('#5e4526'))
        px(d, x0 + 8, y0 + 3, 8, 6, rgb('#f0c96a'))
        px(d, x0 + 9, y0 + 4, 6, 4, rgb('#ffe9a8'))
        return True
    if ch == 's':                                   # 树桩
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        px(d, x0 + 7, y0 + 11, 10, 8, rgb('#6b4f33'))
        px(d, x0 + 7, y0 + 11, 10, 2, rgb('#8a6a45'))
        px(d, x0 + 10, y0 + 13, 4, 3, rgb('#54402c'))
        return True
    if ch in '>^':                                  # 场景出口
        gm.draw_ground(d, ',', 0, 0, x0, y0)
        px(d, x0 + 3, y0 + 4, 18, 15, rgb('#c9a76a'))
        px(d, x0 + 3, y0 + 4, 18, 2, rgb('#42301f'))
        px(d, x0 + 3, y0 + 17, 18, 2, rgb('#42301f'))
        if ch == '>':
            px(d, x0 + 10, y0 + 7, 4, 7, rgb('#42301f'))
            px(d, x0 + 7, y0 + 12, 10, 3, rgb('#42301f'))
        else:
            px(d, x0 + 10, y0 + 7, 4, 7, rgb('#42301f'))
            px(d, x0 + 7, y0 + 8, 10, 3, rgb('#42301f'))
        return True
    return False


def ground(d, ch, x, y, x0, y0):
    if draw_char(d, ch, x0, y0):
        return
    if ch in ',.~_#f=:%wW':
        gm.draw_ground(d, ch, x, y, x0, y0)
    elif ch == 't':
        gm.draw_tree(d, x0, y0)
    elif ch == 'A':
        gm.draw_tree(d, x0, y0, fruit=True)
    else:
        gm.draw_ground(d, ',', x, y, x0, y0)


# ---------------------------------------------------------------- 池塘 / 果园（农场局部）
POND_CROP = (2, 20, 35, 28)     # x0,y0,x1,y1（含）
FISH_SPOTS = [(7, 22, "①"), (3, 25, "②"), (7, 28, "③")]
ORCHARD = [(25, 23), (28, 23), (31, 23), (26, 25), (29, 25), (32, 25)]


def render_pond_orchard():
    g = gm.build_farm()
    x0, y0, x1, y1 = POND_CROP
    w, h = x1 - x0 + 1, y1 - y0 + 1
    T = 48                     # 2× 放大（整数倍，1px 细节不糊）
    # 先按 24px 铺一遍，再整体最近邻放大
    tile = Image.new("RGB", (w * 24, h * 24), (0, 0, 0))
    td = ImageDraw.Draw(tile)
    for yy in range(y0, y1 + 1):
        for xx in range(x0, x1 + 1):
            ground(td, g[yy][xx], xx, yy, (xx - x0) * 24, (yy - y0) * 24)
    tile = tile.resize((w * T, h * T), Image.NEAREST)

    mw, mh = w * T, h * T
    img = Image.new("RGB", (mw + 300, mh + 118), BG)
    d = ImageDraw.Draw(img)
    d.text((22, 12), "池塘 · 果园（农场西南 / 东南局部，2× 放大）", font=font(20), fill=INK)
    d.text((22, 40), "每格 48px；格坐标见右侧面板", font=font(11, False), fill=SUB)
    ox, oy = 22, 64
    px(d, ox - 4, oy - 4, mw + 8, mh + 8, rgb('#3a2a1c'))
    img.paste(tile, (ox, oy))
    # 钓位
    for (fx, fy, label) in FISH_SPOTS:
        cx, cy = ox + (fx - x0) * T + T // 2, oy + (fy - y0) * T + T // 2
        d.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=PAPER, outline=INK, width=3)
        d.text((cx, cy), label, font=font(14), fill=INK, anchor="mm")
    # 抛竿方向
    for a, b in [((7, 22), (7, 23)), ((3, 25), (4, 25)), ((7, 28), (7, 27))]:
        ax = ox + (a[0] - x0) * T + T // 2
        ay = oy + (a[1] - y0) * T + T // 2
        bx = ox + (b[0] - x0) * T + T // 2
        by = oy + (b[1] - y0) * T + T // 2
        d.line([(ax, ay), (bx, by)], fill=rgb('#d0453a'), width=4)
    # 果树编号
    for i, (tx_, ty_) in enumerate(ORCHARD):
        cx = ox + (tx_ - x0) * T + T - 8
        cy = oy + (ty_ - y0) * T + 8
        d.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], fill=rgb('#2f7fb5'), outline=PAPER, width=2)
        d.text((cx, cy), str(i + 1), font=font(10), fill=PAPER, anchor="mm")
    # 面板
    pxn = mw + 40
    d.text((pxn, oy), "钓位", font=font(14), fill=INK)
    ty = oy + 24
    for a, b in [("① (7,22) 北岸", "面朝下，落点 (7,23)"),
                 ("② (3,25) 西岸", "面朝右，落点 (4,25)"),
                 ("③ (7,28) 南岸", "面朝上，落点 (7,27)")]:
        d.text((pxn, ty), a, font=font(11), fill=(70, 58, 44))
        d.text((pxn, ty + 14), b, font=font(10, False), fill=SUB)
        ty += 36
    ty += 6
    d.text((pxn, ty), "果树（行距 2 / 列距 3）", font=font(14), fill=INK)
    ty += 22
    for i, (tx_, ty_) in enumerate(ORCHARD):
        d.text((pxn, ty), f"{i+1}. ({tx_},{ty_})", font=font(11, False), fill=(70, 58, 44))
        ty += 17
    ty += 8
    d.text((pxn, ty), "规则", font=font(14), fill=INK)
    for line in ("· 钓位必须是可站立沙岸", "· 且 4 邻里有水面", "· 树下 4 邻格可站，树格阻挡",
                 "· 东岸 (12,25) 留空给 P3"):
        ty += 17
        d.text((pxn, ty), line, font=font(10, False), fill=(70, 58, 44))
    img.save(os.path.join(HERE, "p2-pond-orchard.png"))
    print("saved p2-pond-orchard.png", img.size)
    return g


# ---------------------------------------------------------------- 山林 24x18
FW, FH = 24, 18


def build_forest():
    g = [['t' for _ in range(FW)] for _ in range(FH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                g[y][x] = ch

    def put(x, y, ch):
        g[y][x] = ch

    fill(2, 2, FW - 3, FH - 3, ',')
    # 山路（2 格宽，两个折弯）
    fill(11, 8, 12, FH - 2, '.')
    fill(11, 8, 14, 9, '.')
    fill(13, 2, 14, 9, '.')
    # 采集点
    put(10, 13, 'B')
    put(13, 11, 'U')
    put(12, 5, 'C')
    put(15, 5, 'C')
    # 矿洞口
    fill(12, 0, 15, 1, '%')
    put(13, 1, 'u')
    put(14, 1, 'u')
    # 出口
    put(11, FH - 1, '>')
    put(12, FH - 1, '>')

    # 林地散布：离路 ≥3 格才种树，保证路 + 2 格缓冲区始终通透
    path = [(x, y) for y in range(FH) for x in range(FW) if g[y][x] == '.']
    dist = {p: 0 for p in path}
    q = list(path)
    while q:
        nxt = []
        for (x, y) in q:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < FW and 0 <= ny < FH and (nx, ny) not in dist:
                    dist[(nx, ny)] = dist[(x, y)] + 1
                    nxt.append((nx, ny))
        q = nxt
    for y in range(FH):
        for x in range(FW):
            if g[y][x] != ',':
                continue
            d0 = dist.get((x, y), 99)
            if d0 >= 3 and gm.h(x, y, 7) % 3 == 0:
                put(x, y, 't')

    # 被树围死的草地回填成树：保证"可走 == 可达"，不产生看得见走不进的死角
    walkch = ',.u>'
    start = (11, FH - 2)
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < FW and 0 <= ny < FH and (nx, ny) not in seen and g[ny][nx] in walkch:
                seen.add((nx, ny))
                q.append((nx, ny))
    for y in range(FH):
        for x in range(FW):
            if g[y][x] == ',' and (x, y) not in seen:
                put(x, y, 't')
    return g


# ---------------------------------------------------------------- 矿洞 32x24
MW, MH = 32, 24


def build_mine(seed=0):
    g = [['%' for _ in range(MW)] for _ in range(MH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                g[y][x] = ch

    def put(x, y, ch):
        g[y][x] = ch

    # 入口厅 + 主竖廊
    fill(13, 2, 18, 6, ':')
    fill(15, 6, 16, 14, ':')
    # 西大厅 / 东大厅
    fill(5, 10, 13, 17, ':')
    fill(18, 10, 26, 17, ':')
    fill(13, 13, 14, 14, ':')
    fill(17, 13, 18, 14, ':')
    # 南廊 + 下层口
    fill(15, 14, 16, 20, ':')
    fill(14, 19, 17, 21, ':')
    put(15, 20, 'v')
    put(16, 20, 'v')
    # 上山口
    put(15, 1, 'u')
    put(16, 1, 'u')
    # 矿点：岩壁里、且贴着地面的格子
    floors = {(x, y) for y in range(MH) for x in range(MW) if g[y][x] == ':'}
    cand = []
    for (x, y) in floors:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < MW and 0 <= ny < MH and g[ny][nx] == '%':
                cand.append((nx, ny))
    cand = sorted(set(cand))
    kinds = ['o', 'i', 'g']
    for idx, (x, y) in enumerate(cand):
        k = gm.h(x, y, seed)
        if k % 5 not in (0, 1):
            continue
        g[y][x] = kinds[k % 3]
    # 火把（岩壁）
    for (x, y) in cand[::37]:
        if g[y][x] == '%':
            g[y][x] = 'x'
    return g


# ---------------------------------------------------------------- 通用渲染
def render(grid, title, subtitle, out, notes=None, badges=None, T=TS):
    w, h = len(grid[0]), len(grid)
    mw, mh = w * T, h * T
    panel = 300 if notes else 0
    img = Image.new("RGB", (26 * 2 + mw + panel, 26 * 2 + mh + 70), BG)
    d = ImageDraw.Draw(img)
    d.text((26, 10), title, font=font(21), fill=INK)
    d.text((26, 38), subtitle, font=font(11, False), fill=SUB)
    ox, oy = 26, 68
    px(d, ox - 4, oy - 4, mw + 8, mh + 8, rgb('#3a2a1c'))
    for y in range(h):
        for x in range(w):
            ground(d, grid[y][x], x, y, ox + x * T, oy + y * T)
    if badges:
        for key, bx, by in badges:
            cx = ox + bx * T + T // 2
            cy = oy + by * T + T // 2
            d.ellipse([cx - 11, cy - 11, cx + 11, cy + 11], fill=PAPER, outline=INK, width=2)
            d.text((cx, cy), key, font=font(13), fill=INK, anchor="mm")
    for x in range(0, w, 5):
        d.text((ox + x * T + 1, oy + mh + 5), str(x), font=font(9, False), fill=(150, 130, 106))
    for y in range(0, h, 5):
        d.text((ox - 17, oy + y * T + 6), str(y), font=font(9, False), fill=(150, 130, 106))
    if notes:
        pxn = ox + mw + 24
        px(d, pxn, oy - 4, panel - 10, mh + 8, PAPER)
        px(d, pxn, oy - 4, panel - 10, 3, INK)
        px(d, pxn, oy - 4, 3, mh + 8, INK)
        ty = oy + 8
        for head, lines in notes:
            d.text((pxn + 12, ty), head, font=font(13), fill=INK)
            ty += 21
            for ln in lines:
                d.text((pxn + 12, ty), ln, font=font(10, False), fill=(70, 58, 44))
                ty += 15
            ty += 9
    img.save(os.path.join(HERE, out))
    print("saved", out, img.size)


# ---------------------------------------------------------------- 校验
def flood(grid, start, walk):
    W, H = len(grid[0]), len(grid)
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and walk(grid[ny][nx], nx, ny):
                seen.add((nx, ny))
                q.append((nx, ny))
    return seen


def dist_max(grid, start, walk):
    W, H = len(grid[0]), len(grid)
    dist = {start: 0}
    q = [start]
    while q:
        nxt = []
        for (x, y) in q:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in dist and walk(grid[ny][nx], nx, ny):
                    dist[(nx, ny)] = dist[(x, y)] + 1
                    nxt.append((nx, ny))
        q = nxt
    return dist


def check_forest(g):
    walk_c = set(',.>u')
    walk = lambda ch, x, y: ch in walk_c
    start = (11, FH - 2)
    seen = flood(g, start, walk)
    allw = {(x, y) for y in range(FH) for x in range(FW) if g[y][x] in walk_c}
    print(f"\n=== 山林 {FW}x{FH} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    for ch in 'BUC':
        pts = [(x, y) for y in range(FH) for x in range(FW) if g[y][x] == ch]
        for p in pts:
            adj = [(p[0] + dx, p[1] + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                   if (p[0] + dx, p[1] + dy) in seen]
            print(f"  采集点 {ch} {p} 可站邻格 {len(adj)}")
    d = dist_max(g, start, walk)
    print(f"  最远步数 {max(d.values())}（入口→矿洞口 {d.get((13,1), d.get((14,1), '?'))}）")
    return len(allw - seen) == 0


def check_mine(g):
    walk = lambda ch, x, y: ch in ':v'
    start = (15, 2)
    seen = flood(g, start, walk)
    allw = {(x, y) for y in range(MH) for x in range(MW) if g[y][x] in ':v'}
    print(f"\n=== 矿洞 {MW}x{MH} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    ores = [(x, y, g[y][x]) for y in range(MH) for x in range(MW) if g[y][x] in ORE]
    bad = []
    for (x, y, ch) in ores:
        adj = [(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
               if (x + dx, y + dy) in seen]
        if not adj:
            bad.append((x, y, ch))
    print(f"矿点 {len(ores)} 个，无可站邻格 {len(bad)} {bad[:6]}")
    d = dist_max(g, start, walk)
    print(f"  最远步数 {max(d.values())}，下层梯 {d.get((15, 20))}，西厅角 {d.get((5, 17))}，东厅角 {d.get((26, 17))}")
    return len(allw - seen) == 0 and not bad


def check_fish(g):
    print("\n=== 钓位 ===")
    ok = True
    for (fx, fy, label) in FISH_SPOTS:
        ch = g[fy][fx]
        water = [(fx + dx, fy + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                 if g[fy + dy][fx + dx] == '~']
        st = ch in '_,'
        ok = ok and st and water
        print(f"  {label} ({fx},{fy}) 格={ch!r} 可站={st} 邻水={water}")
    for i, (tx, ty) in enumerate(ORCHARD):
        around = [(tx + dx, ty + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                  if gm.walkable(g[ty + dy][tx + dx])]
        print(f"  果树{i+1} ({tx},{ty}) 可站邻格 {len(around)}")
    return ok


if __name__ == "__main__":
    farm = render_pond_orchard()
    check_fish(farm)


    forest = build_forest()
    render(forest, "山林 · 24 × 18 格",
           "示意图：镇子北门进来，单一路径向北通往矿洞；3 处采集点贴着路边",
           "p2-forest.png",
           notes=[("路线", ["南口 (11..12,17) → 北矿洞口 (13..14,1)",
                           "两个折弯，2 格宽，无岔路",
                           "单程约 16 格，一屏半"]),
                  ("采集点", ["B 野莓丛 (10,13)", "U 蘑菇 (13,11)",
                              "C 枯枝堆 (9,5) (15,5)"]),
                  ("规则", ["采集点必须 4 邻有路", "树/灌木一律阻挡", "不设隐藏小路（P2）"])])
    check_forest(forest)

    mine = build_mine(0)
    render(mine, "矿洞 第 1 层 · 32 × 24 格",
           "示意图：入口厅 → 南北主廊 → 东西两个大厅；矿点全部嵌在岩壁里，站在相邻地面敲",
           "p2-mine.png",
           notes=[("结构", ["入口 (15..16,1) 通山林", "主廊 2 格宽（x=15..16）",
                            "西厅 9×8 / 东厅 9×8", "下层梯 (15..16,20)"]),
                  ("矿点规则", ["矿点 = 岩壁格，不可站", "必须 4 邻有可达地面",
                                "一格矿点 = 3 连打一次", "敲完变普通岩壁（可再生）"]),
                  ("矿种", ["铜 o（橙棕）/ 铁 i（灰白）/ 金 g（金黄）",
                            "本层三色都有，深层按比例提高"])])
    check_mine(mine)
