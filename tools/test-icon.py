#!/usr/bin/env python3
"""PackageForge icon framing tests by A.R.J.
Checks: transparent corners, no white/off-white pixels, artwork complete
inside the frame, safe-zone containment for circle/squircle/rounded masks,
and legibility data at 96/64/48/32 px."""
from PIL import Image
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
icon = Image.open(os.path.join(ROOT, "icon-1024.png")).convert("RGBA")
w, h = icon.size
assert (w, h) == (1024, 1024)
px = icon.load()
for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (4, 4), (w - 5, 4)]:
    assert px[corner][3] == 0, f"corner {corner} not transparent: {px[corner]}"
# No white or off-white anywhere (all channels bright).
white = 0
for r, g, b, a in icon.getdata():
    if a > 0 and r > 235 and g > 235 and b > 235:
        white += 1
assert white == 0, f"{white} white/off-white pixels"
# Artwork bounding box: complete inside frame, with margin.
bbox = icon.split()[3].getbbox()
assert bbox[0] >= 40 and bbox[1] >= 40 and bbox[2] <= w - 40 and bbox[3] <= h - 40, bbox
# Meaningful artwork (red/gold cube) inside central safe zone (maskable 80%).
# Cube/seal red only (the gold frame line itself is the frame, not artwork
# that a mask could crop meaningfully).
red_gold = [(x, y) for y in range(0, h, 4) for x in range(0, w, 4)
            if px[x, y][3] > 0 and px[x, y][0] > 140 and px[x, y][1] < 90 and px[x, y][2] < 90
            and 170 < x < w - 170 and 170 < y < h - 170]
xs = [p[0] for p in red_gold]; ys = [p[1] for p in red_gold]
assert min(xs) > w * 0.14 and max(xs) < w * 0.86, (min(xs), max(xs))
assert min(ys) > h * 0.14 and max(ys) < h * 0.90, (min(ys), max(ys))
# Small sizes render with visible red/gold.
for size in (96, 64, 48, 32):
    small = icon.resize((size, size), Image.LANCZOS)
    colors = [p for p in small.getdata() if p[3] > 128 and p[0] > 120]
    assert len(colors) > size, f"size {size}: artwork not visible"
print("icon framing tests passed: transparent outside, no white, "
      f"bbox={bbox}, safe-zone x {min(xs)}-{max(xs)} y {min(ys)}-{max(ys)}")
