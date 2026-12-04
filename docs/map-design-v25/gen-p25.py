# -*- coding: utf-8 -*-
"""
P2.5 内容化：室内功能位（不新增地图）
复用 gen-p2b.py 的 26×15 房间渲染器，只改家具表 + 标注功能位。
输出：p25-rooms.png / p25-slots.txt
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

INK = p2b.INK
PAPER = p2b.PAPER
BG = p2b.BG
SUB = p2b.SUB
font = p2b.font
rgb = p2b.rgb
px = p2b.px
RW, RH = p2b.RW, p2b.RH

# ---------------------------------------------------------------- 功能位房间表
# slots: (编号, 站格 x, 站格 y, 朝向, 功能, 打字题型)
ROOMS25 = [
    ("住宅（厨房版）", 'w',
     [(2, 2, 6, 3, 'bed'), (2, 11, 1, 1, 'chest'), (14, 2, 2, 2, 'cabinet'),
      (17, 2, 3, 2, 'stove'), (21, 2, 3, 1, 'table'), (15, 8, 4, 2, 'table'),
      (19, 8, 1, 1, 'chair'), (20, 11, 2, 2, 'cabinet')],
     [('v', 13, 2, 5), ('v', 13, 10, 13)],
     [(1, 8, 3, 'left', "睡觉 / 过夜存档", "无（交互确认）"),
      (2, 3, 11, 'left', "仓库（取出/存入）", "物品名"),
      (3, 15, 4, 'up', "冰箱：取食材", "食材名 ×1"),
      (4, 18, 4, 'up', "灶：做菜", "菜名 ×1"),
      (5, 22, 3, 'up', "料理台：看配方", "无"),
      (6, 17, 7, 'down', "餐桌：吃饭回体力", "食物名 ×1")]),
    ("杂货店（品类分区）", 'w',
     [(2, 2, 6, 1, 'shelf'), (9, 2, 4, 1, 'shelf'), (14, 2, 4, 1, 'shelf'),
      (19, 2, 3, 1, 'shelf'), (2, 10, 8, 1, 'counter'),
      (20, 10, 2, 2, 'crate'), (20, 6, 2, 2, 'crate')],
     [],
     [(1, 4, 3, 'up', "货架 A：种子", "种子名"),
      (2, 10, 3, 'up', "货架 B：工具/材料", "物品名"),
      (3, 15, 3, 'up', "货架 C：食材", "食材名"),
      (4, 20, 3, 'up', "货架 D：家具", "家具名"),
      (5, 5, 11, 'up', "柜台：买卖 / 交委托", "物品名 + 数字")]),
    ("学校（课程表）", 'w',
     [(3, 2, 10, 1, 'board'), (15, 2, 4, 2, 'desk'),
      (3, 6, 2, 1, 'desk'), (7, 6, 2, 1, 'desk'), (11, 6, 2, 1, 'desk'),
      (15, 6, 2, 1, 'desk'), (19, 6, 2, 1, 'desk'),
      (3, 9, 2, 1, 'desk'), (7, 9, 2, 1, 'desk'), (11, 9, 2, 1, 'desk'),
      (15, 9, 2, 1, 'desk'), (19, 9, 2, 1, 'desk'), (21, 12, 2, 1, 'shelf')],
     [],
     [(1, 3, 7, 'up', "上课：坐第一排", "连续 5 题"),
      (2, 7, 3, 'up', "黑板：看今日课题", "无"),
      (3, 17, 4, 'up', "讲台：交作业", "句子 ×1"),
      (4, 21, 11, 'down', "书架：查配方", "无")]),
    ("教堂（祈祷 / 婚礼）", 'W',
     [(10, 2, 5, 2, 'altar'), (8, 2, 1, 1, 'candle'), (16, 2, 1, 1, 'candle'),
      (4, 6, 7, 1, 'pew'), (4, 9, 7, 1, 'pew'), (4, 12, 7, 1, 'pew'),
      (14, 6, 7, 1, 'pew'), (14, 9, 7, 1, 'pew'), (14, 12, 7, 1, 'pew')],
     [],
     [(1, 12, 4, 'up', "祭坛：祈祷 / 婚礼", "誓词句子"),
      (2, 5, 7, 'up', "长椅：坐着听讲", "无"),
      (3, 19, 7, 'up', "侧廊：村民闲聊", "句子 ×1")]),
]


def check_slots():
    print("\n=== P2.5 功能位校验 ===")
    bad = 0
    for (name, floor, furn, parts, slots) in ROOMS25:
        walk = p2b.room_floor(furn, parts)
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
        rows = []
        for (n, x, y, face, label, typing) in slots:
            standable = (x, y) in walk
            reachable = (x, y) in seen
            # 面朝方向的第一格应当是家具（即交互目标）
            tgt = {'up': (x, y - 1), 'down': (x, y + 1), 'left': (x - 1, y), 'right': (x + 1, y)}[face]
            has_target = tgt not in walk and 2 <= tgt[0] <= RW - 3 and 2 <= tgt[1] <= RH - 2
            ok = standable and reachable and has_target
            bad += 0 if ok else 1
            rows.append((n, x, y, standable, reachable, has_target, ok, label))
        print(f"  {name}: 地板 {len(walk)} 可达 {len(seen)}")
        for (n, x, y, s, r, t, ok, label) in rows:
            print(f"    位{n} ({x:2d},{y:2d}) 可站={s} 可达={r} 正前方是家具={t} -> {'OK' if ok else 'FAIL'}  {label}")
    print(f"  失败项 {bad}")
    return bad == 0


def render_sheet(out="p25-rooms.png"):
    T = 24
    rw, rh = RW * T, RH * T
    cols, rows = 2, 2
    padx, pady = 34, 46
    W = padx * 2 + cols * rw + (cols - 1) * 28
    H = 74 + rows * (rh + 86) + 20
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((26, 12), "P2.5 功能位 · 不新增地图，只改室内家具与交互格", font=font(20), fill=INK)
    d.text((26, 40), "圆圈 = 玩家站格（面朝家具按交互）；①~⑥ 对应右侧功能说明；蓝圈仍是进门落点 (12,13)",
           font=font(11, False), fill=SUB)
    for k, (name, floor, furn, parts, slots) in enumerate(ROOMS25):
        cx, cy = k % cols, k // cols
        ox = padx + cx * (rw + 28)
        oy = 74 + cy * (rh + 86)
        p2b.render_room(d, ox, oy, T, floor, furn, parts, name, None)
        # 站格徽章
        for (n, x, y, face, label, typing) in slots:
            bx = ox + x * T + T // 2
            by = oy + y * T + T // 2
            d.ellipse([bx - 12, by - 12, bx + 12, by + 12], fill=rgb('#c8443a'), outline=PAPER, width=2)
            d.text((bx, by), str(n), font=font(12), fill=PAPER, anchor="mm")
            # 朝向短线
            dx, dy = {'up': (0, -1), 'down': (0, 1), 'left': (-1, 0), 'right': (1, 0)}[face]
            d.line([(bx, by), (bx + dx * 20, by + dy * 20)], fill=rgb('#c8443a'), width=3)
        # 功能说明（每行 2 条）
        ty = oy + rh + 8
        for i, (n, x, y, face, label, typing) in enumerate(slots):
            col = i % 2
            row = i // 2
            tx = ox + col * (rw // 2)
            yy = ty + row * 16
            d.text((tx, yy), f"{n} {label}", font=font(10, False), fill=(70, 58, 44))
            d.text((tx + rw // 2 - 96, yy), typing, font=font(9, False), fill=SUB)
    img.save(os.path.join(HERE, out))
    print("saved", out, img.size)


def dump_slots():
    lines = ["# P2.5 功能位（编号 / 站格 / 朝向 / 功能 / 打字题型）"]
    for (name, floor, furn, parts, slots) in ROOMS25:
        lines.append(f"\n## {name}")
        for (n, x, y, face, label, typing) in slots:
            lines.append(f"{n}\t({x},{y})\t{face}\t{label}\t{typing}")
    open(os.path.join(HERE, "p25-slots.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    ok = check_slots()
    render_sheet()
    dump_slots()
    print("\nALL SLOTS OK" if ok else "\n有失败项")
