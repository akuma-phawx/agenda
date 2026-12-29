"""Draw the app icon: the core from Today inside its dial. Writes every size in public/.

The sphere is the one src/nova/CoreSphere.tsx draws (the same way of placing the points, the same lines between them),
with fewer and bigger points so it still reads at the size of a Home Screen icon. Colours are the app's own: green for
all well, violet for what is behind you, ember for now.

usage: python3 scripts/make_icon.py        needs: pip install numpy pillow
"""
import math
import pathlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

PUB = pathlib.Path(__file__).resolve().parent.parent / 'public'
S = 1024                                   # drawn at this size, then scaled down
OK, VIOLET, EMBER, BG = (0x5F, 0xE3, 0xA8), (0xB0, 0x8C, 0xFF), (0xFF, 0x9A, 0x4D), (0x05, 0x07, 0x08)
NOW = 14.6 / 24                            # where the hand stands, as a part of the day: midnight at the bottom, noon overhead
rgb = lambda c: np.array(c, float) / 255


def sphere(n):
    """The points (x, y, z, size, white) and the pairs joined by a line."""
    seed = 7

    def rnd():
        nonlocal seed
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
    pts = []
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        a, k = i * 2.399963 + rnd() * 0.9, math.sqrt(1 - y * y)
        r = 0.92 + rnd() * 0.1 if rnd() < 0.72 else 0.12 + 0.8 * rnd()
        big = rnd()
        pts.append((math.cos(a) * k * r, y * r, math.sin(a) * k * r, 2.5 if big > 0.965 else 1.55 if big > 0.76 else 0.8 + rnd() * 0.45, rnd()))
    p = np.array(pts)
    spin, tilt = 0.4, 0.32
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    x, z = x * math.cos(spin) + z * math.sin(spin), z * math.cos(spin) - x * math.sin(spin)
    y, z = y * math.cos(tilt) - z * math.sin(tilt), y * math.sin(tilt) + z * math.cos(tilt)
    p[:, 0], p[:, 1], p[:, 2] = x, y, z
    joined = []
    for i in range(0, n, 2):
        d = ((p[i + 2::2, :3] - p[i, :3]) ** 2).sum(1)
        joined += [(i, i + 2 + 2 * j) for j in np.flatnonzero(d < 0.055)[:3]]
    return p, joined


def splat(img, x, y, r, colour, light):
    """One glowing point: a hard middle and a soft edge, added to what is there."""
    R = r * 3.2
    x0, x1, y0, y1 = max(0, int(x - R)), min(S, int(x + R) + 2), max(0, int(y - R)), min(S, int(y + R) + 2)
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - x, yy - y) / r
    a = np.clip(1.6 - d * 1.25, 0, 1) + 0.42 * np.clip(1 - d / 3.2, 0, 1) ** 2.4
    img[y0:y1, x0:x1] += a[..., None] * colour * light


def blur(img, r):
    out = [Image.fromarray(np.clip(img[..., k], 0, 4).astype(np.float32), 'F').resize((S // 4, S // 4), Image.BILINEAR) for k in range(3)]
    out = [np.array(Image.fromarray(np.clip(np.array(c) * 60, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r / 4)).resize((S, S), Image.BICUBIC), float) / 60 for c in out]
    return np.stack(out, -1)


def mask(draw_it):
    """Something drawn as a shape: how much of each pixel it covers."""
    m = Image.new('L', (S * 2, S * 2), 0)
    draw_it(ImageDraw.Draw(m), 2)
    return np.array(m.resize((S, S), Image.LANCZOS), float)[..., None] / 255


def draw(size=1.0, points=900, dot=1.0, line=1.0):
    """`size`: 1 fills the icon; less leaves room for a mask that cuts the edges off. `dot`, `line`: bolder, for the tiny sizes."""
    c, ring, radius = S / 2, S * 0.405 * size, S * 0.285 * size
    yy, xx = np.mgrid[0:S, 0:S]
    d = np.hypot(xx - c, yy - c) / S / size
    img = np.zeros((S, S, 3)) + rgb(BG)
    img += np.exp(-(d / 0.30) ** 2)[..., None] * rgb(OK) * 0.34          # the light it stands in
    img += np.exp(-((d - 0.405) / 0.11) ** 2)[..., None] * rgb(VIOLET) * 0.10
    img += np.exp(-(d / 0.085) ** 2)[..., None] * (rgb(OK) * 0.5 + 0.5) * 0.55  # its heart

    # the core
    p, joined = sphere(points)
    f = 3.4 / (3.4 - p[:, 2])
    X, Y = c + p[:, 0] * f * radius, c + p[:, 1] * f * radius
    near = np.clip(p[:, 2] * 0.5 + 0.5, 0, 1)
    dist = np.hypot(p[:, 0], p[:, 1])
    rim = np.clip((dist - 0.76) / 0.24, 0, 1)
    light = 0.16 + 1.0 * near ** 2 + 0.55 * rim
    lines = np.zeros((S, S, 1))
    for lo, hi, w in ((0, 0.45, 0.16), (0.45, 0.75, 0.3), (0.75, 1.01, 0.5)):
        lines += w * mask(lambda g, k: [g.line([(X[i] * k, Y[i] * k), (X[j] * k, Y[j] * k)], fill=255, width=int(2.6 * k * size))
                                        for i, j in joined if lo <= (near[i] + near[j]) / 2 < hi])
    core = lines * rgb(OK)
    white = np.ones(3)
    for i in np.argsort(p[:, 2]):
        r3 = np.linalg.norm(p[i, :3])
        k = min(1, max(0, 1 - r3 / 0.7) * 0.75 + (0.55 if p[i, 4] > 0.93 else 0.12 * near[i]))
        splat(core, X[i], Y[i], (2.5 + 2.3 * p[i, 3]) * f[i] * size * dot, rgb(OK) * (1 - k) + white * k, light[i])
    img += core + blur(core, 16) * 0.75 + blur(core, 60) * 0.55

    # the dial: the day so far in violet, the rest a faint ring, the hand at now
    a = lambda part: 90 + part * 360                                       # PIL counts clockwise from three o'clock
    box = lambda k: [(c - ring) * k, (c - ring) * k, (c + ring) * k, (c + ring) * k]
    wide = 17 * size * line
    rest = mask(lambda g, k: g.arc(box(k), a(NOW), a(1), fill=255, width=int(7 * size * line * k)))
    gone = mask(lambda g, k: g.arc(box(k), a(0), a(NOW), fill=255, width=int(wide * k)))
    t = math.radians(a(NOW))
    at = lambda r: (c + r * math.cos(t), c + r * math.sin(t))
    hand = mask(lambda g, k: g.line([tuple(v * k for v in at(ring - 58 * size)), tuple(v * k for v in at(ring + 40 * size))], fill=255, width=int(21 * size * line * k)))
    ticks = mask(lambda g, k: [g.line([((c + r * math.cos(w)) * k, (c + r * math.sin(w)) * k) for r in (ring + 26 * size, ring + (38 if n % 6 else 46) * size)], fill=255, width=int(4 * size * k))
                               for n in range(72) for w in [math.radians(n * 5)] if abs((n * 5 - a(NOW) + 180) % 360 - 180) > 6])
    img += blur(gone * rgb(VIOLET), 26) * 0.6 + blur(hand * rgb(EMBER), 30) * 1.3 + ticks * rgb((150, 190, 180)) * 0.28 + rest * rgb((150, 190, 180)) * 0.42
    # bright light goes towards white instead of being cut off
    img = np.where(img > 0.8, 0.8 + (1 - np.exp(-(img - 0.8) / 0.35)) * 0.2, img)
    # the arc and the hand keep their exact colours: they mean something in the app
    img = img * (1 - gone) + gone * rgb(VIOLET)
    img = img * (1 - hand) + hand * rgb(EMBER)
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))


def svg():
    """The browser tab and the sidebar show it at about 30 pixels: the same picture in a few bold shapes."""
    p, _ = sphere(120)
    f = 3.4 / (3.4 - p[:, 2])
    hexa = lambda c: '#%02x%02x%02x' % c
    dots = '\n    '.join(f'<circle cx="{32 + p[i, 0] * f[i] * 18.2:.1f}" cy="{32 + p[i, 1] * f[i] * 18.2:.1f}" r="{1.02 * p[i, 3] ** 0.6 * f[i]:.2f}" opacity="{0.4 + 0.6 * max(0, p[i, 2] * 0.5 + 0.5):.2f}"/>'
                         for i in np.argsort(p[:, 2]))
    t = math.radians(90 + NOW * 360)
    at = lambda r: f'{32 + r * math.cos(t):.2f} {32 + r * math.sin(t):.2f}'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <radialGradient id="glow"><stop offset="0" stop-color="#fff"/><stop offset=".16" stop-color="#d9fff0" stop-opacity=".9"/><stop offset=".45" stop-color="{hexa(OK)}" stop-opacity=".5"/><stop offset=".78" stop-color="{hexa(OK)}" stop-opacity=".26"/><stop offset="1" stop-color="{hexa(OK)}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="64" height="64" rx="14.4" fill="{hexa(BG)}"/>
  <circle cx="32" cy="32" r="22" fill="url(#glow)"/>
  <g fill="{hexa(OK)}">
    {dots}
  </g>
  <circle cx="32" cy="32" r="27" fill="none" stroke="#96beb4" stroke-opacity=".42" stroke-width="1.4"/>
  <path d="M32 59 A27 27 0 1 1 {at(27)}" fill="none" stroke="{hexa(VIOLET)}" stroke-width="2.8"/>
  <path d="M{at(22.5)} L{at(30.6)}" stroke="{hexa(EMBER)}" stroke-width="3.4"/>
</svg>
'''


def rounded(im, r=0.225):
    m = Image.new('L', (S * 2, S * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, S * 2 - 1, S * 2 - 1], S * 2 * r, fill=255)
    out = im.convert('RGBA')
    out.putalpha(m.resize((S, S), Image.LANCZOS))
    return out


if __name__ == '__main__':
    save = lambda im, name, px: im.resize((px, px), Image.LANCZOS).save(PUB / name, optimize=True)
    full = draw()
    save(full, 'apple-touch-icon.png', 180)            # iOS rounds it itself
    save(rounded(full), 'icon-512.png', 512)
    save(rounded(full), 'icon-192.png', 192)
    save(draw(0.88), 'icon-maskable-512.png', 512)      # Android cuts its own shape out of the middle
    save(rounded(draw(1.08, points=110, dot=3.4, line=3)), 'favicon-32.png', 32)
    (PUB / 'icon.svg').write_text(svg())
    print('icons written to', PUB)
