# -*- coding: utf-8 -*-
"""
P2 修订 R1：室内一屋一屏（26×15 满屏）+ 镇子扩容到 40×30 / 9 栋
复用 gen-p2.py 的画法与调色板（它再复用 gen-maps.py）。
输出：p2b-town.png / p2b-rooms.png / p2b-room-screen.png / town40-ascii.txt
"""
import os
import sys
import importlib.util
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
P2 = os.path.join(HERE, "gen-p2.py")
spec = importlib.util.spec_from_file_location("p2", P2)
p2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p2)

gm = p2.gm
px = p2.px
rgb = p2.rgb
font = p2.font
INK = p2.INK
PAPER = p2.PAPER
BG = p2.BG
SUB = p2.SUB
ground = p2.ground
h = gm.h

# ---------------------------------------------------------------- 镇子 40x30
TW, TH = 40, 30
# 新建筑字符：E 学校 / X 教堂 / V 村长家
gm.BUILD_ROOF.update({'E': '#6a7f9a', 'X': '#8a7fa8', 'V': '#7a6a5a'})
gm.BUILD_WALL.update({'E': '#e2dccb', 'X': '#e6e0d2', 'V': '#dfd3bd'})
gm.BUILD_CHARS = set(gm.BUILD_ROOF)


def build_town40():
    g = [[',' for _ in range(TW)] for _ in range(TH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if 0 <= x < TW and 0 <= y < TH:
                    g[y][x] = ch

    def put(x, y, ch):
        if 0 <= x < TW and 0 <= y < TH:
            g[y][x] = ch

    # 外围树林
    fill(0, 0, TW - 1, 1, 't')
    fill(0, TH - 1, TW - 1, TH - 1, 't')
    for y in range(2, TH - 1):
        put(0, y, 't'); put(1, y, 't'); put(TW - 2, y, 't'); put(TW - 1, y, 't')

    # 路网：纵轴 + 北街 + 南街 + 南巷
    fill(19, 1, 20, 28, '.')
    fill(3, 10, 36, 11, '.')
    fill(3, 21, 36, 22, '.')
    fill(15, 28, 20, 28, '.')
    # 广场（盖住纵轴与北街的交叉）
    fill(13, 6, 22, 15, '=')

    # 北区 4 栋（门全朝南）
    fill(4, 4, 9, 7, 'G'); put(6, 7, 'd')        # 杂货店
    fill(12, 2, 15, 5, 'R'); put(13, 5, 'd')     # 民居一
    fill(23, 2, 26, 5, 'R'); put(24, 5, 'd')     # 民居二
    fill(30, 4, 35, 7, 'F'); put(32, 7, 'd')     # 铁匠铺

    # 中区 4 栋
    fill(4, 13, 10, 18, 'X'); put(7, 18, 'd')    # 教堂
    fill(24, 12, 30, 17, 'E'); put(26, 17, 'd')  # 学校
    fill(32, 13, 37, 18, 'I'); put(34, 18, 'd')  # 酒馆
    fill(13, 17, 17, 20, 'K'); put(15, 20, 'd')  # 诊所

    # 南区 1 栋（走南巷，安静角落）
    fill(14, 24, 18, 27, 'V'); put(16, 27, 'd')  # 村长家

    # 门前小路
    for y in (8, 9):
        put(6, y, '.')
    for y in (8, 9):
        put(32, y, '.')
    for y in (19, 20):
        put(7, y, '.')
    for y in (18, 19, 20):
        put(26, y, '.')
    for y in (19, 20):
        put(34, y, '.')
    # 广场内两户门外不用铺路（广场本身就是石材）

    # 喷泉 2×2（避开纵轴 x=19..20）
    fill(15, 8, 16, 9, 'Q')

    # 装饰
    for tx, ty in ((3, 3), (11, 8), (28, 3), (37, 3), (3, 24), (28, 24),
                   (33, 24), (37, 24), (12, 24), (23, 24)):
        put(tx, ty, 't')
    put(11, 6, 'g'); put(24, 8, 'g')
    for lx, ly in ((8, 10), (31, 11), (14, 21), (25, 22), (11, 12), (23, 12)):
        put(lx, ly, 'l')
    put(21, 13, 'n')

    # 出口
    put(19, 0, '^'); put(20, 0, '^')
    put(19, 29, '>'); put(20, 29, '>')
    return g


TOWN40_ZONES = [
    ("A", 17, 11, "中央广场 + 喷泉", "13..22, 6..15"),
    ("B", 6, 5, "杂货店", "4..9, 4..7"),
    ("C", 32, 5, "铁匠铺", "30..35, 4..7"),
    ("D", 13, 3, "民居一", "12..15, 2..5"),
    ("E", 24, 3, "民居二", "23..26, 2..5"),
    ("F", 7, 15, "教堂", "4..10, 13..18"),
    ("G", 26, 14, "学校", "24..30, 12..17"),
    ("H", 34, 15, "酒馆", "32..37, 13..18"),
    ("I", 15, 18, "诊所", "13..17, 17..20"),
    ("J", 16, 25, "村长家", "14..18, 24..27"),
    ("K", 19, 2, "北门 → 山林", "19..20, 0"),
    ("L", 19, 29, "南门 → 农场", "19..20, 29"),
]


def render_town40():
    g = build_town40()
    out = os.path.join(HERE, "p2b-town.png")
    gm.render(g, TOWN40_ZONES,
              "镇子 · 40 × 30 格（P2-R1：9 栋建筑）",
              "示意图：三个街区 + 一条南巷；所有门仍开在南墙；①~⑨ 见正文门表",
              out, panel_w=392)
    OX, OY, T = 26, 68, 24
    img = Image.open(out).convert("RGB")
    d = ImageDraw.Draw(img)
    doors = [((6, 8), 1), ((13, 6), 2), ((24, 6), 3), ((32, 8), 4),
             ((7, 19), 5), ((26, 18), 6), ((34, 19), 7), ((15, 21), 8), ((16, 28), 9)]
    for (tx, ty), n in doors:
        cx, cy = OX + tx * T + T - 5, OY + ty * T + 5
        d.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], fill=rgb('#2f7fb5'), outline=PAPER, width=2)
        d.text((cx, cy), str(n), font=font(10), fill=PAPER, anchor="mm")
    img.save(out)
    print("saved p2b-town.png", img.size)
    return g


# ---------------------------------------------------------------- 室内：一屋一屏 26×15
RW, RH = 26, 15
DOOR_X = 12                     # 门格 (12,14)，落点 (12,13)
FLOOR = {'w': ('#a8834f', '#b8935d', '#95723f'),
         'W': ('#8f8a80', '#a09a8e', '#7b766c'),
         'e': ('#7a6a52', '#8a7a60', '#6a5a44')}
WALL = '#6b5a46'
WALL_HI = '#7d6b54'
WALL_D = '#42301f'

FC = {'shelf': ('#8a6a45', '#a3815a'), 'counter': ('#7a5a3c', '#8f6b47'),
      'crate': ('#8a6a45', '#a3815a'), 'bed': ('#b5563f', '#e8e0d0'),
      'chest': ('#8a6a45', '#a3815a'), 'stove': ('#5a4b3d', '#8a6a45'),
      'table': ('#8a6a45', '#a3815a'), 'chair': ('#8a6a45', '#a3815a'),
      'cabinet': ('#7a5a3c', '#8f6b47'), 'board': ('#3d4a3a', '#5a6b52'),
      'desk': ('#8a6a45', '#a3815a'), 'trough': ('#8a6a45', '#d9be7a'),
      'hay': ('#c8a06a', '#e0c48a'), 'pen': ('#6d5236', '#8a6a45'),
      'water': ('#3f7fa8', '#5fa0c6'), 'bar': ('#7a5a3c', '#8f6b47'),
      'barrel': ('#6d5236', '#8a6a45'), 'altar': ('#8f8a80', '#b8b3a6'),
      'pew': ('#7a5a3c', '#8f6b47'), 'furnace': ('#4a3a2e', '#e08b2a'),
      'anvil': ('#6b6b70', '#8a8f96'), 'rack': ('#6d5236', '#8a6a45'),
      'press': ('#6d5236', '#8a6a45'), 'mill': ('#8f8a80', '#b8b3a6'),
      'nest': ('#c8a06a', '#e0c48a'), 'perch': ('#6d5236', '#8a6a45'),
      'candle': ('#d9be7a', '#fff0b8'), 'fireplace': ('#5a4b3d', '#e08b2a')}


def draw_furn(d, ox, oy, T, fx, fy, fw, fh, kind):
    c0, c1 = FC[kind]
    tx, ty = ox + fx * T, oy + fy * T
    w, hh = fw * T, fh * T
    px(d, tx, ty, w, hh, rgb(c0))
    px(d, tx, ty, w, 3, rgb(c1))
    px(d, tx, ty, w, 2, rgb(WALL_D))
    px(d, tx, ty + hh - 2, w, 2, rgb(WALL_D))
    px(d, tx, ty, 2, hh, rgb(WALL_D))
    px(d, tx + w - 2, ty, 2, hh, rgb(WALL_D))
    if kind == 'shelf':
        n = max(2, fw)
        for i in range(n):
            cx = tx + 6 + i * (w - 12) // max(1, n - 1)
            px(d, cx, ty + 7, 4, 6, rgb(('#d9625a', '#f0c96a', '#5fa0c6')[i % 3]))
    elif kind == 'counter':
        px(d, tx + 4, ty + hh - 9, w - 8, 2, rgb('#5e4526'))
    elif kind == 'bed':
        px(d, tx + 4, ty + 4, w - 8, hh - 14, rgb('#e8e0d0'))
        px(d, tx + 4, ty + 4, w - 8, 7, rgb('#f4efe2'))
        px(d, tx + 4, ty + hh - 10, w - 8, 4, rgb('#b5563f'))
    elif kind in ('furnace', 'fireplace'):
        px(d, tx + w // 2 - 7, ty + 10, 14, 13, rgb('#e08b2a'))
        px(d, tx + w // 2 - 5, ty + 12, 10, 9, rgb('#f0c96a'))
        px(d, tx + w // 2 - 3, ty + 14, 6, 5, rgb('#fff0b8'))
    elif kind == 'trough':
        px(d, tx + 4, ty + 6, w - 8, 7, rgb('#d9be7a'))
    elif kind == 'hay':
        for i in range(3):
            px(d, tx + 4, ty + 8 + i * 8, w - 8, 2, rgb('#a8834f'))
    elif kind == 'water':
        px(d, tx + 4, ty + 4, w - 8, hh - 8, rgb('#5fa0c6'))
        px(d, tx + 6, ty + 6, w - 12, 3, rgb('#c6e3f0'))
    elif kind == 'board':
        px(d, tx + 4, ty + 4, w - 8, hh - 8, rgb('#2f3a2e'))
        px(d, tx + 8, ty + 8, w - 16, 1, rgb('#9fb3a0'))
        px(d, tx + 8, ty + 12, w - 22, 1, rgb('#9fb3a0'))
    elif kind == 'altar':
        px(d, tx + 4, ty + 4, w - 8, hh - 8, rgb('#cfcabc'))
    elif kind == 'mill':
        px(d, tx + 6, ty + 6, w - 12, hh - 12, rgb('#b8b3a6'))
        px(d, tx + w // 2 - 2, ty + 3, 4, hh - 6, rgb('#7b766c'))
    elif kind == 'press':
        px(d, tx + 6, ty + 6, w - 12, hh - 12, rgb('#8a6a45'))
        px(d, tx + w // 2 - 3, ty + 8, 6, hh - 16, rgb('#42301f'))
    elif kind == 'candle':
        px(d, tx + w // 2 - 1, ty + 5, 2, 9, rgb('#d9be7a'))
        px(d, tx + w // 2 - 2, ty + 2, 5, 3, rgb('#fff0b8'))


def room_walls(parts):
    """返回不可走的墙集合（含隔断）"""
    blocked = set()
    for (o, a, b0, b1) in parts:
        if o == 'v':
            for y in range(b0, b1 + 1):
                blocked.add((a, y))
        else:
            for x in range(b0, b1 + 1):
                blocked.add((x, a))
    return blocked


def room_floor(furn, parts):
    walk = {(x, y) for y in range(2, RH - 1) for x in range(2, RW - 2)}
    for b in room_walls(parts):
        walk.discard(b)
    for (fx, fy, fw, fh, k) in furn:
        for y in range(fy, fy + fh):
            for x in range(fx, fx + fw):
                walk.discard((x, y))
    return walk


def render_room(d, ox, oy, T, floor, furn, parts, title, idx=None):
    base, hi, lo = FLOOR[floor]
    # 墙体剖面：上 2 行 + 左右 2 列 + 下 1 行
    for y in range(RH):
        for x in range(RW):
            tx, ty = ox + x * T, oy + y * T
            if y <= 1:
                px(d, tx, ty, T, T, rgb(WALL))
                px(d, tx, ty, T, 4, rgb(WALL_HI))
                px(d, tx, ty + T - 3, T, 3, rgb(WALL_D))
                # 后墙开窗（固定在 x=5..6 与 x=19..20，# 表示窗框）
                if y == 0 and (x in (5, 6, 19, 20)):
                    px(d, tx + 2, ty + 8, T - 4, T - 12, rgb('#8fa9b8'))
                    px(d, tx + 2, ty + 8, T - 4, 3, rgb('#b9cdd8'))
                    px(d, tx + 2, ty + T - 6, T - 4, 3, rgb(WALL_D))
            elif x <= 1 or x >= RW - 2 or y >= RH - 1:
                px(d, tx, ty, T, T, rgb(WALL))
                px(d, tx, ty, 3, T, rgb(WALL_HI)) if x <= 1 else \
                    px(d, tx + T - 3, ty, 3, T, rgb(WALL_HI))
                px(d, tx, ty + T - 2, T, 2, rgb(WALL_D))
            else:
                px(d, tx, ty, T, T, rgb(base))
                if (x + y) % 2 == 0:
                    px(d, tx + 2, ty + 2, T - 4, 1, rgb(hi))
                    px(d, tx + 2, ty + T - 3, T - 4, 1, rgb(lo))
    # 隔断
    for (o, a, b0, b1) in parts:
        for i in range(b0, b1 + 1):
            x, y = (a, i) if o == 'v' else (i, a)
            tx, ty = ox + x * T, oy + y * T
            px(d, tx, ty, T, T, rgb(WALL))
            px(d, tx, ty, T, 3, rgb(WALL_HI))
            px(d, tx, ty + T - 2, T, 2, rgb(WALL_D))
    # 门
    dx, dy = DOOR_X, RH - 1
    px(d, ox + dx * T + 5, oy + dy * T + 3, T - 10, T - 5, rgb('#5e4526'))
    px(d, ox + dx * T + 5, oy + dy * T + 3, T - 10, 2, rgb('#3a2a1c'))
    # 家具
    for (fx, fy, fw, fh, k) in furn:
        draw_furn(d, ox, oy, T, fx, fy, fw, fh, k)
    # 落点
    lx, ly = ox + DOOR_X * T + T // 2, oy + (RH - 2) * T + T // 2
    d.ellipse([lx - 7, ly - 7, lx + 7, ly + 7], outline=rgb('#2f7fb5'), width=3)
    # 标题
    d.text((ox, oy + RH * T + 8), title, font=font(13), fill=INK)
    if idx is not None:
        d.ellipse([ox + RW * T - 18, oy - 16, ox + RW * T + 4, oy + 6],
                  fill=PAPER, outline=INK, width=2)
        d.text((ox + RW * T - 7, oy - 5), str(idx), font=font(11), fill=INK, anchor="mm")


ROOMS = [
    ("住宅 · 主角小屋", 'w',
     [(2, 2, 6, 3, 'bed'), (2, 11, 1, 1, 'chest'), (20, 2, 3, 2, 'stove'),
      (15, 8, 3, 2, 'table'), (20, 11, 2, 2, 'cabinet'), (17, 5, 1, 1, 'chair')],
     [('v', 13, 2, 5), ('v', 13, 10, 13)]),
    ("杂货店", 'w',
     [(2, 2, 6, 1, 'shelf'), (9, 2, 4, 1, 'shelf'), (14, 2, 4, 1, 'shelf'),
      (19, 2, 3, 1, 'shelf'), (4, 7, 16, 1, 'counter'),
      (2, 10, 2, 2, 'crate'), (21, 10, 2, 2, 'crate')],
     []),
    ("铁匠铺", 'W',
     [(2, 2, 3, 3, 'furnace'), (7, 2, 3, 2, 'anvil'), (12, 2, 4, 2, 'table'),
      (18, 2, 2, 2, 'water'), (2, 10, 3, 1, 'rack'), (21, 10, 2, 2, 'crate')],
     []),
    ("诊所", 'w',
     [(2, 2, 4, 3, 'bed'), (2, 7, 4, 3, 'bed'), (19, 2, 3, 1, 'cabinet'),
      (10, 5, 4, 2, 'desk'), (17, 10, 2, 1, 'chair'), (20, 10, 2, 1, 'chair')],
     []),
    ("酒馆", 'w',
     [(3, 3, 12, 1, 'bar'), (17, 2, 2, 2, 'barrel'), (20, 2, 2, 2, 'barrel'),
      (4, 7, 2, 2, 'table'), (8, 7, 2, 2, 'table'), (13, 7, 2, 2, 'table'),
      (18, 7, 2, 2, 'table')],
     []),
    ("畜舍内", 'e',
     [(2, 2, 20, 1, 'trough'), (2, 4, 1, 9, 'pen'), (21, 4, 1, 9, 'pen'),
      (3, 10, 3, 2, 'hay'), (14, 10, 3, 2, 'hay'), (20, 5, 1, 3, 'water')],
     [('v', 9, 4, 9), ('v', 16, 4, 9)]),
    ("鸡舍内", 'e',
     [(2, 2, 4, 2, 'nest'), (14, 2, 7, 1, 'trough'), (2, 9, 3, 1, 'perch'),
      (7, 9, 3, 1, 'perch'), (2, 12, 2, 1, 'hay')],
     []),
    ("学校", 'w',
     [(3, 2, 10, 1, 'board'), (15, 2, 4, 2, 'desk'),
      (3, 6, 2, 1, 'desk'), (7, 6, 2, 1, 'desk'), (11, 6, 2, 1, 'desk'),
      (15, 6, 2, 1, 'desk'), (19, 6, 2, 1, 'desk'),
      (3, 9, 2, 1, 'desk'), (7, 9, 2, 1, 'desk'), (11, 9, 2, 1, 'desk'),
      (15, 9, 2, 1, 'desk'), (19, 9, 2, 1, 'desk'),
      (21, 12, 2, 1, 'shelf')],
     []),
    ("教堂", 'W',
     [(10, 2, 5, 2, 'altar'), (8, 2, 1, 1, 'candle'), (16, 2, 1, 1, 'candle'),
      (4, 6, 7, 1, 'pew'), (4, 9, 7, 1, 'pew'), (4, 12, 7, 1, 'pew'),
      (14, 6, 7, 1, 'pew'), (14, 9, 7, 1, 'pew'), (14, 12, 7, 1, 'pew')],
     []),
    ("村长家", 'w',
     [(2, 2, 4, 3, 'bed'), (8, 2, 3, 1, 'cabinet'), (12, 2, 5, 2, 'table'),
      (19, 2, 2, 3, 'shelf'), (2, 8, 3, 2, 'fireplace'), (17, 8, 2, 2, 'chair'),
      (17, 11, 3, 2, 'desk')],
     [('v', 14, 6, 13)]),
    ("民居", 'w',
     [(2, 2, 4, 3, 'bed'), (2, 11, 1, 1, 'chest'), (20, 2, 3, 2, 'stove'),
      (15, 8, 3, 2, 'table'), (20, 11, 2, 2, 'cabinet')],
     [('v', 13, 2, 5), ('v', 13, 10, 13)]),
    ("加工棚", 'e',
     [(3, 2, 4, 3, 'press'), (10, 2, 2, 2, 'barrel'), (13, 2, 2, 2, 'barrel'),
      (16, 2, 2, 2, 'barrel'), (20, 2, 3, 3, 'press'), (3, 10, 3, 1, 'rack')],
     []),
    ("风车内部", 'W',
     [(10, 5, 6, 6, 'mill'), (3, 2, 2, 2, 'crate'), (20, 2, 2, 2, 'crate'),
      (3, 11, 2, 2, 'barrel')],
     []),
]


def check_rooms_r1():
    print("\n=== 室内一屋一屏 26×15 ===")
    bad_total = 0
    for i, (name, floor, furn, parts) in enumerate(ROOMS):
        walk = room_floor(furn, parts)
        landing = (DOOR_X, RH - 2)
        assert landing in walk, f"{name} 落点被占"
        seen = {landing}
        q = [landing]
        while q:
            x, y = q.pop()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                p = (x + dx, y + dy)
                if p in walk and p not in seen:
                    seen.add(p)
                    q.append(p)
        dead = sorted(walk - seen)
        bad_total += len(dead)
        print(f"  {i+1:2d}. {name:12s} 地板 {len(walk):3d} 可达 {len(seen):3d} 死角 {len(dead)} {dead[:3]}")
    return bad_total == 0


def render_rooms_sheet(names_idx, out_name, T=24, cols=2):
    picks = [ROOMS[i] for i in names_idx]
    rw, rh = RW * T, RH * T
    pad = 44
    rows = (len(picks) + cols - 1) // cols
    W = pad * 2 + cols * rw + (cols - 1) * 20
    H = 72 + rows * (rh + 46)
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((24, 14), "室内 · 一屋一屏（26 × 15 格 = 1248 × 720px）", font=font(20), fill=INK)
    d.text((24, 42), "上 2 行屋顶剖面 / 左右 2 列墙体剖面 / 下 1 行前墙与门；蓝圈 = 落点 (12,13)",
           font=font(11, False), fill=SUB)
    for k, (name, floor, furn, parts) in enumerate(picks):
        cx, cy = k % cols, k // cols
        ox = pad + cx * (rw + 20)
        oy = 72 + cy * (rh + 46)
        render_room(d, ox, oy, T, floor, furn, parts, name, names_idx[k] + 1)
    img.save(os.path.join(HERE, out_name))
    print("saved", out_name, img.size)


def render_screen_mock():
    """整屏模拟：1280×720 画布上放 26×15 的室内，证明刚好一屏"""
    T = 48
    rw, rh = RW * T, RH * T          # 1248 × 720
    img = Image.new("RGB", (1280, 720 + 96), rgb('#1a1410'))
    d = ImageDraw.Draw(img)
    ox = (1280 - rw) // 2
    oy = 0
    room_box = (ox, oy, ox + rw, oy + rh)
    d.rectangle(room_box, fill=rgb('#3a2a1c'))
    name, floor, furn, parts = ROOMS[1]      # 杂货店
    render_room(d, ox, oy, T, floor, furn, parts, "", None)
    d.text((24, 720 + 16), f"1280×720 视口 / 室内 26×15 = {rw}×{rh}px → 左右各 16px 暗边，相机固定不滚动",
           font=font(15), fill=(232, 220, 200))
    d.text((24, 720 + 44), "示例：杂货店（柜台 16 格宽 + 4 组货架 + 2 个货箱）",
           font=font(12, False), fill=(160, 145, 120))
    img.save(os.path.join(HERE, "p2b-room-screen.png"))
    print("saved p2b-room-screen.png", img.size)


def ascii_town40(g):
    W = len(g[0])
    lines = ["    " + "".join(str(x // 10 % 10) if x % 5 == 0 else " " for x in range(W)),
             "    " + "".join(str(x % 10) if x % 5 == 0 else " " for x in range(W))]
    lines += [f"{y:>2}  " + "".join(r) for y, r in enumerate(g)]
    open(os.path.join(HERE, "town40-ascii.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))


def validate_town40(g):
    walk_c = set(',.=>^=')
    W, H = len(g[0]), len(g)
    start = (19, 12)
    assert g[start[1]][start[0]] in walk_c
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and g[ny][nx] in walk_c:
                seen.add((nx, ny))
                q.append((nx, ny))
    allw = {(x, y) for y in range(H) for x in range(W) if g[y][x] in walk_c}
    print(f"\n=== 镇子 {W}x{H} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    # 门
    doors = [(x, y) for y in range(H) for x in range(W) if g[y][x] == 'd']
    print(f"门 {len(doors)} 扇")
    for (x, y) in doors:
        fronts = [(x + dx, y + dy) for dx, dy in ((0, 1), (1, 0), (-1, 0), (0, -1))
                  if 0 <= x + dx < W and 0 <= y + dy < H
                  and g[y + dy][x + dx] in walk_c and (x + dx, y + dy) in seen]
        print(f"  门({x},{y}) → 门前 {fronts[0] if fronts else '无'} {'OK' if fronts else '死门'}")
    cnt = {}
    for y in range(H):
        for x in range(W):
            cnt[g[y][x]] = cnt.get(g[y][x], 0) + 1
    print("统计：", {k: v for k, v in sorted(cnt.items()) if k != ','})


if __name__ == "__main__":
    town = render_town40()
    validate_town40(town)
    ascii_town40(town)

    check_rooms_r1()
    render_rooms_sheet([1, 7], "p2b-rooms.png")
    render_screen_mock()
