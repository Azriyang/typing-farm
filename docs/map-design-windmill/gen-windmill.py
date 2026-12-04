# -*- coding: utf-8 -*-
"""风车内部 25×15：磨盘 + 上料口 + 出粉口 + 3 个功能位（校验 + 出图）"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
FB = r"C:\Windows\Fonts\msyhbd.ttc"
FR = r"C:\Windows\Fonts\msyh.ttc"

W, H = 25, 15          # 一屋一屏（TILE=38 → 950×570 ≤ 960×600）
DOOR = (12, 14)
SPAWN = (12, 13)

WALL, FLOOR = 'W', '.'
FURN = [
    # (x, y, w, h, kind)
    (10, 4, 4, 4, 'mill'),      # 磨盘 4×4
    (10, 1, 4, 2, 'hopper'),    # 料斗 4×2
    (9, 11, 3, 1, 'sign'),      # 风力牌
    (3, 3, 2, 2, 'sack'), (4, 10, 3, 2, 'sack'),
    (18, 4, 3, 2, 'sack'), (17, 9, 4, 2, 'flour'),
    (2, 8, 2, 1, 'bench'), (21, 12, 2, 1, 'bench'),
]
SLOTS = [
    (1, 12, 3, 'up', "上料：小麦 → 磨盘", "wheat ×1"),
    (2, 12, 8, 'up', "取粉：面粉入袋", "不打字"),
    (3, 10, 12, 'up', "风力牌：今日风速", "不打字"),
]


def cells_of(f):
    x, y, w, h, k = f
    return {(x + dx, y + dy) for dy in range(h) for dx in range(w)}


def build():
    g = [[WALL] * W for _ in range(H)]
    for y in range(2, H - 1):
        for x in range(2, W - 2):
            g[y][x] = FLOOR
    g[DOOR[1]][DOOR[0]] = 'D'
    walk = {(x, y) for y in range(H) for x in range(W) if g[y][x] in (FLOOR, 'D')}
    KIND_CH = {'mill': 'M', 'hopper': 'H', 'sign': 'N', 'sack': 'S', 'flour': 'F', 'bench': 'B'}
    for f in FURN:
        for (x, y) in cells_of(f):
            if 0 <= x < W and 0 <= y < H:
                g[y][x] = KIND_CH[f[4]]
                walk.discard((x, y))
    return g, walk


def check(g, walk):
    seen = {SPAWN}
    q = [SPAWN]
    while q:
        x, y = q.pop()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (x + dx, y + dy)
            if p in walk and p not in seen:
                seen.add(p)
                q.append(p)
    print(f"房间 {W}×{H}：可走 {len(walk)}，可达 {len(seen)}，死角 {len(walk - seen)}")
    bad = 0
    for (n, x, y, face, label, typing) in SLOTS:
        tgt = {'up': (x, y - 1), 'down': (x, y + 1), 'left': (x - 1, y), 'right': (x + 1, y)}[face]
        stand = (x, y) in seen
        is_furn = tgt not in walk
        ok = stand and is_furn
        bad += 0 if ok else 1
        print(f"  位{n} ({x:2d},{y:2d}) 可站={stand} 正前方是家具={is_furn} {'OK' if ok else 'FAIL'}  {label}")
    return bad == 0 and not (walk - seen)


COL = {'W': '#6b5a46', '.': '#a8834f', 'D': '#5e4526',
       'M': '#8f8a80', 'H': '#8a6a45', 'S': '#c8a06a', 'F': '#e8e0d0',
       'B': '#7a5a3c', 'N': '#5f7a52'}


def render(g, path):
    T = 30
    pad = 26
    w, h = W * T, H * T
    img = Image.new("RGB", (w + pad * 2 + 210, h + pad * 2 + 60), (246, 241, 230))
    d = ImageDraw.Draw(img)
    f20 = ImageFont.truetype(FB, 18)
    f12 = ImageFont.truetype(FR, 11)
    f11 = ImageFont.truetype(FR, 10)
    d.text((pad, 14), "风车内部 · 25×15 一屏（磨盘 + 上料 + 出粉）", font=f20, fill=(52, 38, 24))
    ox, oy = pad, 56
    d.rectangle([ox - 3, oy - 3, ox + w + 2, oy + h + 2], fill='#3a2a1c')
    for y in range(H):
        for x in range(W):
            d.rectangle([ox + x * T, oy + y * T, ox + x * T + T - 1, oy + y * T + T - 1],
                        fill=COL.get(g[y][x], '#a8834f'))
    # 磨盘加个"石"字纹理
    for (x, y) in cells_of(FURN[0]):
        cx, cy = ox + x * T, oy + y * T
        d.rectangle([cx + 6, cy + 6, cx + T - 7, cy + T - 7], outline='#6b6b70', width=2)
    for (n, x, y, face, label, typing) in SLOTS:
        bx, by = ox + x * T + T // 2, oy + y * T + T // 2
        d.ellipse([bx - 12, by - 12, bx + 12, by + 12], fill='#c8443a', outline='#fcf9f2', width=2)
        d.text((bx, by), str(n), font=f12, fill='#fcf9f2', anchor="mm")
    pxn = ox + w + 22
    d.text((pxn, oy), "功能位", font=f12, fill=(52, 38, 24))
    ty = oy + 20
    for (n, x, y, face, label, typing) in SLOTS:
        d.text((pxn, ty), f"{n} {label}", font=f11, fill=(70, 58, 44))
        d.text((pxn + 10, ty + 14), typing, font=f11, fill=(140, 120, 96))
        ty += 38
    d.text((pxn, ty + 6), "门 (12,14) / 落点 (12,13)", font=f11, fill=(150, 70, 40))
    img.save(path)
    print("saved", path, img.size)


if __name__ == "__main__":
    g, walk = build()
    ok = check(g, walk)
    render(g, os.path.join(HERE, "windmill.png"))
    for y in range(H):
        print(f"{y:2d} " + "".join(g[y]))
    print("ALL OK" if ok else "有失败项")
