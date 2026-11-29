"""Cut the ROD lockup out of the share image so the boot screen and menus can reuse it.

The lockup sits on a smooth sky, so a luminance key keeps a bright halo around the metal.
Instead the sky is removed with a border flood fill: it walks the smooth gradient from the
frame edges and stops at the hard edges of the letters and of the subtitle plate.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'share' / 'og.png'
DST = ROOT / 'assets' / 'share' / 'logo.png'

BOX = (24, 6, 486, 200)
SENTINEL = (255, 0, 255)      # colour used to tag the sky pixels
TOL = 92                      # flood tolerance: follows the smooth sky, stops at the hard metal edges

img = Image.open(SRC).convert('RGB').crop(BOX)
w, h = img.size

# seeds all around the frame so no pocket of sky is left behind
work = img.copy()
px = work.load()
seeds = [(x, 0) for x in range(0, w, 12)] + [(x, h - 1) for x in range(0, w, 12)]
seeds += [(0, y) for y in range(0, h, 12)] + [(w - 1, y) for y in range(0, h, 12)]
for s in seeds:
    if px[s] == SENTINEL:
        continue
    ImageDraw.floodfill(work, s, SENTINEL, thresh=TOL)

arr = np.asarray(img).astype(np.float32) / 255.0
tagged = np.all(np.asarray(work) == np.array(SENTINEL, dtype=np.uint8), axis=-1)

alpha = np.where(tagged, 0.0, 1.0).astype(np.float32)
# one-pixel feather so the cut does not look like scissors work
alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32) / 255.0
alpha = np.clip((alpha - 0.25) / 0.6, 0, 1)

# tidy the cut: nothing outside the lockup frame, and nothing right of the plate
alpha[:4, :] = 0
alpha[-2:, :] = 0
alpha[:, :4] = 0
alpha[:, -2:] = 0
yy2, xx2 = np.mgrid[0:h, 0:w]
alpha[(yy2 > 120) & (xx2 > 450)] = 0
alpha[(yy2 < 118) & (xx2 > 452)] = 0

rgba = np.dstack([arr, alpha])
out = Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA')
out.save(DST)

preview = Image.new('RGBA', (out.width * 2, out.height * 2), (20, 14, 24, 255))
preview.alpha_composite(out.resize((out.width * 2, out.height * 2), Image.LANCZOS))
preview.convert('RGB').save(ROOT / 'shots' / 'v07' / 'logo-on-dark.png')
print('wrote', DST, out.size, 'sky pixels removed:', int(tagged.sum()))
