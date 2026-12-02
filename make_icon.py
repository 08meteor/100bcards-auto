#!/usr/bin/env python3
"""生成启动器图标：紫蓝渐变圆角底 + 卡包 + 绿色开始按钮 + 星光（纯标准库，无依赖）"""
import struct, zlib, os

S = 1024          # 超采样画布（2x 抗锯齿）
OUT = 512         # 输出尺寸


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def in_roundrect(px, py, x0, y0, x1, y1, r):
    if px < x0 or px > x1 or py < y0 or py > y1:
        return False
    cx = min(max(px, x0 + r), x1 - r)
    cy = min(max(py, y0 + r), y1 - r)
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def in_circle(px, py, cx, cy, r):
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def in_diamond(px, py, cx, cy, r):
    return abs(px - cx) + abs(py - cy) <= r


def in_triangle(px, py, ax, ay, bx, by, cxx, cyy):
    def sign(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
    d1 = sign((px, py), (ax, ay), (bx, by))
    d2 = sign((px, py), (bx, by), (cxx, cyy))
    d3 = sign((px, py), (cxx, cyy), (ax, ay))
    neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (neg and pos)


# 颜色
C_BG1 = (110, 88, 255)     # 紫蓝
C_BG2 = (44, 190, 255)     # 天蓝
C_PACK = (250, 251, 255)   # 卡包白
C_PACK_LO = (225, 231, 245)
C_GOLD = (255, 199, 60)    # 金色封条
C_GREEN = (46, 199, 108)   # 开始按钮
C_WHITE = (255, 255, 255)

img = [[None] * S for _ in range(S)]
for y in range(S):
    for x in range(S):
        c = None
        # 背景：圆角矩形 + 对角渐变
        if in_roundrect(x, y, 24, 24, S - 24, S - 24, 216):
            t = (x + y) / (2 * S)
            c = lerp(C_BG1, C_BG2, t)
            # 斜向高光带
            d = abs((x - y) - 180)
            if d < 90:
                c = lerp(c, C_WHITE, 0.10 * (1 - d / 90))
            # 卡包主体
            if in_roundrect(x, y, 320, 210, 704, 726, 56):
                g = (y - 210) / 516
                c = lerp(C_PACK, C_PACK_LO, g)
                # 金色封条（卡包顶部）
                if y <= 316:
                    c = C_GOLD
                # 撕条虚线
                elif 316 < y <= 336 and (x // 40) % 2 == 0:
                    c = lerp(C_GOLD, C_WHITE, 0.55)
            # 绿色开始按钮
            if in_circle(x, y, 648, 668, 128):
                c = C_GREEN
                if in_triangle(x, y, 612, 596, 612, 740, 736, 668):
                    c = C_WHITE
            # 星光
            for (sx, sy, sr) in [(232, 250, 60), (790, 300, 46), (260, 640, 40)]:
                if in_diamond(x, y, sx, sy, sr):
                    c = C_WHITE
        img[y][x] = ((*c, 255) if c else (0, 0, 0, 0))  # 透明角落

# 2x2 下采样到 512，带 alpha
rows = []
for yy in range(OUT):
    row = bytearray()
    for xx in range(OUT):
        px = [img[2 * yy + j][2 * xx + i] for j in range(2) for i in range(2)]
        alpha = sum(1 for p in px if p[3] > 127) / 4
        vis = [p for p in px if p[3] > 127]
        if vis:
            rgb = tuple(round(sum(p[i] for p in vis) / len(vis)) for i in range(3))
        else:
            rgb = (0, 0, 0)
        row += bytes(rgb) + bytes((round(alpha * 255),))
    rows.append(bytes(row))

# 写 PNG（RGBA）
raw = b''.join(b'\x00' + r for r in rows)
def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
png = (b'\x89PNG\r\n\x1a\n'
       + chunk(b'IHDR', struct.pack('>IIBBBBB', OUT, OUT, 8, 6, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(raw, 9))
       + chunk(b'IEND', b''))

out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icon.png')
with open(out_path, 'wb') as f:
    f.write(png)
print('已生成:', out_path, len(png), 'bytes')
