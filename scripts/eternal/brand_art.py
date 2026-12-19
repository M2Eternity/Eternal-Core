# Core's installer art (src-tauri/icons/installer-*.bmp) and app icons, from the final Mark V PNGs.
# Usage: python scripts/eternal/brand_art.py src-tauri/icons <mark-v-final>/png/core
# icon.ico and setup.ico are copies of the final files' ico/core.ico.
import re, sys
from PIL import Image, ImageDraw, ImageChops

MARK = sys.argv[2] if len(sys.argv) > 2 else "mark-v-final/png/core"
OUT = sys.argv[1]
LETTERS = [
  "M 0 11 C 0 4.2 4.5 0 11.5 0 H 32 V 6.6 H 12.2 C 9 6.6 7.2 8.4 7.2 11.6 V 28.4 C 7.2 31.6 9 33.4 12.2 33.4 H 32 V 40 H 11.5 C 4.5 40 0 35.8 0 29 Z",
  "M 44 11 C 44 4.2 48.5 0 55.5 0 H 68.5 C 75.5 0 80 4.2 80 11 V 29 C 80 35.8 75.5 40 68.5 40 H 55.5 C 48.5 40 44 35.8 44 29 Z M 51.2 11.6 V 28.4 C 51.2 31.6 53 33.4 56.2 33.4 H 67.8 C 71 33.4 72.8 31.6 72.8 28.4 V 11.6 C 72.8 8.4 71 6.6 67.8 6.6 H 56.2 C 53 6.6 51.2 8.4 51.2 11.6 Z",
  "M 94 0 H 118 C 124.8 0 129 4.2 129 10.8 C 129 16 125.8 19.8 120.5 21.2 L 130 40 H 121.8 L 113 22.6 H 101.2 V 40 H 94 Z M 101.2 6.6 V 16.2 H 117.2 C 120.2 16.2 121.8 14.4 121.8 11.4 C 121.8 8.4 120.2 6.6 117.2 6.6 Z",
  "M 142 0 H 174 V 6.6 H 149.2 V 16.5 H 170 V 23.1 H 149.2 V 33.4 H 174 V 40 H 142 Z",
]

def subpaths(d):
    tokens = re.findall(r"[MLHVCZ]|-?\d*\.?\d+", d)
    i, cur, x, y, out = 0, None, 0.0, 0.0, []
    def num():
        nonlocal i
        v = float(tokens[i]); i += 1; return v
    while i < len(tokens):
        t = tokens[i]
        if t.isalpha(): cmd = t; i += 1
        if cmd == "M": x, y = num(), num(); cur = [(x, y)]; out.append(cur)
        elif cmd == "L": x, y = num(), num(); cur.append((x, y))
        elif cmd == "H": x = num(); cur.append((x, y))
        elif cmd == "V": y = num(); cur.append((x, y))
        elif cmd == "C":
            x1, y1, x2, y2, x3, y3 = (num() for _ in range(6))
            for k in range(1, 13):
                s = k / 12
                bx = (1-s)**3*x + 3*(1-s)**2*s*x1 + 3*(1-s)*s*s*x2 + s**3*x3
                by = (1-s)**3*y + 3*(1-s)**2*s*y1 + 3*(1-s)*s*s*y2 + s**3*y3
                cur.append((bx, by))
            x, y = x3, y3
        elif cmd == "Z": pass
    return out

def letters(height, color):
    scale = height / 40 * 4
    w, h = int(174 * scale) + 8, int(40 * scale) + 8
    mask = Image.new("1", (w, h), 0)
    for d in LETTERS:
        for poly in subpaths(d):
            layer = Image.new("1", (w, h), 0)
            ImageDraw.Draw(layer).polygon([(px * scale + 4, py * scale + 4) for px, py in poly], fill=1)
            mask = ImageChops.logical_xor(mask, layer)
    alpha = mask.convert("L").resize((w // 4, h // 4), Image.LANCZOS)
    img = Image.new("RGBA", alpha.size, color); img.putalpha(alpha)
    return img

def mark(kind, size):
    src = Image.open(f"{MARK}/{kind}/core-{kind}-512.png").convert("RGBA")
    return src.resize((size, size), Image.LANCZOS)

# Installer welcome (WiX dialog, 493 x 312): Aster's layout, ink panel on the left, paper on the right.
welcome = Image.new("RGB", (493, 312), (0xF4, 0xF4, 0xF1))
ImageDraw.Draw(welcome).rectangle([0, 0, 163, 311], fill=(0, 0, 0))
logo = mark("keyhole-hero", 104)
welcome.paste(logo, ((164 - 104) // 2, 82), logo)
word = letters(15, (0xE8, 0xEE, 0xF5, 255))
welcome.paste(word, ((164 - word.width) // 2, 196), word)
welcome.save(f"{OUT}/installer-welcome.bmp")
# Installer banner (493 x 58): paper with the mark at the right, where Aster had its «a».
banner = Image.new("RGB", (493, 58), (0xF4, 0xF4, 0xF1))
small = mark("keyhole-hero", 50)
banner.paste(small, (493 - 50 - 10, 4), small)
banner.save(f"{OUT}/installer-banner.bmp")
# App icons: the orb (core.ico in the final files).
orb = Image.open(f"{MARK}/orb-hero/core-orb-hero-512.png").convert("RGBA")
for name, size in [("32x32.png", 32), ("64x64.png", 64), ("128x128.png", 128), ("128x128@2x.png", 256), ("icon.png", 512),
                   ("Square30x30Logo.png", 30), ("Square44x44Logo.png", 44), ("Square71x71Logo.png", 71), ("Square89x89Logo.png", 89),
                   ("Square107x107Logo.png", 107), ("Square142x142Logo.png", 142), ("Square150x150Logo.png", 150),
                   ("Square284x284Logo.png", 284), ("Square310x310Logo.png", 310), ("StoreLogo.png", 50)]:
    orb.resize((size, size), Image.LANCZOS).save(f"{OUT}/{name}")
orb.save(f"{OUT}/icon.icns")
print("ok")
