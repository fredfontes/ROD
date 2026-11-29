"""Recolour the ROD share image: pink/violet logo plus a rosy sky that lights the scene.

The sky is shifted towards rose/violet by rotating its hue (keeping its luminance and
gradient) instead of painting a flat overlay, and that same rose light is then mixed back
into the scene's highlights, so the whole frame feels lit by a violet-pink sunset without
turning purple. Everything starts from the untouched `og-orange.png`.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SHARE = ROOT / 'assets' / 'share'
SRC = SHARE / 'og-orange.png'
DST = SHARE / 'og.png'

ACCENT = np.array([1.0, 0.169, 0.839])   # #ff2bd6
VIOLET = np.array([0.529, 0.231, 1.0])   # #873bff
ROSE = np.array([1.0, 0.55, 0.72])       # warm rose light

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
mask = Image.new('L', (w, h), 0)
d = ImageDraw.Draw(mask)
d.rectangle([18, 0, 480, 210], fill=255)
box = np.asarray(mask.filter(ImageFilter.GaussianBlur(10))).astype(np.float32) / 255.0

lum = arr.mean(-1)
blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32) / 255.0
detail = np.clip(np.abs(lum - blur) * 9.0, 0, 1)
detail = np.asarray(Image.fromarray((detail * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32) / 255.0
glow = np.clip((lum - 0.55) / 0.3, 0, 1)
m = (np.clip(detail * 1.6 + glow * 0.9, 0, 1) * box)[..., None]

# ── sky: rotate the sunset towards rose/violet, keeping its gradient ────────────
yy = np.linspace(0, 1, h)[:, None, None]
# 1 at the very top, fading out a little above the horizon (~0.46 of the frame)
sky_w = np.clip((0.52 - yy) / 0.52, 0, 1) ** 0.85
sky_w = np.broadcast_to(sky_w, (h, w, 1))

hh, ss, vv = rgb_to_hsv(arr)
target_h = np.broadcast_to((0.80 + yy * 0.14)[..., 0], (h, w))   # violet at the top, rose near the horizon
hue_mix = np.clip(sky_w * 0.46, 0, 1)[..., 0]     # partial rotation keeps the sunset believable
delta_h = ((target_h - hh + 0.5) % 1.0) - 0.5   # shortest path around the colour wheel
new_h = hh + delta_h * hue_mix
new_s = np.clip(ss * (1 - sky_w[..., 0] * 0.08), 0, 1)
new_v = np.clip(vv * (1 + sky_w[..., 0] * 0.05), 0, 1)
sky = hsv_to_rgb(np.mod(new_h, 1.0), new_s, new_v)
arr = arr * (1 - sky_w) + sky * sky_w

# a whisper of violet in the upper sky for the dystopian mood
top = np.clip((0.34 - yy) / 0.34, 0, 1) ** 1.2
top = np.broadcast_to(top, (h, w, 1))
arr = arr * (1 - top * 0.16) + (arr * 0.55 + VIOLET * 0.45) * (top * 0.16)

# ── the rose light spills onto the scene ───────────────────────────────────────
lum = (arr * np.array([0.299, 0.587, 0.114])).sum(-1, keepdims=True)
hi = np.clip((lum - 0.42) / 0.58, 0, 1) ** 1.15       # highlights catch the pink sunset
arr = arr * (1 - hi * 0.18) + (arr * ROSE * 1.16) * (hi * 0.18)
cast = np.array([1.035, 0.955, 1.01])                 # faint pink ambient over the whole frame
cw = np.clip(1 - hi * 0.7, 0, 1)
arr = arr * (1 - cw) + arr * cast * cw

lo = np.clip((0.34 - lum) / 0.34, 0, 1)               # shadows cool towards violet
arr = arr * (1 - lo * 0.06) + (arr * 0.82 + VIOLET * 0.18) * (lo * 0.06)

# ── pink-violet logo on top of the new light ──────────────────────────────────
hh2, ss2, vv2 = rgb_to_hsv(arr)
new_h = np.full_like(hh2, 0.845) - (hh2 - 0.05) * 0.06
new_s = np.clip(ss2 * 1.12, 0, 1)
logo = hsv_to_rgb(np.mod(new_h, 1.0), new_s, np.clip(vv2 * 1.03, 0, 1))
arr = arr * (1 - m) + logo * m

# keep the neon logo crisp: a small accent bloom around it
accent_lum = np.clip((np.asarray(Image.fromarray((np.clip(m[..., 0] * 255, 0, 255)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))).astype(np.float32) / 255.0 - 0.15) * 1.6, 0, 1)[..., None]
arr = np.clip(arr + ACCENT * accent_lum * 0.05, 0, 1)

Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(DST, optimize=True)
print('wrote', DST)
