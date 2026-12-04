# -*- coding: utf-8 -*-
"""P3c-3 一年日历条：112 天 / 4 季 / 4 节日 / 播种窗口"""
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

SEASONS = [
    ("春", 0, '#7cb152', '#e9f3dd'),
    ("夏", 1, '#4f8a3e', '#dcebcf'),
    ("秋", 2, '#c07a35', '#f6e6d2'),
    ("冬", 3, '#8fb4c6', '#e4eef3'),
]
DAYS = 28
CELL = 9
X0, Y0 = 30, 96
W = DAYS * 4 * CELL
H = 400

img = Image.new("RGB", (X0 * 2 + W, H), BG)
d = ImageDraw.Draw(img)
d.text((X0, 18), "一年 112 天 · 四季 / 节日 / 播种窗口", font=font(21), fill=INK)
d.text((X0, 50), "每一格 = 1 天；绿色 = 一次性作物可播窗口，橙色 = 复收作物可播窗口（留足两茬）",
       font=font(11, False), fill=SUB)

for name, si, col, light in SEASONS:
    x = X0 + si * DAYS * CELL
    # 季节底色带
    d.rectangle([x, Y0, x + DAYS * CELL - 1, Y0 + 30], fill=light, outline=(210, 200, 182))
    d.text((x + 6, Y0 + 6), f"{name}  D{si*28+1}–D{si*28+28}", font=font(13), fill=INK)
    # 周刻度
    for k in range(0, DAYS, 7):
        d.line([(x + k * CELL, Y0 + 30), (x + k * CELL, Y0 + 36)], fill=(180, 170, 152), width=1)
    # 一次性作物窗口 D1–D20（28-7-1）
    d.rectangle([x + 2, Y0 + 44, x + 20 * CELL - 2, Y0 + 62], fill='#a9c98a' if si != 3 else '#cfdde4')
    d.text((x + 4, Y0 + 46), "一次性  D1–D20" if si != 3 else "冬季：不能播种", font=font(9, False), fill=INK)
    # 复收窗口 D1–D21
    d.rectangle([x + 2, Y0 + 68, x + 21 * CELL - 2, Y0 + 86], fill='#e8b878' if si != 3 else '#cfdde4')
    d.text((x + 4, Y0 + 70), "复收  D1–D21" if si != 3 else "（温室 P4 才例外）",
           font=font(9, False), fill=INK)
    # 节日 D15
    fx = x + 14 * CELL + CELL // 2
    d.polygon([(fx, Y0 + 92), (fx - 6, Y0 + 102), (fx + 6, Y0 + 102)], fill='#c8443a')
    d.text((fx - 16, Y0 + 104), "D15", font=font(9, False), fill='#c8443a')

# 天刻度
for i in range(0, 113, 7):
    tx = X0 + i * CELL
    d.line([(tx, Y0 + 122), (tx, Y0 + 128)], fill=(180, 170, 152), width=1)
    if i % 28 == 0:
        d.text((tx - 4, Y0 + 130), f"D{i}", font=font(9, False), fill=SUB)

# 说明
ty = Y0 + 168
notes = [
    ("一次性作物", "生长 3~11 天，收一次就没了；D20 之后播就来不及收，所以是硬窗口。"),
    ("复收作物", "种下后每隔 2~3 天收一次；D21 之后播，一季内收不到 2 次，不如不种。"),
    ("节日", "每季 D15：播种祭 / 夜市 / 丰收祭 / 星夜祭，广场两个摊位 (14,12)(21,12) 才实体化。"),
    ("冬季", "D85–D112 共 28 天：农田空转，内容换成钓鱼（3 个冰钓位）、下矿、牧场、镇子。"),
]
for a, b in notes:
    d.text((X0, ty), a, font=font(12), fill=(150, 70, 40))
    d.text((X0 + 92, ty), b, font=font(12, False), fill=(70, 58, 44))
    ty += 26

d.text((X0, ty + 8), "窗口算法：一次性 = 28 − 最长生长 11 − 1(收) ≈ 20；复收 = 28 − 5(最短生长) − 2(间隔) ≈ 21。",
       font=font(10, False), fill=SUB)

img.save(os.path.join(HERE, "p3c3-calendar.png"))
print("saved p3c3-calendar.png", img.size)
