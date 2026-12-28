"""Buissons taillés pour Arbestra (Blender 5.2). 1 unité = 1 m, une case = 2,5 m.
Le cube et le quart de rond ont la même largeur (un quart de case) et des faces de contact planes :
posés côte à côte, ils forment une haie continue qui peut tourner. Couleurs de sommets, aucune texture.
Deux niveaux : `-pres`, un cœur sombre habillé de feuilles (la recette des fanes du kit V8), et le volume lisse au-delà."""
import bpy, math, random
COTE, HAUT = .625, .58
VERTS = ['3d6a34', '47773b', '34602e', '528544', '406f37']
lin = lambda v: v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
def hexa(h, k=1.0): return tuple(lin(min(1, int(h[i:i + 2], 16) / 255 * k)) for i in (0, 2, 4)) + (1.0,)

class Buisson:
    def __init__(s, graine): s.v, s.f, s.c, s.r = [], [], [], random.Random(graine)
    def tri(s, a, b, c):
        i = len(s.v); s.v += [a, b, c]; s.f.append((i, i + 1, i + 2))
        z = (a[2] + b[2] + c[2]) / 3; u = [b[k] - a[k] for k in range(3)]; w = [c[k] - a[k] for k in range(3)]
        n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; l = math.sqrt(sum(x * x for x in n)) or 1
        s.c.append(hexa(s.r.choice(VERTS), (.72 + .34 * z / HAUT + .16 * max(0, n[2] / l)) * s.r.uniform(.95, 1.06)))
    def nappe(s, pt, nu, nv, bosse):
        """Grille pt(u, v) ; seuls les points intérieurs bougent, le long de bosse(u, v) : les bords restent raccordables."""
        g = {}
        for i in range(nu + 1):
            for j in range(nv + 1):
                p = pt(i / nu, j / nv)
                if 0 < i < nu and 0 < j < nv:
                    d, b = s.r.uniform(-.012, .02), bosse(i / nu, j / nv); p = tuple(p[k] + d * b[k] for k in range(3))
                g[i, j] = p
        for i in range(nu):
            for j in range(nv):
                a, b, c, d = g[i, j], g[i + 1, j], g[i + 1, j + 1], g[i, j + 1]
                for t in ([(a, b, c), (a, c, d)] if s.r.random() < .5 else [(a, b, d), (b, c, d)]):
                    if len(set(t)) == 3: s.tri(*t)

def cube():
    p = Buisson(3); h = COTE / 2
    for k in range(4):
        c, w = math.cos(k * math.pi / 2), math.sin(k * math.pi / 2)
        tourne = lambda x, y, z, c=c, w=w: (round(x * c - y * w, 6), round(x * w + y * c, 6), z)
        p.nappe(lambda u, v, t=tourne: t(h, -h + COTE * u, HAUT * v), 3, 3, lambda u, v, t=tourne: t(1, 0, 0))
    p.nappe(lambda u, v: (-h + COTE * u, -h + COTE * v, HAUT), 3, 3, lambda u, v: (0, 0, 1)); return p

def quart():
    """Quart de disque : le coin du carré reste vif côté intérieur, l'arrondi est vers +x +y."""
    p = Buisson(5); h = COTE / 2; arc = lambda t, r: (-h + COTE * r * math.cos(t * math.pi / 2), -h + COTE * r * math.sin(t * math.pi / 2))
    p.nappe(lambda u, v: (-h + COTE * u, -h, HAUT * v), 3, 3, lambda u, v: (0, -1, 0))
    p.nappe(lambda u, v: (-h, h - COTE * u, HAUT * v), 3, 3, lambda u, v: (-1, 0, 0))
    p.nappe(lambda u, v: (*arc(u, 1), HAUT * v), 5, 3, lambda u, v: (math.cos(u * math.pi / 2), math.sin(u * math.pi / 2), 0))
    p.nappe(lambda u, v: (*arc(v, u), HAUT), 3, 5, lambda u, v: (0, 0, 1)); return p

def boule():
    p = Buisson(9); n, m, R = 12, 7, .32; g = {}
    for j in range(m + 1):
        a = -math.pi / 2 * .62 + (math.pi / 2 * 1.62) * j / m           # coupée au pied, posée au sol
        for k in range(n):
            r = R * (1 + (p.r.uniform(-.03, .035) if 0 < j < m else 0)); t = 2 * math.pi * (k + (j % 2) / 2) / n
            g[j, k] = (r * math.cos(a) * math.cos(t), r * math.cos(a) * math.sin(t), r * math.sin(a) + R * math.sin(math.pi / 2 * .62)) if j < m else (0, 0, R + R * math.sin(math.pi / 2 * .62))
    for j in range(m):
        for k in range(n):
            K = (k + 1) % n; a, b, c, d = g[j, k], g[j, K], g[j + 1, K], g[j + 1, k]
            if j == m - 1: p.tri(a, b, c)
            elif j % 2: p.tri(a, b, c); p.tri(a, c, d)
            else: p.tri(a, b, d); p.tri(b, c, d)
    return p

# --- Niveau proche : un cœur sombre et de petites feuilles pliées, sombres à la base, claires à la pointe.
JEUNES = ['5f9348', '6d9c4b']
def norme(a): l = math.sqrt(sum(x * x for x in a)) or 1; return tuple(x / l for x in a)
def croix(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
class Feuillu(Buisson):
    def __init__(s, graine): super().__init__(graine); s.coins = {}
    def coeur(s, *pts):
        i = len(s.v); s.v += pts; s.f.append(tuple(range(i, i + len(pts)))); s.c.append(hexa('3a6831', .78 + .2 * sum(q[2] for q in pts) / len(pts) / HAUT))
    def feuille(s, base, n, leve=(.10, .36), pied=-.012):
        """Losange plié sur sa nervure (2 triangles), couché vers l'extérieur et plutôt vers le haut."""
        r = s.r; t = norme(tuple(r.gauss(0, 1) for _ in range(3))); k = sum(t[i] * n[i] for i in range(3))
        t = norme(tuple(t[i] - k * n[i] + (.7 if i == 2 else 0) * (1 - abs(n[2])) for i in range(3)))
        lv = r.uniform(*leve); d = norme(tuple(t[i] + lv * n[i] for i in range(3))); w = norme(croix(n, d)); up = norme(croix(d, w))
        L, W = r.uniform(.105, .145), r.uniform(.09, .12); b = tuple(base[i] + pied * n[i] for i in range(3))
        pt = lambda a, c, h: tuple(max(q, .002) if i == 2 else q for i, q in enumerate(b[i] + a * L * d[i] + c * W * w[i] + h * up[i] for i in range(3)))   # jamais sous le sol
        A, G, P, D = pt(0, 0, 0), pt(.6, .5, -.016), pt(1, 0, -.008), pt(.6, -.5, -.016)
        teinte = r.choice(VERTS + (JEUNES if r.random() < .5 else [])); h = (.84 + .30 * max(0, base[2]) / HAUT + .12 * max(0, n[2])) * r.uniform(.92, 1.08)
        for tri, tons in (((A, D, P), (.70, .98, 1.20)), ((A, P, G), (.70, 1.20, 1.06))):
            i = len(s.v); s.v += tri; s.f.append((i, i + 1, i + 2)); s.c.append(None); s.coins[len(s.f) - 1] = [hexa(teinte, h * q) for q in tons]
    def seme(s, pt, n, nu, nv):
        """Une feuille par case d'une grille, décalée au hasard : couverture régulière sans alignement visible."""
        for i in range(nu):
            for j in range(nv):
                u, v = (i + s.r.uniform(.1, .9)) / nu, (j + s.r.uniform(.1, .9)) / nv; s.feuille(pt(u, v), n(u, v), (.16, .42), .008)   # face plane : posée dessus, pas dedans

def cube_pres():
    p = Feuillu(21); h, H = COTE / 2, HAUT - .02
    for k in range(4):
        c, w = round(math.cos(k * math.pi / 2)), round(math.sin(k * math.pi / 2)); T = lambda x, y, z, c=c, w=w: (x * c - y * w, x * w + y * c, z)
        p.coeur(T(h, -h, 0), T(h, h, 0), T(h, h, H), T(h, -h, H)); p.seme(lambda u, v, T=T: T(h, -h + COTE * u, .86 * H * v), lambda u, v, T=T: T(1, 0, 0), 8, 7)
    p.coeur((-h, -h, H), (h, -h, H), (h, h, H), (-h, h, H)); p.seme(lambda u, v: (-h + COTE * u, -h + COTE * v, H), lambda u, v: (0, 0, 1), 10, 10); return p
def quart_pres():
    p = Feuillu(22); h, H, m = COTE / 2, HAUT - .02, 6; arc = lambda t, r: (-h + COTE * r * math.cos(t * math.pi / 2), -h + COTE * r * math.sin(t * math.pi / 2))
    p.coeur((-h, -h, 0), (h, -h, 0), (h, -h, H), (-h, -h, H)); p.seme(lambda u, v: (-h + COTE * u, -h, .86 * H * v), lambda u, v: (0, -1, 0), 8, 7)
    p.coeur((-h, h, 0), (-h, -h, 0), (-h, -h, H), (-h, h, H)); p.seme(lambda u, v: (-h, h - COTE * u, .86 * H * v), lambda u, v: (-1, 0, 0), 8, 7)
    for k in range(m):
        a, b = arc(k / m, 1), arc((k + 1) / m, 1); p.coeur((*a, 0), (*b, 0), (*b, H), (*a, H)); p.coeur((-h, -h, H), (*a, H), (*b, H))
    p.seme(lambda u, v: (*arc(u, 1), .86 * H * v), lambda u, v: (math.cos(u * math.pi / 2), math.sin(u * math.pi / 2), 0), 11, 7)
    p.seme(lambda u, v: (*arc(u, math.sqrt(v)), H), lambda u, v: (0, 0, 1), 8, 8); return p
def boule_pres():
    p = Feuillu(23); R, z0, n, m = .30, .25, 10, 5; bas = -math.asin(z0 / R)
    P = lambda a, t: (R * math.cos(a) * math.cos(t), R * math.cos(a) * math.sin(t), z0 + R * math.sin(a))
    for j in range(m):
        a, b = (bas + (math.pi / 2 - bas) * (j + d) / m for d in (0, 1))
        for k in range(n):
            t, u = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            p.coeur(P(a, t), P(a, u), P(b, u), P(b, t)) if j < m - 1 else p.coeur(P(a, t), P(a, u), P(math.pi / 2, 0))
    N = 215                                                # spirale de Fibonacci : feuilles réparties également
    for i in range(N):
        z = math.sin(bas) + (1 - math.sin(bas)) * (i + .5) / N; t = i * math.pi * (3 - math.sqrt(5)); a = math.asin(z)
        q = P(a, t); p.feuille(q, (math.cos(a) * math.cos(t), math.cos(a) * math.sin(t), z))
    return p

def maille(nom, p, mat):
    d = bpy.data.meshes.new(nom); d.from_pydata(p.v, [], p.f); a = d.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for f in d.polygons:
        coins = getattr(p, 'coins', {}).get(f.index)
        for j, i in enumerate(f.loop_indices): a.data[i].color = coins[j] if coins else p.c[f.index]
    d.color_attributes.active_color = a; d.materials.append(mat); return d
def matiere():
    m = bpy.data.materials.new('feuillage'); m.use_backface_culling = True; m.use_nodes = True
    for x in list(m.node_tree.nodes):
        if x.type == 'BSDF_PRINCIPLED':
            x.inputs['Base Color'].default_value = (1, 1, 1, 1); x.inputs['Roughness'].default_value = 1
    return m
def mailles():
    m = matiere(); return {n: maille(n, f(), m) for n, f in (
        ('buisson-cube', cube), ('buisson-rond', boule), ('buisson-quart', quart),
        ('buisson-cube-pres', cube_pres), ('buisson-rond-pres', boule_pres), ('buisson-quart-pres', quart_pres))}

def jardin():
    """Essai de composition sur une place 3 × 3 : (forme, x, y, quarts de tour)."""
    L, b = [], 3.75 - COTE / 2
    for q in range(4):
        c, w = round(math.cos(q * math.pi / 2)), round(math.sin(q * math.pi / 2)); T = lambda x, y: (x * c - y * w, x * w + y * c)
        L.append(('buisson-quart', *T(b, b), q))
        for i in (1, 2, 3): L += [('buisson-cube', *T(b - i * COTE, b), q), ('buisson-cube', *T(b, b - i * COTE), q)]
        L.append(('buisson-rond', *T(2.35, 2.35), q))
    return L
