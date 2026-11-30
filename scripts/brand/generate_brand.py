"""Generate Helloooo brand v2 SVGs (wordmark + icon + favicon).
Letters are converted to outlines from Fredoka Bold (SIL OFL) so SVGs need no web font."""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import math, os

OUT = os.path.join(os.path.dirname(__file__), 'out')
PURPLE, CORAL, YELLOW, PLUM, OFF = '#6E2CF2', '#FF5E5B', '#FFC800', '#380E63', '#F7F6F2'

font = TTFont(os.path.join(os.path.dirname(__file__), 'Fredoka-Bold.ttf'))
gs = font.getGlyphSet(); cmap = font.getBestCmap(); hmtx = font['hmtx']

def glyph_path(ch, x, y, scale, rot=0, cx=0, cy=0):
    """Path for a glyph with baseline origin at (x,y) (SVG coords), optional rotation about (cx,cy)."""
    name = cmap[ord(ch)]
    pen = SVGPathPen(gs)
    # font units: y up. SVG: y down.
    a, b, c, d, e, f = scale, 0, 0, -scale, x, y
    if rot:
        r = math.radians(rot); co, si = math.cos(r), math.sin(r)
        # rotate about (cx,cy): T(c) R T(-c) * M
        def mul(m1, m2):
            a1,b1,c1,d1,e1,f1 = m1; a2,b2,c2,d2,e2,f2 = m2
            return (a1*a2+c1*b2, b1*a2+d1*b2, a1*c2+c1*d2, b1*c2+d1*d2, a1*e2+c1*f2+e1, b1*e2+d1*f2+f1)
        m = mul((co, si, -si, co, cx - co*cx + si*cy, cy - si*cx - co*cy), (a,b,c,d,e,f))
    else:
        m = (a,b,c,d,e,f)
    gs[name].draw(TransformPen(pen, m))
    return pen.getCommands(), hmtx[name][0] * scale

def letters(text, colors, x0, base, scale, tracking=-10, wobble=True):
    out = []; x = x0
    for i, ch in enumerate(text):
        name = cmap[ord(ch)]; adv = hmtx[name][0] * scale
        rot = 0; dy = 0
        if wobble:
            rot = [-4, 3, -2, 3, -3, 2, -4, 3][i % 8]
            dy = [0, -6, 4, -4, 6, -3, 5, -5][i % 8]
        cx = x + adv / 2; cy = base - 330 * scale
        d, _ = glyph_path(ch, x, base + dy, scale, rot, cx, cy)
        out.append((d, colors[i % len(colors)]))
        x += adv + tracking
    return out, x

def bubble_path(x, y, w, h, r, tail='bl'):
    # rounded rect speech bubble with a tail at bottom-left
    tx = x + w * 0.22
    return (f"M{x+r},{y} H{x+w-r} Q{x+w},{y} {x+w},{y+r} V{y+h-r} Q{x+w},{y+h} {x+w-r},{y+h} "
            f"H{tx+w*0.22} L{tx-w*0.08},{y+h+h*0.42} L{tx},{y+h} H{x+r} Q{x},{y+h} {x},{y+h-r} V{y+r} Q{x},{y} {x+r},{y} Z")

def arc(cx, cy, r, a0, a1):
    p0 = (cx + r*math.cos(math.radians(a0)), cy + r*math.sin(math.radians(a0)))
    p1 = (cx + r*math.cos(math.radians(a1)), cy + r*math.sin(math.radians(a1)))
    large = 1 if abs(a1 - a0) > 180 else 0
    return f"M{p0[0]:.1f},{p0[1]:.1f} A{r},{r} 0 {large} 1 {p1[0]:.1f},{p1[1]:.1f}"

def layered(shapes, outline, halo=None, halo_w=0):
    """shapes: list of (kind, attrs, fill, stroke_w). Draw halo layer, plum outline layer, then fills."""
    parts = []
    def el(kind, attrs, **extra):
        a = {k: v for k, v in attrs.items() if k != 'data_c'}; a.update(extra)
        return f"<{kind} " + ' '.join(f'{k.replace("_","-")}="{v}"' for k, v in a.items()) + "/>"
    if halo:
        for kind, attrs, fill, sw in shapes:
            if fill == 'none':
                parts.append(el(kind, attrs, fill='none', stroke=halo, stroke_width=sw + halo_w, stroke_linecap='round', stroke_linejoin='round'))
            else:
                parts.append(el(kind, attrs, fill=halo, stroke=halo, stroke_width=sw + halo_w, stroke_linejoin='round'))
    for kind, attrs, fill, sw in shapes:
        if fill == 'none':  # stroked line art: outline as wider stroke, then colour core
            parts.append(el(kind, attrs, fill='none', stroke=outline, stroke_width=sw, stroke_linecap='round', stroke_linejoin='round'))
            parts.append(el(kind, attrs, fill='none', stroke=attrs.get('data_c', PURPLE), stroke_width=max(1, round(sw * 0.52, 1)), stroke_linecap='round', stroke_linejoin='round'))
        else:
            parts.append(el(kind, attrs, fill=fill, stroke=outline, stroke_width=sw, stroke_linejoin='round', paint_order='stroke'))
    return '\n  '.join(parts)

# ---------------- Icon glyph (1024 box) ----------------
def icon_shapes():
    S = []
    # waves (behind bubbles, top-right)
    for r, col, w in ((250, CORAL, 74), (172, YELLOW, 74), (96, YELLOW, 74)):
        S.append(('path', {'d': arc(612, 392, r, -88, -8), 'data_c': col}, 'none', w))
    # coral back bubble with tail
    S.append(('path', {'d': "M628,382 a206,206 0 1 1 -1,0 Z"}, CORAL, 40))
    # purple front bubble with tail bottom-left
    S.append(('path', {'d': "M408,246 a252,252 0 1 1 -1,0 Z M236,650 L332,736 L196,792 Z"}, PURPLE, 44))
    # play triangle
    S.append(('path', {'d': "M372,384 Q372,350 402,366 L578,470 Q604,486 578,502 L402,606 Q372,622 372,588 Z"}, YELLOW, 30))
    # share nodes
    S.append(('path', {'d': "M880,646 L736,796 L904,884", 'data_c': PLUM}, 'none', 26))
    S.append(('circle', {'cx': 880, 'cy': 646, 'r': 54}, PURPLE, 36))
    S.append(('circle', {'cx': 736, 'cy': 796, 'r': 56}, PURPLE, 36))
    S.append(('circle', {'cx': 904, 'cy': 884, 'r': 48}, CORAL, 36))
    return S

CONFETTI = [(470, 205, 14, YELLOW), (540, 178, 16, PURPLE), (520, 238, 11, CORAL), (170, 640, 15, YELLOW),
            (205, 822, 12, PURPLE), (400, 846, 13, YELLOW), (905, 560, 15, PURPLE), (930, 760, 11, YELLOW), (640, 920, 14, YELLOW)]

def confetti(items):
    return '\n  '.join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>' for x, y, r, c in items)

def svg(view, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}" role="img" aria-labelledby="t">\n'
            f'  <title id="t">{title}</title>\n  {body}\n</svg>\n')

def icon_svg(halo=None, bg=None, scale=1.0, maskable=False):
    body = ''
    if bg:
        rx = 0 if maskable else 228
        body += (f'<defs><radialGradient id="g" cx="30%" cy="22%" r="95%"><stop offset="0" stop-color="#4A178A"/>'
                 f'<stop offset="0.55" stop-color="#26093F"/><stop offset="1" stop-color="#14061F"/></radialGradient></defs>\n  '
                 f'<rect width="1024" height="1024" rx="{rx}" fill="url(#g)"/>\n  ')
    inner = confetti(CONFETTI) + '\n  ' + layered(icon_shapes(), PLUM, halo, 34 if halo else 0)
    if scale != 1.0:
        off = 512 * (1 - scale)
        inner = f'<g transform="translate({off:.1f} {off:.1f}) scale({scale})">\n  {inner}\n  </g>'
    return svg('0 0 1024 1024', body + inner, 'Helloooo')

def favicon_svg():
    S = [
        ('path', {'d': arc(39, 23, 17, -88, -6), 'data_c': CORAL}, 'none', 9),
        ('path', {'d': arc(39, 23, 8.5, -88, -6), 'data_c': YELLOW}, 'none', 9),
        ('path', {'d': "M28,10 a19,19 0 1 1 -0.1,0 Z M15,40 L24,47 L11,54 Z"}, PURPLE, 6),
        ('path', {'d': "M23,20.5 Q23,18 25.3,19.3 L37,26.6 Q39,27.9 37,29.2 L25.3,36.5 Q23,37.8 23,35.3 Z"}, YELLOW, 3.4),
    ]
    return svg('0 0 64 64', layered(S, PLUM), 'Helloooo')

# ---------------- Wordmark ----------------
WORD = 'Helloooo'
COLORS = [PURPLE, CORAL, YELLOW, PURPLE, CORAL, PURPLE, YELLOW, CORAL]

def wordmark_svg(halo=None, accents=True):
    scale = 0.30; base = 336 if accents else 238
    lets, xend = letters(WORD, COLORS, 40, base, scale, tracking=6)
    S = []
    if accents:
        S += [
            ('path', {'d': bubble_path(62, 34, 92, 64, 18)}, PURPLE, 14),                       # chat bubble over H
            ('rect', {'x': 300, 'y': 46, 'width': 84, 'height': 60, 'rx': 14}, YELLOW, 14),     # camera body
            ('path', {'d': "M384,66 L420,48 L420,104 L384,86 Z"}, YELLOW, 14),                  # camera lens
            ('path', {'d': "M332,62 L332,90 L356,76 Z"}, PURPLE, 6),                            # play
            ('path', {'d': arc(462, 112, 44, -80, 0), 'data_c': CORAL}, 'none', 18),             # waves
            ('path', {'d': arc(462, 112, 76, -80, 0), 'data_c': CORAL}, 'none', 18),
            ('path', {'d': "M700,62 L650,92 L702,124", 'data_c': PLUM}, 'none', 9),             # share
            ('circle', {'cx': 700, 'cy': 62, 'r': 18}, CORAL, 12),
            ('circle', {'cx': 650, 'cy': 92, 'r': 19}, PURPLE, 12),
            ('circle', {'cx': 702, 'cy': 124, 'r': 17}, CORAL, 12),
            ('path', {'d': arc(486, 330, 66, 30, 150), 'data_c': YELLOW}, 'none', 16),           # under-wave
        ]
    for d, c in lets:
        S.append(('path', {'d': d}, c, 15))
    body = layered(S, PLUM, halo, 20 if halo else 0)
    dots = confetti([(220, 50, 6, YELLOW), (262, 30, 5, PURPLE), (560, 40, 6, YELLOW), (610, 150, 5, PURPLE),
                     (760, 170, 6, CORAL), (26, 150, 5, YELLOW), (330, 400, 5, PURPLE), (640, 396, 6, CORAL)]) if accents else ''
    w = int(xend + 40); h = 420 if accents else 290
    view = f'0 0 {w} {h}' if accents else f'0 {base-268} {w} 300'
    return svg(view, (dots + '\n  ' if dots else '') + body, 'Helloooo')

os.makedirs(OUT, exist_ok=True)
files = {
    'helloooo-wordmark.svg': wordmark_svg(),                       # light canvas
    'helloooo-wordmark-dark.svg': wordmark_svg(halo=OFF),          # dark UI (sticker halo)
    'helloooo-wordmark-compact.svg': wordmark_svg(accents=False),
    'helloooo-wordmark-compact-dark.svg': wordmark_svg(halo=OFF, accents=False),
    'helloooo-icon.svg': icon_svg(),                               # transparent, light canvas
    'helloooo-icon-dark.svg': icon_svg(halo=OFF),                  # transparent, dark UI
    'helloooo-app-icon.svg': icon_svg(halo=OFF, bg=True, scale=0.86),
    'helloooo-icon-maskable.svg': icon_svg(halo=OFF, bg=True, scale=0.68, maskable=True),
    'favicon.svg': favicon_svg(),
}
for n, s in files.items():
    open(os.path.join(OUT, n), 'w').write(s)
    print(n, len(s))

# ---------------- Tagline as outlines (for raster OG/splash) ----------------
def text_svg(text, color, scale=0.06, tracking=0):
    out = []; x = 0
    for ch in text:
        if ch == ' ':
            x += hmtx[cmap[32]][0] * scale + tracking; continue
        d, adv = glyph_path(ch, x, 800 * scale, scale)
        out.append(f'<path d="{d}" fill="{color}"/>'); x += adv + tracking
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x:.0f} {1000*scale:.0f}">' + ''.join(out) + '</svg>'

open(os.path.join(OUT, 'tagline.svg'), 'w').write(text_svg('Meet beyond the scroll.', '#F7F6F2'))
open(os.path.join(OUT, 'tagline-sub.svg'), 'w').write(text_svg('Video, text and voice with people worldwide', '#CDB8FF'))
