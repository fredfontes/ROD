"""Recolour the ROD share image: logo into the pink/violet identity, sky and light lightly pink.

Everything outside the logo keeps its original colours; the grade is a soft tint, not a
gradient map, so the scene (cars, cranes, barrels) still reads as the approved art.
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SHARE = ROOT / 'assets' / 'share'
SRC = SHARE / 'og-orange.png'
DST = SHARE / 'og.png'

ACCENT = np.array([1.0, 0.169, 0.839])   # #ff2bd6
VIOLET = np.array([0.529, 0.231, 1.0])   # #873bff

img = Image.open(SRC).convert('RGB')
arr = np.asarray(img).astype(np.float32) / 255.0
h, w, _ = arr.shape


def rgb_to_hsv(a):
    mx = a.max(-1)
    mn = a.min(-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    hh = np.zeros_like(mx)
    m = d > 1e-6
    idx = m & (mx == r)
    hh[idx] = ((g - b)[idx] / d[idx]) % 6
    idx = m & (mx == g)
    hh[idx] = ((b - r)[idx] / d[idx]) + 2
    idx = m & (mx == b)
    hh[idx] = ((r - g)[idx] / d[idx]) + 4
    return hh / 6.0, s, mx


def hsv_to_rgb(hh, s, v):
    i = np.floor(hh * 6).astype(np.int32) % 6
    f = hh * 6 - np.floor(hh * 6)
    p = v * (1 - s)
    q = v * (1 - f * s)
    t = v * (1 - (1 - f) * s)
    out = np.zeros(hh.shape + (3,), dtype=np.float32)
    for k, (rr, gg, bb) in enumerate([(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]):
        sel = i == k
        out[..., 0][sel] = rr[sel]
        out[..., 1][sel] = gg[sel]
        out[..., 2][sel] = bb[sel]
    return out


# ── logo mask: the box, further limited to the detailed metal of the letters ─────
from PIL import ImageDraw
mask = Image.new('L', (w, h), 0)
d = ImageDraw.Draw(mask)
d.rectangle([18, 0, 480, 210], fill=255)
box = np.asarray(mask.filter(ImageFilter.GaussianBlur(10))).astype(np.float32) / 255.0

# metal is full of edges; the sky behind the letters is a smooth gradient, so local
# detail separates the two and keeps the holes in R/O/D from turning pink.
lum = arr.mean(-1)
blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32) / 255.0
detail = np.clip(np.abs(lum - blur) * 9.0, 0, 1)
detail = np.asarray(Image.fromarray((detail * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32) / 255.0
glow = np.clip((lum - 0.55) / 0.3, 0, 1)
m = (np.clip(detail * 1.6 + glow * 0.9, 0, 1) * box)[..., None]

hh, ss, vv = rgb_to_hsv(arr)
# Pink-violet logo: keep the molten-metal shading, rotate the hue to magenta and lift saturation.
new_h = np.full_like(hh, 0.845)
# a little variation keeps the three letters from going flat
new_h = new_h - (hh - 0.05) * 0.06
new_s = np.clip(ss * 1.12, 0, 1)
logo = hsv_to_rgb(np.mod(new_h, 1.0), new_s, np.clip(vv * 1.03, 0, 1))
arr = arr * (1 - m) + logo * m

# ── soft pink grade on the sky and light ─────────────────────────────────────────
yy = np.linspace(0, 1, h)[:, None, None]
sky = np.clip((0.62 - yy) / 0.62, 0, 1) ** 1.4          # 1 at the top, 0 by mid-frame
sky = np.broadcast_to(sky, (h, w, 1))
tint = VIOLET * 0.55 + ACCENT * 0.45
arr = arr * (1 - sky * 0.16) + (arr * tint * 1.25 + tint * 0.10) * (sky * 0.16)

lum = (arr * np.array([0.299, 0.587, 0.114])).sum(-1, keepdims=True)
glow = np.clip((lum - 0.55) / 0.45, 0, 1)               # highlights catch the neon light
arr = arr * (1 - glow * 0.07) + (arr * tint * 1.3) * (glow * 0.07)
arr = np.clip(arr * 1.01, 0, 1)

Image.fromarray((arr * 255).astype(np.uint8)).save(DST, optimize=True)
print('wrote', DST)
