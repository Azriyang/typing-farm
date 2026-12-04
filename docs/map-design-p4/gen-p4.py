# -*- coding: utf-8 -*-
"""P4 温室：农场 (12..17,22..27) 6×6 外壳 + 26×15 一屏室内（24 格种植槽）"""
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

INK, PAPER, BG, SUB = p2b.INK, p2b.PAPER, p2b.BG, p2b.SUB
font, rgb, px = p2b.font, p2b.rgb, p2b.px
RW, RH = p2b.RW, p2b.RH
gm = p2b.gm

# 种植槽 / 设备 颜色
p2b.FC['planter'] = ('#6b4629', '#8d6240')
p2b.FC['bench'] = ('#8a6a45', '#a3815a')
p2b.FC['sink'] = ('#7f7a70', '#a29c90')
p2b.FC['fert'] = ('#6d5236', '#8a6a45')
p2b.FC['tools'] = ('#6d5236', '#8a6a45')

FURN = [
    (3, 4, 8, 1, 'planter'), (3, 7, 8, 1, 'planter'), (3, 10, 8, 1, 'planter'),
    (14, 3, 5, 2, 'bench'), (20, 3, 2, 2, 'sink'),
    (14, 7, 2, 1, 'fert'), (17, 7, 4, 1, 'tools'),
    (20, 10, 2, 2, 'sink'),
]
PARTS = []          # 温室不需要隔断

PLANT_CELLS = [(x, y) for (fx, fy, fw, fh, k) in FURN if k == 'planter'
               for y in range(fy, fy + fh) for x in range(fx, fx + fw)]

EQUIP = [(1, 16, 5, 'up', "育苗台：种子 → 苗"), (2, 21, 5, 'up', "水槽：装水壶"),
         (3, 15, 8, 'up', "肥料箱"), (4, 18, 8, 'up', "工具架")]


def check():
    walk = p2b.room_floor(FURN, PARTS)
    landing = (p2b.DOOR_X, RH - 2)
    seen = {landing}
    q = [landing]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (x + dx, y + dy)
            if p in walk and p not in seen:
                seen.add(p)
                q.append(p)
    print(f"\n=== P4 温室 26x15 ===")
    print(f"可行走 {len(walk)}，可达 {len(seen)}，死角 {len(walk - seen)}")
    print(f"种植槽格 {len(PLANT_CELLS)}")
    bad = []
    for (x, y) in PLANT_CELLS:
        adj = [(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (x + dx, y + dy) in seen]
        if not adj:
            bad.append((x, y))
    print(f"  无站位可浇的槽格 {len(bad)} {bad[:6]}")
    for (n, x, y, face, label) in EQUIP:
        tgt = (x, y - 1) if face == 'up' else (x, y + 1)
        ok = (x, y) in seen and tgt not in walk
        print(f"  位{n} ({x},{y}) 可站={(x, y) in seen} 正前方是设备={tgt not in walk} -> {'OK' if ok else 'FAIL'}  {label}")
    return len(walk - seen) == 0 and not bad


def render_room(T=24):
    rw, rh = RW * T, RH * T
    img = Image.new("RGB", (rw + 340, rh + 110), BG)
    d = ImageDraw.Draw(img)
    d.text((22, 12), "温室内部 · 26 × 15 一屏（24 格种植槽）", font=font(20), fill=INK)
    d.text((22, 40), "3 条槽 × 8 格 = 24 格；右侧育苗台/水槽/肥料箱/工具架；门 (12,14)，落点 (12,13)",
           font=font(11, False), fill=SUB)
    ox, oy = 22, 62
    p2b.render_room(d, ox, oy, T, 'e', FURN, PARTS, "温室", None)
    # 槽里的苗（1px 绿点）
    for (x, y) in PLANT_CELLS:
        tx, ty = ox + x * T, oy + y * T
        px(d, tx + 6, ty + 10, 2, 6, '#4f8a3e')
        px(d, tx + 11, ty + 12, 2, 5, '#5b9a48')
        px(d, tx + 16, ty + 9, 2, 7, '#3d6b33')
    # 设备 + 槽编号
    for i, (fx, fy, fw, fh, k) in enumerate(FURN):
        if k == 'planter':
            cx = ox + fx * T + 6
            cy = oy + fy * T + T // 2
            d.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], fill=PAPER, outline=INK, width=2)
            d.text((cx, cy), str(i + 1), font=font(11), fill=INK, anchor="mm")
    for (n, x, y, face, label) in EQUIP:
        bx = ox + x * T + T // 2
        by = oy + y * T + T // 2
        d.ellipse([bx - 11, by - 11, bx + 11, by + 11], fill=rgb('#c8443a'), outline=PAPER, width=2)
        d.text((bx, by), str(n), font=font(11), fill=PAPER, anchor="mm")
    # 面板
    pxn = rw + 30
    d.text((pxn, oy), "室内规则", font=font(13), fill=INK)
    ty = oy + 22
    for line in ("· 3 条槽 × 8 格 = 24 个种植位", "· 站位：槽上方/下方各 1 行",
                 "· 四季都能种（冬季唯一）", "· 只能种一次性作物", "· 产量 −1（人工环境）",
                 "· 育苗：种子 2 天 → 苗", "· 苗种到田里跳过 1 个阶段",
                 "· 不浇水会枯（和农田一样）"):
        d.text((pxn, ty), line, font=font(10, False), fill=(70, 58, 44))
        ty += 16
    d.text((pxn, ty + 6), "外壳：农场 (13..17,22..27) 5×6", font=font(10), fill=(150, 70, 40))
    d.text((pxn, ty + 22), "门 (15,27)，门前 (15,28)", font=font(10), fill=(150, 70, 40))
    img.save(os.path.join(HERE, "p4-greenhouse.png"))
    print("saved p4-greenhouse.png", img.size)


if __name__ == "__main__":
    ok = check()
    render_room()
    print("ALL OK" if ok else "有失败项")
