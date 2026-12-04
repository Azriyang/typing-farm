# -*- coding: utf-8 -*-
"""P3 拓展方向图：当前 5 个场景 + 候选板块（带优先级配色）"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
FB = r"C:\Windows\Fonts\msyhbd.ttc"
FR = r"C:\Windows\Fonts\msyh.ttc"


def font(sz, bold=True):
    try:
        return ImageFont.truetype(FB if bold else FR, sz)
    except Exception:
        return ImageFont.load_default()


INK = (52, 38, 24)
SUB = (128, 108, 84)
BG = (246, 241, 230)
PAPER = (253, 250, 243)
GREEN = (74, 130, 76)
ORANGE = (196, 126, 40)
RED = (168, 66, 56)
BLUE = (52, 108, 150)
GREY = (150, 142, 128)


def box(d, x, y, w, h, title, sub, fill, edge, dashed=False, tsz=15, ssz=11):
    if dashed:
        dash = 8
        for i in range(0, w, dash * 2):
            d.line([(x + i, y), (x + min(i + dash, w), y)], fill=edge, width=3)
            d.line([(x + i, y + h), (x + min(i + dash, w), y + h)], fill=edge, width=3)
        for i in range(0, h, dash * 2):
            d.line([(x, y + i), (x, y + min(i + dash, h))], fill=edge, width=3)
            d.line([(x + w, y + i), (x + w, y + min(i + dash, h))], fill=edge, width=3)
        d.rectangle([x + 3, y + 3, x + w - 3, y + h - 3], fill=fill)
    else:
        d.rectangle([x, y, x + w, y + h], fill=fill, outline=edge, width=3)
    d.text((x + 12, y + 9), title, font=font(tsz), fill=INK)
    ty = y + 9 + tsz + 6
    for line in sub:
        d.text((x + 12, ty), line, font=font(ssz, False), fill=SUB)
        ty += ssz + 5


def arrow(d, a, b, color=BLUE, label=""):
    d.line([a, b], fill=color, width=4)
    # 箭头
    import math
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    for s in (0.42, -0.42):
        p = (b[0] - 16 * math.cos(ang + s), b[1] - 16 * math.sin(ang + s))
        d.line([b, p], fill=color, width=4)
    if label:
        mx, my = (a[0] + b[0]) // 2, (a[1] + b[1]) // 2
        d.text((mx + 8, my - 8), label, font=font(10, False), fill=color)


W, H = 1420, 940
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
d.text((30, 16), "世界结构 · P3 拓展方向", font=font(24), fill=INK)
d.text((30, 48), "实线框 = 已完成（P1/P2）；虚线框 = 候选板块，按配色分优先级", font=font(12, False), fill=SUB)

# 图例
lx = 1000
for i, (c, t) in enumerate(((GREEN, "建议下一轮"), (ORANGE, "有余量再做"), (RED, "不建议"))):
    y = 20 + i * 26
    d.rectangle([lx, y + 3, lx + 18, y + 17], fill=c)
    d.text((lx + 26, y), t, font=font(12, False), fill=INK)

CX = 560
# ---- 矿洞
box(d, CX, 86, 300, 96, "矿洞 L1–L3", ["32×24 ×3 层", "入口 18 步到下层梯"], PAPER, BLUE)
# ---- 山林
box(d, CX - 20, 240, 340, 92, "山林", ["24×18 · 210 可走", "单路 17 步到矿洞口"], PAPER, BLUE)
# ---- 镇子
box(d, CX - 10, 400, 320, 100, "镇子 40×30", ["9 栋建筑 · 14 间室内", "南门→杂货 33 格"], PAPER, BLUE)
# ---- 农场
box(d, CX - 30, 570, 360, 110, "农场 40×30", ["3 块田 18/36/36 · 90 格", "日常动线 88 格"], PAPER, BLUE)

arrow(d, (CX + 150, 240), (CX + 150, 186), BLUE, "北口")
arrow(d, (CX + 150, 400), (CX + 150, 336), BLUE, "北门")
arrow(d, (CX + 150, 570), (CX + 150, 504), BLUE, "南门")

# ---- 候选：矿洞 L4
box(d, CX - 330, 86, 260, 96, "① 矿洞 L4 · 地下湖", ["复用房间模板，只换房间表", "钓鱼 + 采矿合流"], (238, 246, 238), GREEN, dashed=True)
# ---- 候选：深林
box(d, CX + 330, 240, 260, 92, "② 深林 / 悬崖", ["山林北段再开一张 24×18", "采集点 ×3 + 稀有素材"], (250, 242, 232), ORANGE, dashed=True)
# ---- 候选：河海
box(d, CX + 330, 400, 260, 100, "③ 河 / 海 · 码头", ["新水域 = 新鱼群", "会稀释池塘 3 钓位"], (252, 236, 232), RED, dashed=True)
# ---- 候选：村民家
box(d, CX - 340, 400, 270, 100, "④ 村民家 ×N", ["每间 26×15 一屏", "镇子南还有 3 个 6×4 位"], (238, 246, 238), GREEN, dashed=True)

# ---- 农场内候选
box(d, CX - 470, 560, 250, 60, "⑤ 温室 6×6", ["农场 (12,22) 最后一格大厅位", "会压掉季节变量"], (250, 242, 232), ORANGE, dashed=True)
box(d, CX - 470, 640, 250, 60, "⑥ 后山草场 24×18", ["农场 (12,1) 山道进入", "农场内部实测放不下"], (238, 246, 238), GREEN, dashed=True)
box(d, CX + 390, 560, 250, 60, "⑦ 水渠 + 小码头", ["池塘东岸 (12,25) 已留空", "水渠 → 风车 → 加工棚"], (238, 246, 238), GREEN, dashed=True)
box(d, CX + 390, 640, 250, 60, "⑧ 农场西林", ["x=0..1 树林开一条小径", "和山林功能重复"], (252, 236, 232), RED, dashed=True)

# 底部注记
d.text((30, 744), "空间审计（脚本实测，可建设空地 = 草地 + 沙岸，不含路/田/树/建筑）", font=font(14), fill=INK)
rows = [
    ("农场", "452 格（38%）", "4×4 最多 6 处；6×6 只剩 (12,22) 一处", "基本用尽"),
    ("镇子", "457 格（38%）", "6×4 还能放 3 处（南街以南）", "还有余量"),
    ("山林 / 矿洞", "—", "已成模板，靠换房间表扩层，不占新地", "可无限续"),
]
y = 772
for a, b, c, e in rows:
    d.text((30, y), a, font=font(12), fill=INK)
    d.text((120, y), b, font=font(12, False), fill=(70, 58, 44))
    d.text((260, y), c, font=font(12, False), fill=(70, 58, 44))
    d.text((1120, y), e, font=font(12), fill=(150, 70, 40))
    y += 26

d.text((30, 878), "判据：新增板块必须挂在已有的\"距离=频率\"梯度上；不能凭\"地图还有空\"就填。",
       font=font(12, False), fill=SUB)

img.save(os.path.join(HERE, "p3-world.png"))
print("saved p3-world.png", img.size)
