# -*- coding: utf-8 -*-
"""
P3b-2：镇子加两栋民居（镇子 11 栋）+ NPC 日程表
输出：p3b2-town.png / p3b2-schedule.png
"""
import os
import sys
import importlib.util
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
P2B = os.path.join(os.path.dirname(HERE), "map-design-v2", "gen-p2b.py")
spec = importlib.util.spec_from_file_location("p2b", P2B)
p2b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p2b)
gm = p2b.gm
font = p2b.font
rgb = p2b.rgb
px = p2b.px
INK, PAPER, BG, SUB = p2b.INK, p2b.PAPER, p2b.BG, p2b.SUB

TW, TH = 40, 30
gm.BUILD_ROOF['R'] = '#9a5a4a'
gm.BUILD_WALL['R'] = '#e0d2b6'


def build_town11():
    g = [['t' if (x < 2 or x > TW - 3 or y < 2 or y > TH - 2) else ',' for x in range(TW)]
         for y in range(TH)]

    def fill(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if 0 <= x < TW and 0 <= y < TH:
                    g[y][x] = ch

    def put(x, y, ch):
        if 0 <= x < TW and 0 <= y < TH:
            g[y][x] = ch

    # 路网
    fill(19, 1, 20, 28, '.')
    fill(3, 10, 36, 11, '.')
    fill(3, 21, 36, 22, '.')
    # 南巷：y=27..28，串三户人家 + 连通纵轴
    fill(4, 27, 33, 28, '.')
    fill(13, 6, 22, 15, '=')

    # 北区 4 栋
    fill(4, 4, 9, 7, 'G'); put(6, 7, 'd')
    fill(12, 2, 15, 5, 'R'); put(13, 5, 'd')
    fill(23, 2, 26, 5, 'R'); put(24, 5, 'd')
    fill(30, 4, 35, 7, 'F'); put(32, 7, 'd')
    # 中区 4 栋
    fill(4, 13, 10, 18, 'X'); put(7, 18, 'd')
    fill(24, 12, 30, 17, 'E'); put(26, 17, 'd')
    fill(32, 13, 37, 18, 'I'); put(34, 18, 'd')
    fill(13, 17, 17, 20, 'K'); put(15, 20, 'd')
    # 南区 3 栋（沿南巷，门全朝南）
    fill(4, 23, 9, 26, 'R'); put(6, 26, 'd')       # 民居三
    fill(14, 23, 18, 26, 'V'); put(16, 26, 'd')    # 村长家
    fill(27, 23, 32, 26, 'R'); put(29, 26, 'd')    # 民居四

    # 门前小路
    for y in (8, 9):
        put(6, y, '.'); put(32, y, '.')
    for y in (19, 20):
        put(7, y, '.')
    for y in (18, 19, 20):
        put(26, y, '.')
    for y in (19, 20):
        put(34, y, '.')

    fill(15, 8, 16, 9, 'Q')

    # 装饰（避开新房子）
    for tx, ty in ((3, 3), (11, 8), (28, 3), (37, 3), (12, 24), (23, 24),
                   (34, 24), (3, 20), (36, 24)):
        put(tx, ty, 't')
    put(11, 6, 'g'); put(24, 8, 'g')
    for lx, ly in ((8, 10), (31, 11), (25, 22), (11, 12), (23, 12), (17, 28), (26, 27)):
        put(lx, ly, 'l')
    put(21, 13, 'n')

    put(19, 0, '^'); put(20, 0, '^')
    put(19, 29, '>'); put(20, 29, '>')
    return g


ZONES = [
    ("A", 17, 11, "中央广场 + 喷泉", "13..22, 6..15"),
    ("B", 6, 5, "杂货店", "4..9, 4..7"),
    ("C", 32, 5, "铁匠铺", "30..35, 4..7"),
    ("D", 13, 3, "民居一", "12..15, 2..5"),
    ("E", 24, 3, "民居二", "23..26, 2..5"),
    ("F", 7, 15, "教堂", "4..10, 13..18"),
    ("G", 26, 14, "学校", "24..30, 12..17"),
    ("H", 34, 15, "酒馆", "32..37, 13..18"),
    ("I", 15, 18, "诊所", "13..17, 17..20"),
    ("J", 6, 24, "民居三", "4..9, 23..26"),
    ("K", 16, 24, "村长家", "14..18, 23..26"),
    ("L", 29, 24, "民居四", "27..32, 23..26"),
    ("M", 19, 2, "北门 → 山林", "19..20, 0"),
    ("N", 19, 29, "南门 → 农场", "19..20, 29"),
]


def validate(g):
    walk = set(',.=>^=')
    W, H = TW, TH
    start = (19, 12)
    seen = {start}
    q = [start]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and g[ny][nx] in walk:
                seen.add((nx, ny))
                q.append((nx, ny))
    allw = {(x, y) for y in range(H) for x in range(W) if g[y][x] in walk}
    print(f"\n=== 镇子 11 栋 {W}x{H} ===")
    print(f"可走 {len(allw)}，可达 {len(seen)}，孤立 {len(allw - seen)}")
    doors = [(x, y) for y in range(H) for x in range(W) if g[y][x] == 'd']
    bad = 0
    for (x, y) in doors:
        fronts = [(x + dx, y + dy) for dx, dy in ((0, 1), (1, 0), (-1, 0), (0, -1))
                  if g[y + dy][x + dx] in walk and (x + dx, y + dy) in seen]
        if not fronts:
            bad += 1
        print(f"  门({x:2d},{y:2d}) → 门前 {fronts[0] if fronts else '无'}")
    print(f"门 {len(doors)} 扇，死门 {bad}")
    return len(allw - seen) == 0 and bad == 0


def render_town(g):
    out = os.path.join(HERE, "p3b2-town.png")
    gm.render(g, ZONES, "镇子 · 40 × 30（P3b-2：11 栋）",
              "示意图：南区三户沿南巷一字排开，门全部朝南；①~⑨ 见 P2 稿，⑩⑪ 为本轮新增",
              out, panel_w=392)
    OX, OY, T = 26, 68, 24
    img = Image.open(out).convert("RGB")
    d = ImageDraw.Draw(img)
    doors = [((6, 8), 1), ((13, 6), 2), ((24, 6), 3), ((32, 8), 4),
             ((7, 19), 5), ((26, 18), 6), ((34, 19), 7), ((15, 21), 8),
             ((16, 27), 9), ((6, 27), 10), ((29, 27), 11)]
    seen = set()
    for (tx, ty), n in doors:
        if (tx, ty) in seen:
            continue
        seen.add((tx, ty))
        cx, cy = OX + tx * T + T - 5, OY + ty * T + 5
        d.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], fill=rgb('#2f7fb5'), outline=PAPER, width=2)
        d.text((cx, cy), str(n), font=font(10), fill=PAPER, anchor="mm")
    img.save(out)
    print("saved p3b2-town.png", img.size)


# ---------------------------------------------------------------- NPC 日程
LOC_COLOR = {
    "杂货店": '#4f7d5a', "铁匠铺": '#7a5145', "诊所": '#4a6f8a', "酒馆": '#8a6a3c',
    "学校": '#6a7f9a', "教堂": '#8a7fa8', "广场": '#9b968b', "自家": '#9a5a4a',
    "农场": '#6f9e4a', "山林": '#3d6b33',
}
NPCS = [
    ("杂货店主 · 梅", [(8, 18, "杂货店"), (18, 20, "广场"), (20, 22, "自家")]),
    ("铁匠 · 布兰", [(7, 17, "铁匠铺"), (17, 19, "广场"), (19, 22, "自家")]),
    ("医生 · 艾达", [(9, 16, "诊所"), (16, 18, "广场"), (18, 21, "自家")]),
    ("酒馆老板 · 席德", [(10, 14, "自家"), (14, 24, "酒馆")]),
    ("教师 · 柳", [(8, 15, "学校"), (15, 17, "广场"), (17, 20, "自家")]),
    ("神父 · 伊莱", [(6, 12, "教堂"), (12, 14, "广场"), (14, 20, "教堂")]),
    ("村长 · 欧文", [(8, 10, "自家"), (10, 14, "广场"), (14, 19, "自家")]),
    ("村民 · 妮娜", [(8, 12, "自家"), (12, 16, "广场"), (16, 18, "杂货店")]),
]


def check_schedule():
    print("\n=== NPC 日程自检 ===")
    ok = True
    for name, segs in NPCS:
        for (a, b, loc) in segs:
            if not (6 <= a < b <= 24):
                print(f"  {name} 时段越界 {a}-{b}")
                ok = False
        cover = sum(b - a for a, b, _ in segs)
        print(f"  {name:12s} 段数 {len(segs)} 覆盖 {cover}h/18h  最长段 {max(b - a for a, b, _ in segs)}h")
        if cover < 10:
            print(f"    ↑ 覆盖不足 10 小时")
            ok = False
    return ok


def render_schedule():
    H0, H1 = 6, 24
    HPX = 46
    row_h = 34
    W = 210 + (H1 - H0) * HPX + 40
    H = 110 + len(NPCS) * row_h + 70
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((24, 16), "NPC 日程表 · 每个时段玩家能在哪儿找到谁", font=font(20), fill=INK)
    d.text((24, 44), "横轴 6:00–24:00；色块 = 该 NPC 所在地点；灰竖线 = 整点", font=font(11, False), fill=SUB)

    x0, y0 = 210, 80
    # 时间刻度
    for hh in range(H0, H1 + 1):
        x = x0 + (hh - H0) * HPX
        d.line([(x, y0 - 8), (x, y0 + len(NPCS) * row_h + 6)], fill=(222, 214, 198), width=1)
        d.text((x - 8, y0 - 26), f"{hh}", font=font(10, False), fill=SUB)
    # 行
    for i, (name, segs) in enumerate(NPCS):
        ry = y0 + i * row_h
        d.text((24, ry + 9), name, font=font(12), fill=INK)
        for (a, b, loc) in segs:
            xa = x0 + (a - H0) * HPX
            xb = x0 + (b - H0) * HPX
            d.rectangle([xa + 1, ry + 4, xb - 1, ry + row_h - 6], fill=rgb(LOC_COLOR[loc]))
            label = loc
            if (xb - xa) > 62:
                d.text((xa + 6, ry + 10), label, font=font(10, False), fill='#ffffff')
    # 图例
    ly = y0 + len(NPCS) * row_h + 22
    d.text((24, ly), "地点", font=font(12), fill=INK)
    lx = 70
    for loc, col in LOC_COLOR.items():
        d.rectangle([lx, ly + 2, lx + 14, ly + 15], fill=rgb(col))
        d.text((lx + 19, ly), loc, font=font(10, False), fill=(70, 58, 44))
        lx += 19 + 10 * len(loc) + 16
    d.text((24, ly + 34), "规则：① 每人每天至少 1 个「必在」时段（灰块最长的那段）；② 工作时段覆盖玩家高频经过的 8:00–16:00；③ 节日 / 雨天整表替换。",
           font=font(10, False), fill=SUB)
    img.save(os.path.join(HERE, "p3b2-schedule.png"))
    print("saved p3b2-schedule.png", img.size)


if __name__ == "__main__":
    g = build_town11()
    ok = validate(g)
    render_town(g)
    ok = check_schedule() and ok
    render_schedule()
    print("ALL OK" if ok else "有失败项")
