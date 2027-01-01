"""Bacs à fleurs (Blender 5.2). 1 unité = 1 m, une case = 2,5 m. Tout est en couleurs de sommets.

Deux familles : `bas`, une bordure de pierre au ras du sol, et `haut`, un bac hors-sol en bois.
Même règle que les haies (`buissons.raccorde`) : un bac fait un quart de case, sa forme se déduit
de ses voisins de la même famille. Seul, il est carré ; à la suite, un rectangle ; en angle, un angle
droit. Le quart de rond fait l'angle arrondi. Il n'y a de paroi que sur les côtés libres."""
import math, random
from buissons import COTE, FORMES, raccorde
from fontaine import Piece, hexa, maille, mat, pierre
H = COTE / 2
BOIS = ['9a6b42', 'a5764b', '8d6039']; VERT = ['5d8a3c', '6b9a45', '4f7a35', '78a34e']; COEUR = 'f2c53d'
FLEURS = ['e8536b', 'f3a3b7', 'f7f3e6', 'f2b134', '9a6cc4', 'e8536b', 'f7f3e6']
#          hauteur, épaisseur, assises : (z bas, z haut, retrait, teinte)
FAMILLES = {'bas': (.13, .065, ((0, .13, 0, .9),)), 'haut': (.40, .05, ((0, .06, .025, .55), (.06, .20, 0, .9), (.20, .34, 0, 1.02), (.34, .40, 0, 1.16)))}
COINS = [(H, -H), (H, H), (-H, H), (-H, -H)]                # le côté k (0 +x, 1 +y, 2 -x, 3 -y) va du coin k au coin k + 1

def contour(famille, libres, e):
    """Points du dehors et, à une épaisseur e, du dedans ; le côté qui part de chaque point, et s'il est libre."""
    def cotes(k): return {c for c in (k, (k - 1) % 4) if c in libres}
    def coin(k):
        x, y = COINS[k]                                    # les côtés 0 et 2 reculent en x, 1 et 3 en y
        for c in cotes(k):
            if c % 2: y -= math.copysign(e, y)
            else: x -= math.copysign(e, x)
        return x, y
    if famille == 'cube': return [(COINS[k], coin(k), k in libres) for k in range(4)]
    R, r, n = COTE, COTE - e, 8                            # quart de rond : l'arc remplace les côtés 0 et 1
    a0 = math.asin(e / r) if 3 in libres else 0; a1 = math.pi / 2 - (math.asin(e / r) if 2 in libres else 0); arc = []
    for k in range(n + 1):
        t = math.pi / 2 * k / n; u = a0 + (a1 - a0) * k / n
        arc.append(((-H + R * math.cos(t), -H + R * math.sin(t)), (-H + r * math.cos(u), -H + r * math.sin(u)), k < n or 2 in libres))
    return arc + [(COINS[3], coin(3), 3 in libres)]

def bac(profil, forme, pres):
    famille = forme.split('-')[0]; joints = set(FORMES[forme][0])
    libres = ({0, 1, 2, 3} if famille == 'cube' else {2, 3}) - joints
    haut, e, assises = FAMILLES[profil]; r = random.Random(f'{profil}-{forme}'); p = Piece(); terre = haut - .035
    col = (lambda k: pierre(k * .95)) if profil == 'bas' else (lambda k: hexa(r.choice(BOIS), k * r.uniform(.96, 1.04)))
    def paroi(a, b, z0, z1, c): p.face([(*a, z0), (*b, z0), (*b, z1), (*a, z1)], c)
    tour = contour(famille, libres, e); suite = lambda t, i: t[(i + 1) % len(t)]
    for z0, z1, retrait, k in assises if pres else ((0, haut, 0, 1.0),):
        c = col(k); d = contour(famille, libres, retrait) if retrait else None
        for i, (a, _, libre) in enumerate(tour):
            if libre: paroi(*((d[i][1], suite(d, i)[1]) if d else (a, suite(tour, i)[0])), z0, z1, c)
    chant = col(1.12 if profil == 'bas' else 1.2)
    for i, (a, b, libre) in enumerate(tour):
        if not libre: continue
        a1, b1, _ = suite(tour, i); p.face([(*a, haut), (*a1, haut), (*b1, haut), (*b, haut)], chant); paroi(b1, b, terre, haut, col(.7))
    # Deux côtés raccordés : le poteau du coin rentrant, entre les parois des deux voisins.
    for k in range(4):
        if k in joints and (k - 1) % 4 in joints and (famille == 'cube' or k == 3):
            x, y = COINS[k]; u, v = x - math.copysign(e, x), y - math.copysign(e, y); q = [(min(x, u), min(y, v)), (max(x, u), min(y, v)), (max(x, u), max(y, v)), (min(x, u), max(y, v))]
            p.face([(*t, haut) for t in q], chant)
            for i in range(4): paroi(q[i], q[(i + 1) % 4], terre, haut, col(.75))
    p.face([(*b, terre) for _, b, _ in tour], hexa('5a4231'))
    # Les plantes : des touffes basses, puis des corolles posées dessus.
    def rentre(x, y, marge):
        """Ramène une touffe contre la paroi, au lieu de la laisser déborder ou de la supprimer."""
        q = [x, y]
        for k in libres:
            if famille == 'quart' and k < 2: continue
            i, bord = k % 2, H - e - marge; q[i] = min(q[i], bord) if k < 2 else max(q[i], -bord)
        if famille == 'quart':
            u, v = q[0] + H, q[1] + H; d = math.hypot(u, v); f = min(1, (COTE - e - marge) / d); q = [u * f - H, v * f - H]
        return q
    def touffe(x, y, R, h, n):
        a0 = r.uniform(0, 6.28); vert = r.choice(VERT); an = lambda k, s: ((x + s * R * math.cos(a0 + 2 * math.pi * k / n)), (y + s * R * math.sin(a0 + 2 * math.pi * k / n)))
        for k in range(n):
            t = r.uniform(.9, 1.1)
            p.face([(*an(k, .85), terre), (*an(k + 1, .85), terre), (*an(k + 1, 1), terre + h * .55), (*an(k, 1), terre + h * .55)], hexa(vert, .72 * t))
            p.face([(*an(k, 1), terre + h * .55), (*an(k + 1, 1), terre + h * .55), (x, y, terre + h)], hexa(vert, 1.05 * t))
    def corolle(x, y, z, R, teinte):
        a0 = r.uniform(0, 6.28); px, py = r.uniform(-.35, .35), r.uniform(-.35, .35); n = 5 if pres else 4
        q = [(x + R * math.cos(a0 + 2 * math.pi * k / n), y + R * math.sin(a0 + 2 * math.pi * k / n)) for k in range(n)]
        p.face([(a, b, z + (a - x) * px + (b - y) * py + .012) for a, b in q], hexa(teinte, r.uniform(.94, 1.06)))
        if pres: p.face([(x + (a - x) * .36, y + (b - y) * .36, z + ((a - x) * px + (b - y) * py) * .36 + .018) for a, b in q[::2]], hexa(COEUR if teinte != 'f2b134' else 'a8602c'))
    m = 3 if pres else 2; pas = COTE / m; R = pas * .55
    for i in range(m):
        for j in range(m):
            if famille == 'quart' and i == j == m - 1: continue             # hors de l'arrondi
            x, y = rentre(-H + pas * (i + .5) + r.uniform(-.025, .025), -H + pas * (j + .5) + r.uniform(-.025, .025), R * .8)
            h = r.uniform(.11, .18); touffe(x, y, R, h, 6 if pres else 5)
            for _ in range(2 if pres else 1):
                a, d = r.uniform(0, 6.28), R * r.uniform(.1, .7); u, v = x + d * math.cos(a), y + d * math.sin(a)
                corolle(u, v, terre + h * (1 - .4 * d / R), r.uniform(.042, .056) * (1 if pres else 1.35), r.choice(FLEURS))
    return p

def mailles():
    m = mat('bacs', True)
    return {f'bac-{f}-{n}{s}': maille(f'bac-{f}-{n}{s}', bac(f, n, pres), m) for s, pres in (('', False), ('-pres', True)) for f in FAMILLES for n in FORMES if n != 'rond'}
def essai():
    """Toutes les formes des deux familles : carré, rectangle, angles droits et ronds, T, croix et bouts arrondis."""
    plan = {(0, 0): 'cube', (2, 0): 'cube', (3, 0): 'cube', (4, 0): 'cube', (6, 0): ('quart', 3)}
    plan |= {(i, 4): 'cube' for i in range(1, 6)} | {(3, j): 'cube' for j in range(2, 7)} | {(i, 6): 'cube' for i in range(1, 6)} | {(6, 5): 'cube', (0, 5): 'cube', (0, 4): 'cube', (6, 4): 'cube'}
    plan |= {(0, 6): ('quart', 1), (6, 6): ('quart', 0), (0, 2): ('quart', 1), (1, 2): 'cube', (5, 2): ('quart', 0), (5, 1): 'cube'}
    return [(n.replace('buisson-', f'bac-{f}-'), (i - 3 + d) * COTE, (j - 3) * COTE, q) for f, d in (('bas', -4), ('haut', 4)) for n, i, j, q in raccorde(plan)]
