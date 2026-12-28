"""Buissons taillés pour Arbestra (Blender 5.2). 1 unité = 1 m, une case = 2,5 m.
Le cube et le quart de rond ont la même largeur (un quart de case) et des faces de contact planes :
posés côte à côte, ils forment une haie continue qui peut tourner. Couleurs de sommets, aucune texture."""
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

def maille(nom, p, mat):
    d = bpy.data.meshes.new(nom); d.from_pydata(p.v, [], p.f); a = d.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for f in d.polygons:
        for i in f.loop_indices: a.data[i].color = p.c[f.index]
    d.color_attributes.active_color = a; d.materials.append(mat); return d
def matiere():
    m = bpy.data.materials.new('feuillage'); m.use_backface_culling = True; m.use_nodes = True
    for x in list(m.node_tree.nodes):
        if x.type == 'BSDF_PRINCIPLED':
            x.inputs['Base Color'].default_value = (1, 1, 1, 1); x.inputs['Roughness'].default_value = 1
    return m
def mailles():
    m = matiere(); return {n: maille(n, f(), m) for n, f in (('buisson-cube', cube), ('buisson-rond', boule), ('buisson-quart', quart))}

def jardin():
    """Essai de composition sur une place 3 × 3 : (forme, x, y, quarts de tour)."""
    L, b = [], 3.75 - COTE / 2
    for q in range(4):
        c, w = round(math.cos(q * math.pi / 2)), round(math.sin(q * math.pi / 2)); T = lambda x, y: (x * c - y * w, x * w + y * c)
        L.append(('buisson-quart', *T(b, b), q))
        for i in (1, 2, 3): L += [('buisson-cube', *T(b - i * COTE, b), q), ('buisson-cube', *T(b, b - i * COTE), q)]
        L.append(('buisson-rond', *T(2.35, 2.35), q))
    return L
