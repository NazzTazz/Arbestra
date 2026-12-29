"""Textures des buissons, dessinées par script (cairocffi, numpy, Pillow) : python feuillage.py

- textures/feuillage.jpg : petites feuilles de buis, répétable dans les deux sens ;
- textures/rameaux.png : quatre rameaux détourés, pour casser la silhouette.
Un bruit de Perlin répétable décide où sont les touffes claires et les creux sombres."""
import math, pathlib, random
import cairocffi as cairo, numpy as np
from PIL import Image
ICI = pathlib.Path(__file__).resolve().parent / 'textures'
N, FIN = 1024, 512

def perlin(n, mailles, graine):
    g = np.random.default_rng(graine).uniform(0, 2 * np.pi, (mailles, mailles)); gx, gy = np.cos(g), np.sin(g)
    t = np.arange(n) * mailles / n; i = t.astype(int); f = t - i; s = f * f * f * (f * (f * 6 - 15) + 10); X, Y = np.meshgrid(f, f); IX, IY = np.meshgrid(i, i)
    d = lambda a, b: gx[(IY + b) % mailles, (IX + a) % mailles] * (X - a) + gy[(IY + b) % mailles, (IX + a) % mailles] * (Y - b)
    SX, SY = np.meshgrid(s, s); return (d(0, 0) * (1 - SX) + d(1, 0) * SX) * (1 - SY) + (d(0, 1) * (1 - SX) + d(1, 1) * SX) * SY
def touffes():
    b = sum(perlin(N, m, 40 + m) * a for m, a in ((4, 1), (8, .55), (16, .3))); return (b - b.min()) / (b.max() - b.min())

FONCE, MOYEN, CLAIR = (32, 60, 28), (82, 134, 58), (158, 196, 96)
def melange(t):
    a, b, u = (FONCE, MOYEN, t * 2) if t < .5 else (MOYEN, CLAIR, t * 2 - 1); return [(a[i] + (b[i] - a[i]) * u) / 255 for i in range(3)]
def feuille(c, x, y, angle, L, W, ton, ombre=.35):
    """Ovale pointu ; une moitié plus claire que l'autre, nervure fine, ombre portée sur ce qui est dessous."""
    def forme(cote=0):
        c.move_to(0, 0)
        if cote >= 0: c.curve_to(L * .22, W * .62, L * .72, W * .58, L, 0)
        else: c.line_to(L, 0)
        if cote <= 0: c.curve_to(L * .72, -W * .58, L * .22, -W * .62, 0, 0)
        c.close_path()
    c.save(); c.translate(x, y)
    if ombre: c.save(); c.translate(L * .05, L * .13); c.rotate(angle); forme(); c.set_source_rgba(.03, .08, .03, ombre); c.fill(); c.restore()
    c.rotate(angle); haut = math.cos(angle) > 0
    for cote, k in ((0, 1), (-1 if haut else 1, 1.16)):
        r = melange(min(1, max(0, ton))); g = cairo.LinearGradient(0, 0, L, 0)
        g.add_color_stop_rgb(0, *(v * k * .72 for v in r)); g.add_color_stop_rgb(.75, *(min(1, v * k * 1.08) for v in r)); forme(cote); c.set_source(g); c.fill()
    c.move_to(L * .06, 0); c.line_to(L * .86, 0); c.set_line_width(max(.8, W * .07)); c.set_source_rgba(.75, .86, .55, .28); c.stroke(); c.restore()
def image(s): return np.frombuffer(bytes(s.get_data()), np.uint8).reshape(s.get_height(), s.get_width(), 4)[..., [2, 1, 0, 3]].copy()

def tuile():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, N, N); c = cairo.Context(s); c.set_source_rgb(.055, .12, .05); c.paint(); r, t = random.Random(4), touffes()
    for couche in range(6):                                # du fond vers la surface : de plus en plus clair et rare
        p = couche / 5
        for _ in range(900 if couche < 4 else 620):
            x, y = r.uniform(0, N), r.uniform(0, N); h = t[int(y), int(x)]
            if couche >= 3 and r.random() > (h * 1.9 - .25): continue
            L = r.uniform(40, 58); ton = .06 + .50 * p + .30 * (h - .45) + r.uniform(-.07, .09); a = r.uniform(0, 2 * math.pi)
            for dx in (-N, 0, N):
                for dy in (-N, 0, N):
                    if -70 < x + dx < N + 70 and -70 < y + dy < N + 70: feuille(c, x + dx, y + dy, a, L, L * r_w(a), ton)
    return Image.fromarray(image(s)[..., :3]).resize((FIN, FIN), Image.LANCZOS)
def r_w(a): return .50 + .10 * math.sin(a * 7)

def rameaux():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, N, N); c = cairo.Context(s); r = random.Random(8); H = N // 2
    for q in range(4):
        ox, oy = (q % 2) * H + H / 2, (q // 2) * H + H - 14
        c.save(); c.rectangle((q % 2) * H + 4, (q // 2) * H + 4, H - 8, H - 8); c.clip()
        for couche in range(3):
            for brin in range(5):
                a = -math.pi / 2 + (brin - 2) * .36 + r.uniform(-.12, .12); long = r.uniform(270, 400) * (1 - .12 * abs(brin - 2)) * (1 - .1 * couche)
                for k in range(8):
                    u = (k + 1) / 8; b = a + .25 * (u - .5) * (brin - 2) * .5; x, y = ox + math.cos(b) * long * u, oy + math.sin(b) * long * u
                    for cote in (-1, 1): feuille(c, x, y, b + cote * r.uniform(.5, 1.0), *(lambda L: (L, L * .54))(r.uniform(52, 74)), .22 + .34 * u + .10 * couche + r.uniform(-.06, .08), .3)
        c.restore()
    p = image(s).astype(float); a = p[..., 3:] / 255; rgb = np.where(a > 0, p[..., :3] / np.maximum(a, 1e-3), 0)
    fond = np.array(MOYEN) * .8; rgb = np.where(a > .5, rgb, fond)      # pas de liseré sombre autour des feuilles
    return Image.fromarray(np.concatenate([rgb.clip(0, 255), p[..., 3:]], -1).astype(np.uint8), 'RGBA').resize((FIN, FIN), Image.LANCZOS)

if __name__ == '__main__':
    ICI.mkdir(exist_ok=True); tuile().save(ICI / 'feuillage.jpg', quality=86); rameaux().quantize(256, method=Image.Quantize.FASTOCTREE).save(ICI / 'rameaux.png', optimize=True)
