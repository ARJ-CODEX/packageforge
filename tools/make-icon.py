#!/usr/bin/env python3
"""PackageForge icon generator by A.R.J.

Flat 2D artwork: a glossy black rounded frame (transparent outside), a
gold-taped package cube in vivid red with gold faces, and a red seal.
No white or off-white anywhere. The complete artwork sits inside the
frame with safe-zone padding so launcher masks never crop it.
Also renders a contact sheet: circle / squircle / rounded masks and
96/64/48/32 px sizes, for visual framing approval.
"""
from PIL import Image, ImageDraw
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 1024

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def vgrad(size, top, bottom):
    img = Image.new("RGB", (1, size))
    for y in range(size):
        img.putpixel((0, y), lerp(top, bottom, y / max(1, size - 1)))
    return img.resize((size, size))

def rounded_mask(size, inset, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([inset, inset, size - inset - 1, size - inset - 1],
                        radius=radius, fill=255)
    return m

def draw_icon(size=S):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # Glossy black frame body, transparent outside.
    inset = int(size * 0.045)
    radius = int(size * 0.20)
    body = vgrad(size, (42, 42, 52), (8, 8, 11)).convert("RGBA")
    img.paste(body, (0, 0), rounded_mask(size, inset, radius))
    d = ImageDraw.Draw(img)
    # Gold frame line, then a thin red inner line (FORGE: black dominant,
    # gold next, red accent).
    d.rounded_rectangle([inset, inset, size - inset - 1, size - inset - 1],
                        radius=radius, outline=(232, 185, 62, 255),
                        width=max(2, int(size * 0.016)))
    i2 = inset + int(size * 0.030)
    d.rounded_rectangle([i2, i2, size - i2 - 1, size - i2 - 1],
                        radius=int(radius * 0.86), outline=(224, 35, 46, 255),
                        width=max(1, int(size * 0.007)))
    # Gloss highlight: soft gold-tinted sheen across the top (never white).
    sheen = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.ellipse([-size * 0.25, -size * 0.62, size * 1.25, size * 0.30],
               fill=(255, 190, 70, 34))
    img.alpha_composite(Image.composite(
        sheen, Image.new("RGBA", (size, size), (0, 0, 0, 0)),
        rounded_mask(size, inset, radius)))
    d = ImageDraw.Draw(img)

    # Package cube, centered, inside the safe zone.
    cx, cy = size * 0.50, size * 0.52
    w = size * 0.255          # half width of cube
    top_h = size * 0.145      # top face height
    body_h = size * 0.300     # side face height
    top = [(cx, cy - top_h - body_h * 0.42), (cx + w, cy - body_h * 0.42),
           (cx, cy + top_h - body_h * 0.42), (cx - w, cy - body_h * 0.42)]
    left = [top[3], top[2], (cx, cy + top_h - body_h * 0.42 + body_h),
            (cx - w, cy - body_h * 0.42 + body_h)]
    right = [top[2], top[1], (cx + w, cy - body_h * 0.42 + body_h),
             (cx, cy + top_h - body_h * 0.42 + body_h)]
    d.polygon(left, fill=(146, 16, 26, 255))     # deep red, shaded side
    d.polygon(right, fill=(224, 35, 46, 255))    # vivid glossy red
    d.polygon(top, fill=(232, 185, 62, 255))     # shiny gold lid
    # Gold tape cross on the lid.
    tape = size * 0.052
    d.polygon([(cx - tape, cy - top_h - body_h * 0.42 + tape * 0.55),
               (cx + tape, cy - top_h - body_h * 0.42 + tape * 0.55),
               (cx + tape, cy + top_h - body_h * 0.42 - tape * 0.55),
               (cx - tape, cy + top_h - body_h * 0.42 - tape * 0.55)],
              fill=(255, 205, 80, 255))
    # Tape down the front seam.
    seam_top = cy + top_h - body_h * 0.42
    d.polygon([(cx - tape, seam_top - tape * 0.55), (cx + tape, seam_top - tape * 0.55),
               (cx + tape, seam_top + body_h - tape * 0.55),
               (cx, seam_top + body_h),
               (cx - tape, seam_top + body_h - tape * 0.55)],
              fill=(201, 148, 32, 255))
    # Edge definition in dark gold, no white strokes.
    for face in (left, right, top):
        d.line(face + [face[0]], fill=(90, 58, 6, 255),
               width=max(2, int(size * 0.008)), joint="curve")
    # Red seal disc with a gold ring, lower right of the cube.
    sx, sy, sr = cx + w * 0.78, cy + body_h * 0.52, size * 0.088
    d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(224, 35, 46, 255),
              outline=(255, 205, 80, 255), width=max(2, int(size * 0.012)))
    # Gold check mark on the seal.
    lw = max(3, int(size * 0.020))
    d.line([(sx - sr * 0.48, sy + sr * 0.02), (sx - sr * 0.14, sy + sr * 0.42),
            (sx + sr * 0.52, sy - sr * 0.40)],
           fill=(255, 205, 80, 255), width=lw, joint="curve")
    return img

def mask_preview(icon, kind, size=256):
    base = icon.resize((size, size), Image.LANCZOS)
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    if kind == "circle":
        d.ellipse([0, 0, size - 1, size - 1], fill=255)
    elif kind == "squircle":
        pts = []
        for i in range(360):
            t = math.radians(i)
            c, s = math.cos(t), math.sin(t)
            r = size / 2
            x = r + r * math.copysign(abs(c) ** 0.55, c)
            y = r + r * math.copysign(abs(s) ** 0.55, s)
            pts.append((x, y))
        d.polygon(pts, fill=255)
    else:  # rounded square
        d.rounded_rectangle([0, 0, size - 1, size - 1],
                            radius=int(size * 0.22), fill=255)
    out = Image.new("RGBA", (size, size), (24, 24, 30, 255))
    out.paste(base, (0, 0), Image.composite(base.split()[3],
              Image.new("L", (size, size), 0), m))
    return out

def main():
    icon = draw_icon()
    outputs = {
        "icon-1024.png": 1024, "icon-512.png": 512, "icon-192.png": 192,
        "icon-maskable-512.png": 512, "apple-touch-icon.png": 180,
    }
    for name, size in outputs.items():
        icon.resize((size, size), Image.LANCZOS).save(os.path.join(ROOT, name))
    icon.resize((64, 64), Image.LANCZOS).save(
        os.path.join(ROOT, "favicon.ico"),
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    # Contact sheet on a dark background (sheet background is not the icon).
    sheet = Image.new("RGBA", (1024, 640), (18, 18, 22, 255))
    for i, kind in enumerate(["circle", "squircle", "rounded"]):
        sheet.paste(mask_preview(icon, kind, 300), (24 + i * 332, 24))
    x = 24
    for size in (96, 64, 48, 32):
        sheet.paste(icon.resize((size, size), Image.LANCZOS), (x, 380))
        x += size + 48
    sheet.paste(icon.resize((220, 220), Image.LANCZOS), (760, 380))
    sheet.save(os.path.join(ROOT, "icon-contact-sheet.png"))
    print("icon files written")

if __name__ == "__main__":
    main()
