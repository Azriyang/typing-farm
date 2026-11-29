# -*- coding: utf-8 -*-
"""
牧场地图设计稿 v1 —— 示意图生成器
纯示意图（不是游戏内渲染）：只用整数坐标 + 纯色矩形，保持像素感。
输出：farm.png / town.png / farm-route.png / farm-ascii.txt / town-ascii.txt
用法：python gen-maps.py
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
TS = 24                      # 每格像素（仅示意图用）
BG = (246, 241, 230)
INK = (66, 48, 31)
PAPER = (252, 249, 242)
SUB = (120, 100, 78)

FONT_B = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_R = r"C:\Windows\Fonts\msyh.ttc"


def font(size, bold=True):
    try:
        return ImageFont.truetype(FONT_B if bold else FONT_R, size)
    except Exception:
        return ImageFont.load_default()


def h(x, y, s=0):
    return ((x * 374761393 + y * 668265263 + s * 2246822519) ^ 0x5BF03635) & 0xFFFFFFFF


def rgb(s):
    return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))


# ---------------------------------------------------------------- 调色板（三档明暗）
PAL = {
    ',': ('#6f9e4a', '#7fb157', '#5d8a3c'),   # 草地
    '.': ('#b08657', '#c39a68', '#9a7248'),   # 土路
    '=': ('#9b968b', '#aca79b', '#847f74'),   # 石板
    '~': ('#3f7fa8', '#5fa0c6', '#2f6488'),   # 水面
    '_': ('#d9c48e', '#e6d4a4', '#c8b17a'),   # 沙岸
    '#': ('#7a6650', '#8d7860', '#65523f'),   # 山壁
    '+': ('#8a6a45', '#a3815a', '#6d5236'),   # 木栅栏
    'f': ('#7a5334', '#8d6240', '#664327'),   # 耕地
}

ROOF_DARK = rgb('#483426')
BUILD_ROOF = {'H': '#b5563f', 'B': '#8a5b3a', 'C': '#a05a3c', 'M': '#c8b48c',
              'P': '#7a5a3c', 'G': '#4f7d5a', 'F': '#6b5a52', 'K': '#4a6f8a',
              'I': '#8a6a3c', 'R': '#9a5a4a', 'Q': '#8f8a80'}
BUILD_WALL = {'H': '#e3d5b6', 'B': '#cfae7a', 'C': '#dcc193', 'M': '#d9cdb4',
              'P': '#b9a17c', 'G': '#ddd4c0', 'F': '#c9b9a4', 'K': '#dfd8c8',
              'I': '#d8c9ac', 'R': '#e0d2b6', 'Q': '#b8b3a6'}
BUILD_CHARS = set(BUILD_ROOF)
DOOR_CHARS = set('Dbcdwp')


def px(d, x, y, w, h_, c):
    d.rectangle([x, y, x + w - 1, y + h_ - 1], fill=c)


# ---------------------------------------------------------------- 地形
def draw_ground(d, ch, x, y, x0, y0):
    base, hi, lo = PAL.get(ch, PAL[','])
    px(d, x0, y0, TS, TS, base)
    if ch == ',':
        for i in range(3):
            sx = x0 + 3 + h(x, y, i) % (TS - 6)
            sy = y0 + 3 + h(x, y, i + 9) % (TS - 6)
            px(d, sx, sy, 1, 1, lo)
        if h(x, y, 33) % 3 == 0:
            gx = x0 + 6 + h(x, y, 41) % 10
            gy = y0 + 5 + h(x, y, 43) % 9
            px(d, gx, gy, 1, 3, hi)
            px(d, gx + 1, gy + 1, 1, 2, hi)
    elif ch == '.':
        for i in range(3):
            sx = x0 + 4 + h(x, y, i + 3) % (TS - 8)
            sy = y0 + 4 + h(x, y, i + 13) % (TS - 8)
            px(d, sx, sy, 2, 1, lo)
        if h(x, y, 7) % 4 == 0:
            px(d, x0 + 5, y0 + 5, 3, 2, hi)
    elif ch == '=':
        px(d, x0, y0, TS, 1, lo)
        px(d, x0, y0, 1, TS, lo)
        if h(x, y, 5) % 3 == 0:
            px(d, x0 + 4, y0 + 4, 1, 1, hi)
            px(d, x0 + 14, y0 + 15, 1, 1, hi)
    elif ch == '~':
        px(d, x0, y0 + 5, TS, 2, hi)
        px(d, x0 + 4, y0 + 13, 8, 2, lo)
        px(d, x0 + 14, y0 + 19, 6, 1, hi)
        if h(x, y, 11) % 5 == 0:
            px(d, x0 + 6, y0 + 9, 3, 1, '#c6e3f0')
    elif ch == 'f':
        px(d, x0, y0, TS, 3, hi)
        for i in range(3):
            px(d, x0 + 3 + i * 7, y0 + 4, 2, TS - 6, lo)
        px(d, x0, y0 + TS - 2, 1, 2, lo)
    elif ch == '#':
        px(d, x0, y0, TS, 2, hi)
        for i in range(2):
            sx = x0 + 2 + h(x, y, i) % (TS - 9)
            sy = y0 + 5 + h(x, y, i + 4) % (TS - 11)
            px(d, sx, sy, 5, 4, lo)


def draw_fence(d, x0, y0):
    draw_ground(d, ',', 0, 0, x0, y0)
    px(d, x0 + 1, y0 + 8, TS - 1, 3, '#8a6a45')
    px(d, x0 + 1, y0 + 8, TS - 1, 1, '#a3815a')
    px(d, x0 + 1, y0 + 16, TS - 1, 2, '#8a6a45')
    px(d, x0 + 3, y0 + 5, 3, 13, '#6d5236')
    px(d, x0 + TS - 9, y0 + 5, 3, 13, '#6d5236')


def draw_tree(d, x0, y0, fruit=False):
    draw_ground(d, ',', 0, 0, x0, y0)
    px(d, x0 + 10, y0 + 14, 4, 9, '#54402c')
    px(d, x0 + 10, y0 + 14, 1, 9, '#6b5439')
    # 阶梯状树冠（不用圆/贝塞尔）
    px(d, x0 + 7, y0 + 8, 10, 6, '#3d6b33')
    px(d, x0 + 5, y0 + 10, 14, 5, '#3d6b33')
    px(d, x0 + 4, y0 + 12, 16, 4, '#345c2b')
    px(d, x0 + 7, y0 + 6, 8, 3, '#477a39')
    px(d, x0 + 3, y0 + 4, 4, 2, '#477a39')
    px(d, x0 + 8, y0 + 4, 9, 3, '#4f8a3e')
    px(d, x0 + 5, y0 + 16, 14, 1, '#2b4c24')
    px(d, x0 + 7, y0 + 9, 1, 4, '#5b9a48')
    px(d, x0 + 6, y0 + 11, 2, 1, '#5b9a48')
    if fruit:
        for dx, dy in ((8, 11), (15, 13), (12, 8)):
            px(d, x0 + dx, y0 + dy, 2, 2, '#c8443a')


def draw_building(d, x0, y0, w, h_, roof, wall, roof_h):
    px(d, x0, y0, w, h_, wall)
    px(d, x0, y0, w, roof_h, roof)
    px(d, x0, y0, w, 2, tuple(min(255, c + 24) for c in roof))
    px(d, x0, y0 + roof_h - 2, w, 2, tuple(max(0, c - 28) for c in roof))
    px(d, x0, y0 + roof_h, w, 1, ROOF_DARK)
    px(d, x0, y0, w, 2, ROOF_DARK)
    px(d, x0, y0 + h_ - 2, w, 2, ROOF_DARK)
    px(d, x0, y0, 2, h_, ROOF_DARK)
    px(d, x0 + w - 2, y0, 2, h_, ROOF_DARK)


def building_blocks(grid):
    W, H = len(grid[0]), len(grid)
    seen, out = set(), []
    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            if ch not in BUILD_CHARS or (x, y) in seen:
                continue
            stack, cells = [(x, y)], []
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                cells.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen \
                            and grid[ny][nx] == ch:
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            xs = [c[0] for c in cells]
            ys = [c[1] for c in cells]
            out.append((ch, min(xs), min(ys), max(xs) + 1, max(ys) + 1, cells))
    return out


# ---------------------------------------------------------------- 农场数据 40x30
FW, FH = 40, 30


def build_farm():
    g = [[',' for _ in range(FW)] for _ in range(FH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if 0 <= x < FW and 0 <= y < FH:
                    g[y][x] = ch

    def put(x, y, ch):
        if 0 <= x < FW and 0 <= y < FH:
            g[y][x] = ch

    fill(0, 0, FW - 1, 1, '#')
    for y in range(2, FH):
        put(0, y, 't'); put(1, y, 't'); put(FW - 2, y, 't'); put(FW - 1, y, 't')
    for x in range(2, FW - 2):
        put(x, FH - 1, 't')

    fill(3, 10, 36, 11, '.')
    fill(19, 12, 20, 28, '.')
    fill(3, 20, 36, 21, '.')
    fill(13, 8, 26, 9, '=')

    fill(15, 2, 24, 7, 'H'); put(19, 7, 'D')
    fill(4, 2, 10, 5, 'B'); put(7, 5, 'b')
    fill(28, 2, 34, 5, 'C'); put(31, 5, 'c')

    # 畜舍围栏：上下各留一个开口，门 → 院子 → 主路三级连通
    for x in range(3, 12):
        put(x, 6, '+'); put(x, 9, '+')
    for y in range(6, 10):
        put(3, y, '+'); put(11, y, '+')
    for x in range(4, 11):
        put(x, 7, ','); put(x, 8, ',')
    put(7, 6, ','); put(7, 9, ',')

    for x in range(27, 36):
        put(x, 6, '+'); put(x, 9, '+')
    for y in range(6, 10):
        put(27, y, '+'); put(35, y, '+')
    for x in range(28, 35):
        put(x, 7, ','); put(x, 8, ',')
    put(31, 6, ','); put(31, 9, ',')

    fill(13, 12, 18, 14, 'f')    # A 新手田 6x3 = 18
    fill(5, 13, 10, 18, 'f')     # B 主田   6x6 = 36
    fill(25, 13, 30, 18, 'f')    # C 东田   6x6 = 36

    fill(33, 13, 36, 17, 'M'); put(34, 17, 'w')
    fill(13, 17, 16, 19, 'P'); put(14, 19, 'p')

    fill(4, 23, 11, 27, '~')
    for cx, cy in ((4, 23), (11, 23), (4, 27), (11, 27)):
        put(cx, cy, ',')
    for y in range(22, 29):
        for x in range(3, 13):
            if g[y][x] != '~':
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < FW and 0 <= ny < FH and g[ny][nx] == ',':
                    g[ny][nx] = '_'

    for fx, fy in ((25, 23), (28, 23), (31, 23), (26, 25), (29, 25), (32, 25)):
        put(fx, fy, 'A')

    put(14, 8, 'o')
    put(25, 8, 'm')
    put(23, 9, 'W')
    for lx, ly in ((17, 10), (22, 10), (18, 22), (21, 22)):
        put(lx, ly, 'l')
    put(12, 19, 's'); put(34, 19, 's')
    put(13, 6, 'g'); put(26, 6, 'g')

    put(19, 28, '>'); put(20, 28, '>')
    put(19, 29, '.'); put(20, 29, '.')
    return g


# ---------------------------------------------------------------- 镇子数据 32x26
TW, TH = 32, 26


def build_town():
    g = [[',' for _ in range(TW)] for _ in range(TH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if 0 <= x < TW and 0 <= y < TH:
                    g[y][x] = ch

    def put(x, y, ch):
        if 0 <= x < TW and 0 <= y < TH:
            g[y][x] = ch

    fill(0, 0, TW - 1, 1, 't')
    fill(0, TH - 1, TW - 1, TH - 1, 't')
    for y in range(2, TH - 1):
        put(0, y, 't'); put(1, y, 't'); put(TW - 2, y, 't'); put(TW - 1, y, 't')

    # 三条路：纵轴 + 北街 + 南街；所有门一律开在南墙
    fill(15, 2, 16, 24, '.')
    fill(2, 11, 29, 12, '.')
    fill(2, 21, 29, 22, '.')
    fill(9, 8, 22, 15, '=')

    fill(4, 4, 9, 7, 'G'); put(6, 7, 'd')
    fill(22, 4, 27, 7, 'F'); put(24, 7, 'd')
    fill(4, 16, 9, 20, 'K'); put(6, 20, 'd')
    fill(22, 16, 27, 20, 'I'); put(24, 20, 'd')
    fill(11, 2, 14, 5, 'R'); put(12, 5, 'd')
    fill(17, 2, 20, 5, 'R'); put(18, 5, 'd')

    for y in (8, 9, 10):
        put(6, y, '.')
        put(24, y, '.')
    put(12, 6, '.'); put(12, 7, '.')
    put(18, 6, '.'); put(18, 7, '.')

    fill(12, 9, 13, 10, 'Q')

    # 东侧小公园：树 + 花坛，避开十字路（水的代价太高，镇子只保留广场喷泉）
    for tx, ty in ((28, 8), (30, 8), (29, 9), (28, 14), (30, 13), (29, 15)):
        put(tx, ty, 't')
    put(28, 13, 'g'); put(28, 15, 'g')

    put(20, 14, 'n')
    put(10, 14, 'g'); put(11, 14, 'g')
    for lx, ly in ((8, 13), (23, 12), (14, 7), (17, 7)):
        put(lx, ly, 'l')
    put(12, 14, 's')

    put(15, 1, '^'); put(16, 1, '^')
    put(15, 25, '>'); put(16, 25, '>')
    return g


# ---------------------------------------------------------------- 分区索引
ZONES_FARM = [
    ("A", 19, 4, "住宅 + 信箱/出货/水井", "15..24, 2..7"),
    ("B", 7, 3, "畜舍 + 围栏院子", "4..10, 2..9"),
    ("C", 31, 3, "鸡舍 + 围栏院子", "28..34, 2..9"),
    ("D", 15, 13, "新手田 18 格", "13..18, 12..14"),
    ("E", 7, 15, "主田 36 格", "5..10, 13..18"),
    ("F", 27, 15, "东田 36 格", "25..30, 13..18"),
    ("G", 34, 14, "风车", "33..36, 13..17"),
    ("H", 7, 25, "池塘（钓鱼）", "4..11, 23..27"),
    ("I", 14, 18, "加工棚", "13..16, 17..19"),
    ("J", 28, 24, "果园", "24..32, 23..27"),
    ("K", 19, 27, "南门 → 镇子", "19..20, 28"),
]
ZONES_TOWN = [
    ("A", 15, 11, "中央广场 + 喷泉", "9..22, 8..15"),
    ("B", 6, 5, "杂货店", "4..9, 4..7"),
    ("C", 24, 5, "铁匠铺", "22..27, 4..7"),
    ("D", 12, 3, "民居一", "11..14, 2..5"),
    ("E", 18, 3, "民居二", "17..20, 2..5"),
    ("F", 6, 18, "诊所", "4..9, 16..20"),
    ("G", 24, 18, "酒馆", "22..27, 16..20"),
    ("H", 29, 12, "东侧小公园", "28..30, 8..15"),
    ("I", 15, 23, "南门 → 农场", "15..16, 25"),
    ("J", 15, 2, "北门 → 山林/矿洞", "15..16, 0..1"),
]


def badge_pos(grid, x, y):
    """徽章别压在建筑/水面/门上：就近找一个空地面"""
    banned = set('HBCMPGFKIRQ~+tADbcwpdlomsg')
    W, H = len(grid[0]), len(grid)
    if grid[y][x] not in banned:
        return x, y
    for r in range(1, 7):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and grid[ny][nx] not in banned:
                    return nx, ny
    return x, y


# ---------------------------------------------------------------- 渲染
def render(grid, zones, title, subtitle, out, panel_w=396, route=None, badge_scale=1):
    w, h = len(grid[0]), len(grid)
    mw, mh = w * TS, h * TS
    margin = 26
    cw = margin * 2 + mw + panel_w
    chh = margin * 2 + mh + 60
    img = Image.new("RGB", (cw, chh), BG)
    d = ImageDraw.Draw(img)

    d.text((margin, 10), title, font=font(22), fill=INK)
    d.text((margin, 40), subtitle, font=font(12, False), fill=SUB)

    ox, oy = margin, 68
    px(d, ox - 4, oy - 4, mw + 8, mh + 8, rgb('#3a2a1c'))

    for y in range(h):
        for x in range(w):
            ch = grid[y][x]
            x0, y0 = ox + x * TS, oy + y * TS
            if ch == 't':
                draw_tree(d, x0, y0)
            elif ch == 'A':
                draw_tree(d, x0, y0, fruit=True)
            elif ch == '+':
                draw_fence(d, x0, y0)
            elif ch in ',.~_#f=':
                draw_ground(d, ch, x, y, x0, y0)
            else:
                draw_ground(d, ',', x, y, x0, y0)

    for ch, x0, y0, x1, y1, cells in building_blocks(grid):
        bx, by = ox + x0 * TS, oy + y0 * TS
        bw, bh = (x1 - x0) * TS, (y1 - y0) * TS
        roof, wall = rgb(BUILD_ROOF[ch]), rgb(BUILD_WALL[ch])
        roof_h = max(TS, int(bh * 0.46))
        draw_building(d, bx, by, bw, bh, roof, wall, roof_h)
        for (cx, cy) in cells:
            tx, ty = ox + cx * TS, oy + cy * TS
            if grid[cy][cx] in DOOR_CHARS:
                px(d, tx + 6, ty + 5, TS - 12, TS - 8, rgb('#5e4526'))
                px(d, tx + 6, ty + 5, TS - 12, 2, rgb('#3a2a1c'))
                px(d, tx + TS - 11, ty + 14, 2, 2, rgb('#d9be7a'))
            elif cy * 2 % 3 == 0 and cx % 3 == 1 and ty + 8 < by + bh - 4:
                px(d, tx + 7, ty + 7, 7, 7, rgb('#eee2c2'))
                px(d, tx + 7, ty + 10, 7, 1, rgb('#968468'))
                px(d, tx + 10, ty + 7, 1, 7, rgb('#968468'))

    for y in range(h):
        for x in range(w):
            ch = grid[y][x]
            x0, y0 = ox + x * TS, oy + y * TS
            if ch == 'W':
                draw_ground(d, '=', x, y, x0, y0)
                px(d, x0 + 4, y0 + 6, 16, 13, rgb('#7f7a70'))
                px(d, x0 + 4, y0 + 6, 16, 2, rgb('#a29c90'))
                px(d, x0 + 7, y0 + 9, 10, 7, rgb('#2f6488'))
                px(d, x0 + 7, y0 + 9, 10, 1, rgb('#5fa0c6'))
                px(d, x0 + 4, y0 + 4, 16, 3, rgb('#5e4a34'))
            elif ch == 'o':
                draw_ground(d, '=', x, y, x0, y0)
                px(d, x0 + 3, y0 + 8, 18, 11, rgb('#8a6a45'))
                px(d, x0 + 3, y0 + 8, 18, 2, rgb('#a3815a'))
                px(d, x0 + 6, y0 + 13, 12, 1, rgb('#5e4526'))
            elif ch == 'm':
                draw_ground(d, '=', x, y, x0, y0)
                px(d, x0 + 10, y0 + 12, 3, 9, rgb('#5e4526'))
                px(d, x0 + 5, y0 + 4, 13, 9, rgb('#c8443a'))
                px(d, x0 + 5, y0 + 4, 13, 2, rgb('#d9625a'))
                px(d, x0 + 11, y0 + 8, 2, 4, rgb('#4a2a24'))
            elif ch == 'l':
                px(d, x0 + 11, y0 + 9, 2, 11, rgb('#5e4526'))
                px(d, x0 + 8, y0 + 3, 8, 6, rgb('#f0c96a'))
                px(d, x0 + 9, y0 + 4, 6, 4, rgb('#ffe9a8'))
            elif ch == 's':
                px(d, x0 + 7, y0 + 11, 10, 8, rgb('#6b4f33'))
                px(d, x0 + 7, y0 + 11, 10, 2, rgb('#8a6a45'))
                px(d, x0 + 10, y0 + 13, 4, 3, rgb('#54402c'))
            elif ch == 'g':
                px(d, x0 + 4, y0 + 12, 16, 7, rgb('#8a6a45'))
                px(d, x0 + 4, y0 + 12, 16, 2, rgb('#a3815a'))
                for i, c in enumerate(('#d9625a', '#f0c96a', '#e8e0d0')):
                    px(d, x0 + 6 + i * 4, y0 + 7, 3, 4, rgb(c))
            elif ch == 'n':
                px(d, x0 + 6, y0 + 4, 12, 9, rgb('#8a6a45'))
                px(d, x0 + 6, y0 + 4, 12, 2, rgb('#a3815a'))
                px(d, x0 + 8, y0 + 13, 2, 6, rgb('#5e4526'))
                px(d, x0 + 14, y0 + 13, 2, 6, rgb('#5e4526'))
                px(d, x0 + 8, y0 + 8, 8, 1, rgb('#5e4526'))
                px(d, x0 + 8, y0 + 10, 6, 1, rgb('#5e4526'))
            elif ch == 'Q':
                px(d, x0 + 2, y0 + 2, TS - 4, TS - 4, rgb('#a9a396'))
                px(d, x0 + 5, y0 + 5, TS - 10, TS - 10, rgb('#5fa0c6'))
                px(d, x0 + 10, y0 + 9, 4, 8, rgb('#c6e3f0'))
            elif ch in '>^':
                px(d, x0 + 3, y0 + 3, TS - 6, TS - 6, rgb('#c9a76a'))
                px(d, x0, y0 + 3, 2, TS - 6, rgb('#4a3a28'))
                px(d, x0 + TS - 2, y0 + 3, 2, TS - 6, rgb('#4a3a28'))
                if ch == '>':
                    px(d, x0 + 10, y0 + 8, 4, 9, rgb('#4a3a28'))
                    px(d, x0 + 7, y0 + 10, 8, 4, rgb('#4a3a28'))
                else:
                    px(d, x0 + 10, y0 + 8, 4, 9, rgb('#4a3a28'))
                    px(d, x0 + 7, y0 + 10, 8, 4, rgb('#4a3a28'))

    # 坐标刻度
    for x in range(0, w, 5):
        d.text((ox + x * TS + 1, oy + mh + 6), str(x), font=font(9, False), fill=(150, 130, 106))
    for y in range(0, h, 5):
        d.text((ox - 17, oy + y * TS + 6), str(y), font=font(9, False), fill=(150, 130, 106))
    d.text((ox - 22, oy + mh + 6), "y\\x", font=font(8, False), fill=(150, 130, 106))

    # 分区徽章（避开建筑/水面/门）
    for key, zx, zy, _, _ in zones:
        bx, by = badge_pos(grid, zx, zy)
        cx = ox + bx * TS + TS // 2
        cy = oy + by * TS + TS // 2
        d.ellipse([cx - 11, cy - 11, cx + 11, cy + 11], fill=PAPER, outline=INK, width=2)
        d.text((cx, cy), key, font=font(13), fill=INK, anchor="mm")

    # 右侧面板
    pxn = ox + mw + 26
    pt = oy - 4
    px(d, pxn, pt, panel_w - 18, mh + 8, PAPER)
    px(d, pxn, pt, panel_w - 18, 3, INK)
    px(d, pxn, pt, 3, mh + 8, INK)

    ty = pt + 12
    d.text((pxn + 14, ty), "分区索引", font=font(14), fill=INK)
    ty += 24
    for key, zx, zy, name, cells in zones:
        d.text((pxn + 14, ty), key, font=font(12), fill=rgb('#a04a2c'))
        d.text((pxn + 36, ty), name, font=font(11, False), fill=(60, 50, 38))
        d.text((pxn + 208, ty), cells, font=font(10, False), fill=(140, 124, 104))
        ty += 18

    ty += 10
    d.text((pxn + 14, ty), "地形三档明暗", font=font(13), fill=INK)
    ty += 22
    names = {',': '草地', '.': '土路', '=': '石板', '~': '水面',
             '_': '沙岸', '#': '山壁', '+': '木栅栏', 'f': '耕地'}
    for i, (ch, cols) in enumerate(PAL.items()):
        cx = pxn + 14 + (i % 2) * 176
        cy = ty + (i // 2) * 22
        px(d, cx, cy + 3, 14, 12, rgb(cols[0]))
        px(d, cx, cy + 3, 14, 2, rgb(cols[1]))
        px(d, cx, cy + 13, 14, 2, rgb(cols[2]))
        d.text((cx + 20, cy), names.get(ch, ch), font=font(11, False), fill=(60, 50, 38))

    ty2 = ty + ((len(PAL) + 1) // 2) * 22 + 12
    d.text((pxn + 14, ty2), "建筑与物件", font=font(13), fill=INK)
    ty2 += 22
    objs = [("H", "住宅", BUILD_ROOF['H']), ("B", "畜舍", BUILD_ROOF['B']),
            ("C", "鸡舍", BUILD_ROOF['C']), ("M", "风车", BUILD_ROOF['M']),
            ("P", "加工棚", BUILD_ROOF['P']), ("G", "杂货店", BUILD_ROOF['G']),
            ("F", "铁匠铺", BUILD_ROOF['F']), ("K", "诊所", BUILD_ROOF['K']),
            ("I", "酒馆", BUILD_ROOF['I']), ("R", "民居", BUILD_ROOF['R']),
            ("t", "树林", '#3d6b33'), ("A", "果树", '#3d6b33'),
            ("W", "水井", '#7f7a70'), ("o", "出货箱", '#8a6a45'),
            ("m", "信箱", '#c8443a'), ("l", "路灯", '#f0c96a'),
            ("s", "树桩", '#6b4f33'), ("> ^", "场景出口", '#c9a76a')]
    for i, (ch, name, col) in enumerate(objs):
        cx = pxn + 14 + (i % 2) * 176
        cy = ty2 + (i // 2) * 19
        px(d, cx, cy + 2, 12, 12, rgb(col))
        d.text((cx + 18, cy), f"{ch}  {name}", font=font(11, False), fill=(60, 50, 38))

    if route:
        draw_route(d, ox, oy, route)

    img.save(out)
    print("saved", os.path.basename(out), img.size)


def draw_route(d, ox, oy, route):
    def P(t):
        return (ox + t[0] * TS + TS // 2, oy + t[1] * TS + TS // 2)

    for pts, color, label in route:
        for i in range(len(pts) - 1):
            a, b = P(pts[i]), P(pts[i + 1])
            dx, dy = b[0] - a[0], b[1] - a[1]
            L = max(1.0, (dx * dx + dy * dy) ** 0.5)
            step, k = 12.0, 0
            while k * step < L:
                t0 = k * step / L
                t1 = min(1.0, (k * step + step * 0.55) / L)
                p0 = (a[0] + dx * t0, a[1] + dy * t0)
                p1 = (a[0] + dx * t1, a[1] + dy * t1)
                d.line([p0, p1], fill=(255, 253, 246), width=9)
                d.line([p0, p1], fill=color, width=5)
                k += 1
            # 段末箭头
            ux, uy = dx / L, dy / L
            tip = (a[0] + ux * (L - 12), a[1] + uy * (L - 12))
            s = 10
            left = (tip[0] - ux * s - uy * s * 0.62, tip[1] - uy * s + ux * s * 0.62)
            right = (tip[0] - ux * s + uy * s * 0.62, tip[1] - uy * s - ux * s * 0.62)
            d.polygon([tip, left, right], fill=color)
            d.polygon([(tip[0] + ux * 3, tip[1] + uy * 3), left, right], fill=color)
        # 起始编号
        cx, cy = P(pts[0])
        d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=color, outline=(255, 253, 246), width=3)
        d.text((cx, cy), label, font=font(13), fill=(255, 255, 255), anchor="mm")


ROUTE_FARM = [
    ([(19, 9), (19, 11), (31, 11), (31, 9)], rgb('#d0453a'), "1"),
    ([(31, 11), (7, 11), (7, 9)], rgb('#e08b2a'), "2"),
    ([(7, 13), (7, 17)], rgb('#2f7fb5'), "3"),
    ([(23, 12), (23, 9), (19, 9)], rgb('#4e8a3c'), "4"),
    ([(16, 11), (16, 13), (19, 13), (29, 13)], rgb('#8a5bb5'), "5"),
]
ROUTE_TOWN = []


WALK = set(',.=_' + 'Dbcdwp>^')


def walkable(ch):
    return ch in WALK


def validate(grid, name, start):
    W, H = len(grid[0]), len(grid)
    assert walkable(grid[start[1]][start[0]]), f"{name}: 起点不可站立 {start}"
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen \
                    and walkable(grid[ny][nx]):
                seen.add((nx, ny))
                q.append((nx, ny))

    allw = {(x, y) for y in range(H) for x in range(W) if walkable(grid[y][x])}
    unreachable = sorted(allw - seen)

    print(f"\n=== 校验 {name} {W}x{H} ===")
    print(f"可站立格 {len(allw)}，从 {start} 可达 {len(seen)}，不可达 {len(unreachable)}")
    if unreachable:
        print("  不可达：", unreachable[:20], "..." if len(unreachable) > 20 else "")

    # 门 → 门前格
    bad = []
    for y in range(H):
        for x in range(W):
            if grid[y][x] not in DOOR_CHARS:
                continue
            fronts = [(x + dx, y + dy) for dx, dy in ((0, 1), (1, 0), (-1, 0), (0, -1))
                      if 0 <= x + dx < W and 0 <= y + dy < H
                      and walkable(grid[y + dy][x + dx]) and (x + dx, y + dy) in seen]
            tag = "OK " if fronts else "死门"
            if not fronts:
                bad.append((x, y))
            print(f"  {tag} 门({x},{y}) '{grid[y][x]}' → 门前 {fronts[0] if fronts else '无'}")
    print(f"死门数量：{len(bad)}")

    cnt = {}
    for y in range(H):
        for x in range(W):
            cnt[grid[y][x]] = cnt.get(grid[y][x], 0) + 1
    print("格子统计：", {k: v for k, v in sorted(cnt.items()) if k != ','})
    print("草地格：", cnt.get(',', 0))
    return seen, unreachable, bad


# ---------------------------------------------------------------- ASCII
def ascii_dump(grid, name):
    W, H = len(grid[0]), len(grid)
    hdr = "    " + "".join(str(x // 10 % 10) if x % 5 == 0 else " " for x in range(W))
    hdr2 = "    " + "".join(str(x % 10) if x % 5 == 0 else " " for x in range(W))
    rows = [hdr, hdr2]
    for y in range(H):
        rows.append(f"{y:>2}  " + "".join(grid[y]))
    txt = "\n".join(rows)
    with open(os.path.join(HERE, name), "w", encoding="utf-8") as f:
        f.write(txt + "\n")
    print("\n" + txt + "\n")


if __name__ == "__main__":
    farm = build_farm()
    town = build_town()
    ascii_dump(farm, "farm-ascii.txt")
    ascii_dump(town, "town-ascii.txt")
    validate(farm, "农场", (19, 9))
    validate(town, "镇子", (15, 12))

    render(farm, ZONES_FARM,
           "农场 · 40 × 30 格", "示意图：非游戏内渲染；格坐标 = 列 x, 行 y（左上角为 0,0）",
           os.path.join(HERE, "farm.png"))
    render(farm, ZONES_FARM,
           "农场 · 日常动线（一天的顺序）", "① 鸡舍喂食 → ② 畜舍 → ③ 主田浇水 → ④ 出货 → ⑤ 东田/风车",
           os.path.join(HERE, "farm-route.png"), route=ROUTE_FARM)
    render(town, ZONES_TOWN,
           "镇子 · 32 × 26 格", "示意图：非游戏内渲染；广场是唯一十字路口，所有门朝南",
           os.path.join(HERE, "town.png"))
