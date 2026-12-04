# -*- coding: utf-8 -*-
"""
P3c 季节系统：同一块农场区域 × 四季（只换材质表 + 3 处地貌开关）
crop = 农场 (0..11, 12..23)：含树林边缘 / 主田 E / 主路 / 池塘北岸
输出：p3c-seasons.png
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

T = 26
CROP = (0, 12, 11, 23)      # x0,y0,x1,y1

# 四季材质表：(草 base/hi/lo, 土路 base/hi/lo, 叶 主/亮, 水, 田, 雪覆盖?)
SEASONS = [
    ("春", {
        'grass': ('#7cb152', '#8fc464', '#68994a'),
        'dirt': ('#b08a63', '#c29a72', '#94704c'),
        'leaf': ('#5f9b47', '#79b85a'),
        'water': ('#3f7fa8', '#5fa0c6', '#2f6488'),
        'field': ('#7a5334', '#8d6240', '#664327'),
        'snow': False, 'ice': False, 'petals': True,
    }),
    ("夏", {
        'grass': ('#6f9e4a', '#7fb157', '#5d8a3c'),
        'dirt': ('#b08657', '#c39a68', '#9a7248'),
        'leaf': ('#3d6b33', '#4f8a3e'),
        'water': ('#3f7fa8', '#5fa0c6', '#2f6488'),
        'field': ('#7a5334', '#8d6240', '#664327'),
        'snow': False, 'ice': False, 'tall': True,
    }),
    ("秋", {
        'grass': ('#b0a24e', '#c2b25c', '#948740'),
        'dirt': ('#a8835c', '#bb946a', '#8e6c48'),
        'leaf': ('#c07a35', '#d99a4a'),
        'water': ('#3f6f93', '#548cb0', '#2f5f80'),
        'field': ('#6e4a2e', '#7f5838', '#5c3d24'),
        'snow': False, 'ice': False, 'fall': True,
    }),
    ("冬", {
        'grass': ('#dfe6ea', '#eef3f5', '#c3ccd2'),
        'dirt': ('#c9bda8', '#dccfb8', '#ab9f8c'),
        'leaf': ('#6b5a46', '#7d6b54'),
        'water': ('#a8c8d8', '#c6dfec', '#8fb4c6'),
        'field': ('#cfd6da', '#e8eef2', '#b3bcc2'),
        'snow': True, 'ice': True,
    }),
]


def draw_grass(d, x0, y0, x, y, S):
    b, hi, lo = S['grass']
    px(d, x0, y0, T, T, rgb(b))
    for i in range(3):
        sx = x0 + 3 + h(x, y, i) % (T - 6)
        sy = y0 + 3 + h(x, y, i + 9) % (T - 6)
        px(d, sx, sy, 1, 1, rgb(lo))
    if S.get('tall'):
        for i in range(3):
            gx = x0 + 4 + h(x, y, i + 40) % (T - 8)
            px(d, gx, y0 + 6, 1, 7, rgb(hi))
            px(d, gx + 1, y0 + 8, 1, 4, rgb(hi))
    if S.get('petals'):
        for i in range(2):
            px(d, x0 + 6 + h(x, y, i + 50) % (T - 10), y0 + 8 + h(x, y, i + 60) % (T - 12),
               2, 2, '#f4e6ee')
    if S.get('fall'):
        for i in range(2):
            px(d, x0 + 5 + h(x, y, i + 70) % (T - 10), y0 + 9 + h(x, y, i + 80) % (T - 12),
               2, 2, rgb('#c07a35'))
    if S.get('snow'):
        px(d, x0 + 2 + h(x, y, 90) % (T - 12), y0 + 4 + h(x, y, 91) % (T - 12), 7, 3, rgb('#f7fbfd'))
        px(d, x0, y0, T, 2, rgb('#eef3f5'))


def draw_tree(d, x0, y0, S, seedx, seedy):
    b, hi = S['leaf']
    # 树干
    px(d, x0 + 10, y0 + 14, 4, 10, '#54402c')
    px(d, x0 + 10, y0 + 14, 1, 10, '#6b5439')
    if S.get('snow') is False:
        px(d, x0 + 7, y0 + 8, 10, 7, rgb(b))
        px(d, x0 + 5, y0 + 11, 14, 5, rgb(b))
        px(d, x0 + 4, y0 + 13, 16, 3, rgb(b))
        px(d, x0 + 8, y0 + 5, 9, 4, rgb(hi))
        px(d, x0 + 3, y0 + 4, 4, 3, rgb(hi))
        px(d, x0 + 9, y0 + 9, 1, 4, rgb(hi))
    else:
        # 冬季：光枝 + 雪帽
        px(d, x0 + 4, y0 + 10, 16, 2, '#6b5a46')
        px(d, x0 + 6, y0 + 6, 9, 2, '#6b5a46')
        px(d, x0 + 8, y0 + 3, 3, 8, '#6b5a46')
        px(d, x0 + 4, y0 + 5, 6, 2, '#7d6b54')
        px(d, x0 + 12, y0 + 4, 7, 2, '#7d6b54')
        px(d, x0 + 3, y0 + 3, 7, 2, '#f7fbfd')
        px(d, x0 + 11, y0 + 2, 8, 2, '#f7fbfd')
        px(d, x0 + 6, y0 + 8, 8, 2, '#f7fbfd')


def draw_field(d, x0, y0, S):
    b, hi, lo = S['field']
    px(d, x0, y0, T, T, rgb(b))
    px(d, x0, y0, T, 3, rgb(hi))
    for i in range(3):
        px(d, x0 + 3 + i * 8, y0 + 4, 2, T - 6, rgb(lo))
    if S.get('snow'):
        px(d, x0, y0, T, T, rgb('#eef3f5'))
        for i in range(2):
            px(d, x0 + 4 + i * 8, y0 + 6, 5, 3, rgb('#f7fbfd'))


def draw_water(d, x0, y0, S, x, y):
    b, hi, lo = S['water']
    px(d, x0, y0, T, T, rgb(b))
    if S.get('ice'):
        px(d, x0 + 3, y0 + 6, T - 6, 2, rgb('#e6f2f8'))
        px(d, x0 + 6, y0 + 14, 10, 1, rgb(lo))
        px(d, x0 + 5, y0 + 3, 3, 9, rgb('#c6dfec'))
    else:
        px(d, x0, y0 + 5, T, 2, rgb(hi))
        px(d, x0 + 4, y0 + 13, 8, 2, rgb(lo))
        if h(x, y, 11) % 5 == 0:
            px(d, x0 + 6, y0 + 9, 3, 1, '#c6e3f0')


def render(g):
    x0, y0, x1, y1 = CROP
    w, hh = x1 - x0 + 1, y1 - y0 + 1
    cw, chh = w * T, hh * T
    gap, pad = 26, 30
    W = pad * 2 + 4 * cw + 3 * gap
    H = 96 + chh + 176
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((pad, 18), "同一块农场 × 四季（只换材质表 + 3 处地貌开关）", font=font(21), fill=INK)
    d.text((pad, 48), "crop = 农场 (0..11, 12..23)：树林边缘 / 主田 E / 主路 / 池塘北岸（每格 26px）",
           font=font(11, False), fill=SUB)
    for si, (name, S) in enumerate(SEASONS):
        ox = pad + si * (cw + gap)
        oy = 76
        px(d, ox - 4, oy - 4, cw + 8, chh + 8, rgb('#3a2a1c'))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                ch = g[y][x]
                tx, ty = ox + (x - x0) * T, oy + (y - y0) * T
                if ch == 't':
                    draw_grass(d, tx, ty, x, y, S)
                    draw_tree(d, tx, ty, S, x, y)
                elif ch == 'f':
                    draw_field(d, tx, ty, S)
                elif ch == '~':
                    draw_water(d, tx, ty, S, x, y)
                elif ch == ',':
                    draw_grass(d, tx, ty, x, y, S)
                elif ch == '.':
                    b, hi, lo = S['dirt']
                    px(d, tx, ty, T, T, rgb(b))
                    for i in range(3):
                        px(d, tx + 4 + h(x, y, i + 3) % (T - 8),
                           ty + 4 + h(x, y, i + 13) % (T - 8), 2, 1, rgb(lo))
                elif ch == '_':
                    b, hi, lo = S['grass']
                    px(d, tx, ty, T, T, rgb('#d9c48e') if not S.get('snow') else rgb('#e8eef2'))
                else:
                    draw_grass(d, tx, ty, x, y, S)
        # 季节标题
        d.rectangle([ox, oy + chh + 10, ox + cw, oy + chh + 44], fill=PAPER, outline=rgb('#c8bda8'))
        d.text((ox + 10, oy + chh + 15), name, font=font(16), fill=INK)
        note = {
            "春": "草地返青 + 落花",
            "夏": "草叶加高 7px",
            "秋": "草地转黄 + 落叶",
            "冬": "雪覆盖 + 池塘结冰",
        }[name]
        d.text((ox + 44, oy + chh + 21), note, font=font(11, False), fill=SUB)
    # 底部：开关与代价
    ty = 96 + chh + 60
    d.text((pad, ty), "三处地貌开关（其余全部只是换色）", font=font(14), fill=INK)
    rows = [
        ("① 池塘结冰", "`~` 换成冰面（可走？不可走）——冬季冰钓入口", "冬"),
        ("② 耕地积雪", "`f` 换成雪地；冬季不能播种（温室是唯一解）", "冬"),
        ("③ 树冠换色", "落叶树 春绿/夏深/秋橙/冬枯枝+雪帽", "四季"),
    ]
    ty += 24
    for a, b, c in rows:
        d.text((pad, ty), a, font=font(12), fill=(150, 70, 40))
        d.text((pad + 120, ty), b, font=font(12, False), fill=(70, 58, 44))
        d.text((W - pad - 60, ty), c, font=font(12), fill=SUB)
        ty += 24
    d.text((pad, ty + 6), "其余 90% 的地图元素（建筑/围栏/道具/室内）四季不变——季节是「换色 + 3 个开关」，不是「重画四套地图」。",
           font=font(11, False), fill=SUB)
    img.save(os.path.join(HERE, "p3c-seasons.png"))
    print("saved p3c-seasons.png", img.size)


if __name__ == "__main__":
    farm = gm.build_farm()
    render(farm)
