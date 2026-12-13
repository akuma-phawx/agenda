"""Draw the app icon (SVG) and export the PNG sizes the PWA needs.

The mark: a ring cut into 5 segments, one per daily slot, four of them lit, around a check.
Note: the app icon is now the Nova galaxy (scripts/make_galaxy_icon.py); running this script brings back the old ring icon.
usage: python3 scripts/make_icons.py   (needs rsvg-convert)
"""
import math, subprocess, pathlib

PUB = pathlib.Path(__file__).resolve().parent.parent / 'public'
BG, BG2, MINT, INK = '#07041a', '#1c1040', '#b58cff', '#07041a'  # cosmic: deep space + violet
C, R, W = 256, 148, 44          # centre, ring radius, ring width (in a 512 box)
GAP = 25                         # degrees between segments (round caps eat ~17°)
LIT = 4                          # segments lit (of 5)


def arc(a0, a1):
    p = lambda a: (C + R * math.cos(math.radians(a)), C + R * math.sin(math.radians(a)))
    (x0, y0), (x1, y1) = p(a0), p(a1)
    return f'M{x0:.2f} {y0:.2f} A{R} {R} 0 0 1 {x1:.2f} {y1:.2f}'


def svg(rounded: bool) -> str:
    segs = []
    for i in range(5):
        a0 = -90 + i * 72 + GAP / 2
        a1 = a0 + 72 - GAP
        on = i < LIT
        segs.append(f'<path d="{arc(a0, a1)}" stroke="{MINT}" stroke-opacity="{1 if on else 0.18}" />')
    ring = '\n    '.join(segs)
    lit = '\n    '.join(s for s in segs if 'stroke-opacity="1"' in s)
    shape = f'<rect width="512" height="512" rx="{116 if rounded else 0}" fill="url(#bg)"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="70%">
      <stop offset="0" stop-color="{BG2}"/>
      <stop offset="1" stop-color="{BG}"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  {shape}
  <g fill="none" stroke-width="{W}" stroke-linecap="round" filter="url(#glow)" opacity="0.55">
    {lit}
  </g>
  <g fill="none" stroke-width="{W}" stroke-linecap="round">
    {ring}
  </g>
  <path d="M196 262 L240 304 L322 214" fill="none" stroke="{MINT}" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'''


def render(src: pathlib.Path, out: str, size: int):
    subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), str(src), '-o', str(PUB / out)], check=True)


if __name__ == '__main__':
    (PUB / 'icon.svg').write_text(svg(rounded=True))          # favicon + "any" icons (own rounded corners)
    full = PUB / 'icon-full.svg'
    full.write_text(svg(rounded=False))                       # iOS + Android masks round it themselves
    render(PUB / 'icon.svg', 'icon-192.png', 192)
    render(PUB / 'icon.svg', 'icon-512.png', 512)
    render(PUB / 'icon.svg', 'favicon-32.png', 32)
    render(full, 'icon-maskable-512.png', 512)
    render(full, 'apple-touch-icon.png', 180)
    full.unlink()
    print('icons written to', PUB)
