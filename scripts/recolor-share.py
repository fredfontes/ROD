"""Recolour the share assets (OG image + favicon) into the ROD pink/violet identity.

Keeps every pixel where it is and only remaps colour: luminance is pushed through a
ramp built from the design tokens (deep purple shadows, violet mids, hot-pink highlights),
then a touch of the original image is blended back so surface detail survives.
"""
from PIL import Image, ImageFilter
import numpy as np
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHARE = ROOT / 'assets' / 'share'

# Design tokens
BG = (0x14, 0x0e, 0x18)
VIOLET = (0x87, 0x3b, 0xff)
ACCENT = (0xff, 0x2b, 0xd6)
PLUM = (0x68, 0x40, 0x52)
DEEP = (0x0b, 0x07, 0x10)
MID = (0x3a, 0x1c, 0x46)
LILAC = (0xb9, 0x8f, 0xd6)


def ramp(stops):
    """Build a 256-entry LUT from (position, rgb) stops."""
    stops = sorted(stops)
    out = np.zeros((256, 3), dtype=np.float32)
    for i in range(256):
        t = i / 255
        for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
            if p0 <= t <= p1:
                k = (t - p0) / max(1e-6, p1 - p0)
                out[i] = [c0[j] + (c1[j] - c0[j]) * k for j in range(3)]
                break
        else:
            out[i] = stops[-1][1]
    return out


def recolor(src: Path, dst: Path, stops, keep=0.22, contrast=1.0, lift=0.0):
    img = Image.open(src).convert('RGB')
    arr = np.asarray(img).astype(np.float32) / 255.0
    lum = arr[..., 0] * 0.299 + arr[..., 1] * 0.587 + arr[..., 2] * 0.114
    lum = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))).astype(np.float32) / 255.0
    lum = np.clip((lum - 0.5) * contrast + 0.5 + lift, 0, 1)
    lut = ramp(stops) / 255.0
    mapped = lut[(lum * 255).astype(np.int32)]
    out = mapped * (1 - keep) + arr * keep
    # keep a hint of the mapped colour's punch in the highlights
    hot = np.clip((lum - 0.72) / 0.28, 0, 1)[..., None]
    out = out * (1 - hot * 0.25) + np.array(ACCENT, dtype=np.float32) / 255.0 * (hot * 0.25)
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(dst, optimize=True)
    print('wrote', dst)


og_stops = [
    (0.00, (0x08, 0x05, 0x12)),
    (0.16, (0x1b, 0x10, 0x33)),
    (0.34, (0x30, 0x1b, 0x52)),
    (0.50, (0x4c, 0x22, 0x78)),
    (0.64, (0x6d, 0x2c, 0xa4)),
    (0.76, (0xa2, 0x2c, 0xd8)),
    (0.88, ACCENT),
    (1.00, (0xff, 0xdc, 0xf7)),
]

fav_stops = [
    (0.00, (0x0e, 0x08, 0x14)),
    (0.14, (0x22, 0x10, 0x2f)),
    (0.30, (0x3d, 0x16, 0x56)),
    (0.46, (0x6a, 0x24, 0xa8)),
    (0.60, (0xa8, 0x3b, 0xff)),
    (0.72, ACCENT),
    (0.86, (0xff, 0x8c, 0xe8)),
    (1.00, (0xff, 0xf0, 0xfb)),
]

for name in ('og.png', 'favicon.png'):
    p = SHARE / name
    backup = SHARE / (name.replace('.png', '-orange.png'))
    if not backup.exists():
        shutil.copy2(p, backup)
    # always recolour from the untouched original so repeated runs never stack
    if name == 'og.png':
        recolor(backup, p, og_stops, keep=0.1, contrast=1.1, lift=0.02)
    else:
        recolor(backup, p, fav_stops, keep=0.05, contrast=1.28, lift=0.06)
