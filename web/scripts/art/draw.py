# Draws THAW's inked art from geometry: the miner yeti, the logo mark and the wordmark.
# Fur is generated: a smooth silhouette is walked and every few pixels gets a tooth that hangs with gravity.
# Run: python scripts/art/draw.py path/to/TitanOne-Regular.ttf   (needs shapely, numpy, fonttools)
import json
import math
import random
import sys
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

INK = '#10243a'
FUR, FUR_SH = '#ffffff', '#c3d5ea'
SKIN, SKIN_D, SKIN_L = '#6fa8d6', '#4a82b4', '#9cc6e6'
HAT, HAT_D = '#ffc93c', '#e59a1c'
WOOD, WOOD_D = '#9a6440', '#6e4329'
STEEL, STEEL_D = '#dbe8f2', '#8fa9bf'
ICE_L, ICE, ICE_D = '#dff4ff', '#a5dcf7', '#5fb2e3'

WEB = Path(__file__).resolve().parents[2]


def limb(points, radii, n=14):
    """A tapered tube through points."""
    shapes = []
    for (a, b), (ra, rb) in zip(zip(points, points[1:]), zip(radii, radii[1:])):
        for i in range(n + 1):
            t = i / n
            shapes.append(Point(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t).buffer(ra + (rb - ra) * t))
    return unary_union(shapes)


def ell(cx, cy, rx, ry, rot=0):
    return affinity.rotate(affinity.scale(Point(cx, cy).buffer(1, 48), rx, ry), rot, origin=(cx, cy))


def f(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def fur(shape, step=15, tooth=9, hang=0.55, seed=3):
    """Walk the outline and turn it into inked fur tufts."""
    rnd = random.Random(seed)
    ring = shape.exterior
    length = ring.length
    n = max(8, round(length / step))
    ccw = ring.is_ccw
    d = ''
    pos = [0.0]
    for _ in range(n):
        pos.append(pos[-1] + rnd.uniform(0.6, 1.4))
    pos = [p / pos[-1] * length for p in pos]
    pts = [ring.interpolate(p) for p in pos]
    d = f'M{f(pts[0].x)} {f(pts[0].y)}'
    for i in range(n):
        a, b = pts[i], pts[i + 1]
        mx, my = (a.x + b.x) / 2, (a.y + b.y) / 2
        dx, dy = b.x - a.x, b.y - a.y
        ln = math.hypot(dx, dy) or 1
        nx, ny = (dy / ln, -dx / ln) if ccw else (-dy / ln, dx / ln)
        k = tooth * rnd.uniform(0.65, 1.25)
        # tufts lean down the body
        down = 1 if dy >= 0 else -1
        tx = mx + nx * k + dx / ln * down * k * hang
        ty = my + ny * k + dy / ln * down * k * hang
        # the upper edge of a tuft bulges out, the lower edge tucks in, whichever way we are walking
        def edge(p, q, out):
            return f'{f((p[0] + q[0]) / 2 + nx * k * out)} {f((p[1] + q[1]) / 2 + ny * k * out)}'
        A, T, B = (a.x, a.y), (tx, ty), (b.x, b.y)
        up, lo = (0.22, -0.16) if down == 1 else (-0.16, 0.22)
        d += f'Q{edge(A, T, up)} {f(tx)} {f(ty)}Q{edge(T, B, lo)} {f(b.x)} {f(b.y)}'
    return d + 'Z'


def smooth(shape):
    out = ''
    polys = shape.geoms if hasattr(shape, 'geoms') else [shape]
    for p in polys:
        if p.is_empty or p.geom_type != 'Polygon':
            continue
        for ring in [p.exterior, *p.interiors]:
            c = list(ring.simplify(0.35).coords)
            out += 'M' + 'L'.join(f'{f(x)} {f(y)}' for x, y in c[:-1]) + 'Z'
    return out


def path(d, fill='none', stroke=INK, w=5, extra=''):
    s = f' stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"' if stroke else ''
    return f'<path d="{d}" fill="{fill}"{s}{extra}/>'


_clip = [0]


def shaded(shape, fill, shade, dx=-13, dy=-9, furry=None, w=5):
    """Fill, a hard cel shadow on the lower right, then the ink line."""
    _clip[0] += 1
    cid = f'c{_clip[0]}'
    outline = fur(shape, **furry) if furry else smooth(shape)
    lit = affinity.translate(shape, dx, dy)
    lit_d = fur(lit, **{**furry, 'seed': furry.get('seed', 3) + 9}) if furry else smooth(lit)
    return (
        f'<clipPath id="{cid}"><path d="{outline}"/></clipPath>'
        f'<path d="{outline}" fill="{shade}"/><path d="{lit_d}" fill="{fill}" clip-path="url(#{cid})"/>'
        + path(outline, 'none', INK, w)
    )


# ---------------------------------------------------------------- the face
def face(cx, cy, s=1.0, w=5, simple=False):
    """Sleepy-eyed blue face, drawn around (cx, cy)."""
    g = []
    plate = unary_union([ell(-21, -14, 34, 31), ell(23, -14, 34, 31), ell(1, 18, 50, 33)])
    g.append(shaded(plate, SKIN, SKIN_D, -7, -5, w=w / s))
    # brow folds
    if not simple:
        g.append(path('M-47 -32Q-24 -47 -4 -33M49 -32Q26 -47 6 -33', w=3.4 / s))
    for ex in (-22, 24):
        eye = ell(ex, -13, 20, 14.5)
        g.append(path(smooth(eye), '#fff', INK, w * .76 / s))
        pupil = ell(ex + 3, -9.5, 9.6, 9.6).intersection(eye)
        g.append(f'<path d="{smooth(pupil)}" fill="{INK}"/><circle cx="{ex + 6.5}" cy="-10.5" r="2.7" fill="#fff"/>')
        lid = eye.intersection(box(ex - 30, -40, ex + 30, -14.5))
        g.append(path(smooth(lid), SKIN_L, INK, w * .76 / s))
        if not simple:
            g.append(path(f'M{ex - 15} 5Q{ex} 12 {ex + 14} 4', w=2.8 / s))
    # nose
    if not simple:
        g.append(path('M-8 8Q1 1 10 8', w=3 / s))
        g.append(f'<ellipse cx="-4" cy="11.5" rx="2.7" ry="2" fill="{INK}"/><ellipse cx="6" cy="11.5" rx="2.7" ry="2" fill="{INK}"/>')
    # lips
    lips = unary_union([LineString([(-37, 27), (-12, 22), (1, 25), (14, 22), (39, 27)]).buffer(8.5), LineString([(-31, 34), (1, 37), (33, 34)]).buffer(8)])
    g.append(path(smooth(lips), SKIN_D, INK, w * .76 / s))
    g.append(path('M-41 30Q-14 28 1 31Q16 28 43 29', w=w * .7 / s))
    return f'<g transform="translate({cx} {cy}) scale({s})">' + ''.join(g) + '</g>'


def helmet(cx, cy, s=1.0, w=5):
    dome = ell(0, 0, 62, 54).intersection(box(-80, -80, 80, 4))
    brim = LineString([(-70, 6), (-30, 1), (0, 0), (30, 1), (70, 6)]).buffer(7.5)
    ridge = ell(0, -4, 14, 52).intersection(dome)
    g = shaded(dome, HAT, HAT_D, -12, -5, w=w / s)
    g += path(smooth(ridge), HAT, INK, 3.6 / s)
    g += path(smooth(brim), HAT, INK, w / s)
    g += path(smooth(ell(0, -18, 19, 19)), STEEL_D, INK, w * .9 / s) + path(smooth(ell(0, -18, 12, 12)), '#fff7cf', INK, 3 / s)
    return f'<g transform="translate({cx} {cy}) scale({s})">{g}</g>'


# ---------------------------------------------------------------- the miner
def hand(cx, cy, rot=0):
    g = shaded(unary_union([ell(0, 0, 20, 18)]), SKIN, SKIN_D, -5, -4)
    for i, y in enumerate((-13, -2, 9)):
        g += path(smooth(ell(-9, y, 12, 6.8)), SKIN if i < 2 else SKIN_D, INK, 4)
    return f'<g transform="translate({cx} {cy}) rotate({rot})">{g}</g>'


def foot(cx, cy, flip=1):
    g = shaded(ell(0, 0, 38, 17), SKIN, SKIN_D, -6, -5)
    for x in (-30, -17, -4):
        g += path(smooth(ell(x, 5, 9, 8.5)), SKIN, INK, 4)
    return f'<g transform="translate({cx} {cy}) scale({flip} 1)">{g}</g>'


def pickaxe():
    """Vertical pickaxe with the grip at the origin and the head 150 above."""
    handle = LineString([(0, 88), (-2, -40), (1, -158)]).buffer(8.5)
    head = Polygon([(-104, -112), (-72, -140), (-34, -158), (0, -163), (34, -158), (72, -140), (104, -112), (70, -121), (34, -133), (0, -136), (-34, -133), (-70, -121)]).buffer(3)
    collar = box(-16, -167, 16, -130).buffer(3)
    return (
        shaded(handle, WOOD, WOOD_D, -5, 0)
        + shaded(head, STEEL, STEEL_D, -2, -9)
        + path(smooth(collar), STEEL_D, INK, 5)
    )


def miner():
    kf = dict(step=17, tooth=11, seed=5)
    legs = unary_union([limb([(172, 330), (160, 385), (152, 436)], [46, 38, 31]), limb([(232, 330), (246, 385), (254, 436)], [46, 38, 31])])
    torso = limb([(202, 214), (200, 270), (202, 338)], [62, 76, 74])
    body = unary_union([torso, legs])
    left_arm = limb([(144, 218), (92, 272), (116, 326)], [31, 27, 23])
    head = unary_union([ell(200, 132, 78, 74), ell(200, 160, 70, 60)])
    # the working arm sits behind the head so a swing never covers the face
    arm = limb([(256, 226), (326, 262), (346, 206)], [31, 27, 22])
    arm_g = f'<g transform="translate(350 186) rotate(14)">{pickaxe()}</g>'
    arm_g += shaded(arm, FUR, FUR_SH, -9, -8, furry=dict(step=17, tooth=9, seed=14)) + hand(349, 186, 12)
    out = f'<g class="y-arm">{arm_g}</g>'
    out += shaded(body, FUR, FUR_SH, -20, -8, furry=kf)
    out += foot(140, 460) + foot(268, 460, -1)
    out += path('M172 292q6 9 14 3q5 9 14 2M214 336q6 8 13 2q5 8 12 1M178 372q5 7 11 2', w=3.6)
    out += shaded(left_arm, FUR, FUR_SH, -9, -8, furry=dict(step=17, tooth=9, seed=8))
    out += hand(130, 338, 196)
    ears = path(smooth(ell(119, 138, 15, 19)), SKIN, INK, 5) + path(smooth(ell(281, 138, 15, 19)), SKIN_D, INK, 5)
    head_g = shaded(head, FUR, FUR_SH, -12, -8, furry=dict(step=17, tooth=11, seed=21)) + ears
    head_g += face(200, 146, 1.12) + helmet(200, 86, 1.16)
    out += f'<g class="y-head">{head_g}</g>'
    return out


MINER_BOX = '30 -14 470 504'


# ---------------------------------------------------------------- the mark
def mark(bg=True, small=False):
    """Logo: the yeti frozen in a block of ice whose bottom edge is melting away."""
    block = box(74, 92, 438, 372).buffer(26, 12)
    drips = [(96, 420, 21), (170, 462, 24), (250, 414, 20), (330, 446, 23), (412, 408, 21)]
    melted = unary_union([block] + [limb([(x, 372), (x, y)], [r + 5, r]) for x, y, r in drips])
    melted = melted.buffer(-9).buffer(18).buffer(-9)  # round the inner corners where drips meet the block
    g = ''
    if bg:
        g += '<rect width="512" height="512" fill="#2b86cf"/>'
    _clip[0] += 1
    cid = f'c{_clip[0]}'
    d = smooth(melted)
    g += f'<clipPath id="{cid}"><path d="{d}"/></clipPath><path d="{d}" fill="{ICE}"/><g clip-path="url(#{cid})">'
    g += f'<path d="M392 60H480V480H352L392 372Z" fill="{ICE_D}"/><path d="M40 60H480L420 122H92Z" fill="{ICE_L}"/>'
    g += '<path d="M66 262L186 118H232L66 318ZM66 344L254 118H274L66 372Z" fill="#fff" opacity=".6"/>'
    g += '</g>'
    head = unary_union([ell(256, 216, 138, 112), ell(256, 262, 130, 90)])
    if small:
        head = unary_union([ell(256, 214, 164, 124), ell(256, 262, 156, 100)])
        g += shaded(head, FUR, FUR_SH, -14, -8, furry=dict(step=58, tooth=26, seed=4), w=15)
        g += face(254, 236, 2.5, w=17, simple=True) + path(d, w=30)
        return g
    g += shaded(head, FUR, FUR_SH, -16, -8, furry=dict(step=33, tooth=22, seed=4), w=11)
    g += face(254, 240, 2.15, w=11)
    g += path(d, w=18)
    return g


# ---------------------------------------------------------------- the wordmark
def flatten(cmds, n=10):
    rings, cur, p = [], [], (0, 0)
    for op, a in cmds:
        if op == 'moveTo':
            cur = [a[0]]
            p = a[0]
        elif op == 'lineTo':
            cur.append(a[0])
            p = a[0]
        elif op == 'qCurveTo':
            pts = list(a)
            for i in range(len(pts) - 1):
                c = pts[i]
                e = pts[i + 1] if i == len(pts) - 2 else ((c[0] + pts[i + 1][0]) / 2, (c[1] + pts[i + 1][1]) / 2)
                for k in range(1, n + 1):
                    t = k / n
                    cur.append(((1 - t) ** 2 * p[0] + 2 * t * (1 - t) * c[0] + t * t * e[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * c[1] + t * t * e[1]))
                p = e
        elif op == 'curveTo':
            c1, c2, e = a
            for k in range(1, n + 1):
                t = k / n
                u = 1 - t
                cur.append(tuple(u**3 * p[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t**3 * e[j] for j in (0, 1)))
            p = e
        elif op in ('closePath', 'endPath'):
            rings.append(cur)
    return rings


def wordmark(ttf):
    """THAW in chunky ice letters: snow on the shoulders, melt on the feet."""
    font = TTFont(ttf)
    gs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = 250 / font['OS/2'].sCapHeight
    x, letters = 24, []
    for ch in 'THAW':
        pen = DecomposingRecordingPen(gs)
        gs[cmap[ord(ch)]].draw(pen)
        shape = Polygon()
        for r in flatten(pen.value):
            shape = shape.symmetric_difference(Polygon([(x + px * scale, 290 - py * scale) for px, py in r]).buffer(0))
        letters.append(shape)
        x += gs[cmap[ord(ch)]].width * scale + (2 if ch != 'A' else -8)
    rnd = random.Random(11)
    g = ''
    for shape in letters:
        x0, y0, x1, y1 = shape.bounds
        feet = shape.intersection(box(x0, y1 - 6, x1, y1))
        parts = feet.geoms if hasattr(feet, 'geoms') else [feet]
        drips = []
        for p in parts:
            a, _, b, _ = p.bounds
            w = b - a
            long = rnd.uniform(26, 44)
            at = rnd.uniform(0.24, 0.72)
            drips.append(limb([(a + w * at, y1 - 12), (a + w * at, y1 + long)], [w * 0.24, 10]))
            other = at + 0.42 if at < 0.5 else at - 0.42
            drips.append(limb([(a + w * other, y1 - 12), (a + w * other, y1 + long * 0.22)], [13, 9]))
        body = unary_union([shape, *drips]).buffer(-3).buffer(7).buffer(-4)
        d = smooth(body)
        _clip[0] += 1
        cid = f'c{_clip[0]}'
        # snow line: a scalloped band across the shoulders
        snow = f'M{f(x0 - 20)} {f(y0 - 30)}V{f(y0 + 50)}'
        sx = x0 - 20
        while sx < x1 + 20:
            step = rnd.uniform(26, 44)
            snow += f'q{f(step / 2)} {f(rnd.uniform(16, 38))} {f(step)} 0'
            sx += step
        snow += f'V{f(y0 - 30)}Z'
        g += f'<clipPath id="{cid}"><path d="{d}" clip-rule="evenodd"/></clipPath><g clip-path="url(#{cid})">'
        g += f'<path d="{d}" fill="{ICE}" fill-rule="evenodd"/><path d="M{f(x0 - 9)} {f(y1 + 60)}L{f(x1 + 20)} {f(y0 + 70)}V{f(y1 + 60)}Z" fill="{ICE_D}"/>'
        g += f'{path(snow, "#fff", INK, 6)}</g>'
        g += path(d, 'none', INK, 13, ' fill-rule="evenodd"')
    return g, x + 14


def main():
    ttf = sys.argv[1]
    art = {'miner': miner(), 'minerBox': MINER_BOX, 'mark': mark(bg=False), 'markBox': '22 46 468 468', 'pick': pickaxe(), 'pickBox': '-120 -184 240 290', 'markSmall': mark(bg=False, small=True)}
    word, width = wordmark(ttf)
    art['word'], art['wordBox'] = word, f'0 16 {round(width)} 344'
    (WEB / 'components' / 'art.json').write_text(json.dumps(art, indent=0) + '\n')
    pub = WEB / 'public' / 'brand'
    pub.mkdir(parents=True, exist_ok=True)
    svg = lambda vb, body: f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{body}</svg>\n'
    (pub / 'miner.svg').write_text(svg(art['minerBox'], art['miner']))
    (pub / 'mark.svg').write_text(svg(art['markBox'], art['mark']))
    (pub / 'mark-small.svg').write_text(svg(art['markBox'], art['markSmall']))
    (pub / 'icon.svg').write_text(svg('0 0 512 512', mark(bg=True)))
    (pub / 'wordmark.svg').write_text(svg(art['wordBox'], art['word']))
    print({k: len(v) for k, v in art.items()})


main()
