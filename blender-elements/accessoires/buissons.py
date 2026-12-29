"""Buissons taillés pour Arbestra (Blender 5.2). 1 unité = 1 m, une case = 2,5 m.

Le cube et le quart de rond font un quart de case. Posés côte à côte, ils forment une haie continue :
la forme de chacun se déduit de ses voisins (`raccorde`), et seules les arêtes libres sont arrondies.
De près (`-pres`) : une coque texturée de petites feuilles et des rameaux détourés qui en sortent.
De loin : la même texture sur une coque plus simple, sans rameaux.
Toutes les normales sont celles du volume : la touffe s'éclaire d'un bloc, pas feuille par feuille.
Les textures viennent de feuillage.py."""
import bpy, math, pathlib, random
from mathutils import Vector, noise
COTE, HAUT, H = .625, .58, .625 / 2
TEXTURES = pathlib.Path(__file__).resolve().parent / 'textures'
lin = lambda v: v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
gris = lambda k: (lin(min(1, k)),) * 3 + (1.0,)
ton = lambda z: gris(.62 + .38 * min(1, max(0, z / HAUT)) ** .8)            # le pied d'une haie est à l'ombre

class Buisson:
    """matiere 0 : la coque ; matiere 1 : les rameaux."""
    def __init__(s, graine): s.v, s.f, s.n, s.uv, s.c, s.m, s.r = [], [], [], [], [], [], random.Random(graine)
    def face(s, pts, normales, uv, teintes, matiere=0):
        i = len(s.v); s.v += [tuple(p) for p in pts]; s.f.append(tuple(range(i, i + len(pts)))); s.n += [tuple(n) for n in normales]; s.uv += uv; s.c += teintes; s.m.append(matiere)
    def nappe(s, pt, n, uv, nu, nv, relief=.022):
        """Grille bosselée par un bruit de Perlin ; les bords ne bougent pas, ils restent raccordables."""
        g = {}
        for i in range(nu + 1):
            for j in range(nv + 1):
                u, v = i / nu, j / nv; p, q = Vector(pt(u, v)), Vector(n(u, v)).normalized()
                if 0 < i < nu and 0 < j < nv: p += q * relief * (.35 + noise.noise(p * 6 + Vector((s.r.random() * .001, 3, 7))) * 1.6)
                g[i, j] = (p, q, uv(u, v))
        for i in range(nu):
            for j in range(nv):
                k = [g[i, j], g[i + 1, j], g[i + 1, j + 1], g[i, j + 1]]
                k = [x for a, x in enumerate(k) if (x[0] - k[a - 1][0]).length > 1e-6]
                if len(k) > 2: s.face([x[0] for x in k], [x[1] for x in k], [x[2] for x in k], [ton(x[0].z) for x in k])
    def rameau(s, p, n, taille, couche=.55, vers=None):
        """Un quadrilatère détouré planté dans la coque ; couche : 0 droit, 1 plaqué contre la surface."""
        r = s.r; p, n = Vector(p), Vector(n).normalized(); t = Vector([r.gauss(0, 1) for _ in range(3)]) + Vector((0, 0, .9)); t = vers or t
        t = (t - n * t.dot(n)).normalized(); d = (n * (1 - couche) + t * couche).normalized(); w = d.cross(n)
        w = (w if w.length > .1 else t.cross(n)).normalized(); w = (w + n * r.uniform(-.35, .35)).normalized(); L = taille * r.uniform(.85, 1.2); b = p - n * .02 - d * L * .12
        q = [b - w * L * .5, b + w * L * .5, b + w * L * .5 + d * L, b - w * L * .5 + d * L]
        for x in q: x.z = max(x.z, .004)
        a, e = r.randrange(2) / 2, r.randrange(2) / 2; uv = [(a, e), (a + .5, e), (a + .5, e + .5), (a, e + .5)]
        k = r.uniform(.92, 1.1); s.face(q, [n] * 4, uv if r.random() < .5 else [uv[1], uv[0], uv[3], uv[2]], [gris(k * (.68 + .34 * min(1, x.z / HAUT))) for x in q], 1)
    def boite(s):
        """UV projetés selon l'axe dominant de chaque facette : pas de texture pincée au sommet d'une boule."""
        for f, m in zip(s.f, s.m):
            if m: continue
            a, b, c = (Vector(s.v[f[k]]) for k in (0, 1, 2)); q = (b - a).cross(c - a); k = max(range(3), key=lambda x: abs(q[x]))
            for i in f: x = s.v[i]; s.uv[i] = tuple((x[j] / COTE + .31 * k) for j in range(3) if j != k)

# --- Haies : un profil arrondi, balayé en ligne droite ou en quart de tour. Seules les arêtes libres sont arrondies.
RAYON = .085
ARC, MUR, PLAT = math.pi / 2 * RAYON, HAUT - RAYON, COTE - 2 * RAYON
TOUR = 2 * MUR + 2 * ARC + PLAT
def profil(c):
    """Coupe de la haie, du pied gauche au pied droit : (largeur, hauteur, normale en largeur, normale en hauteur)."""
    if c > .5: w, z, a, b = profil(1 - c); return -w, z, -a, b
    d = c * TOUR
    if d <= MUR: return -H, d, -1, 0
    if d <= MUR + ARC: a = (d - MUR) / RAYON; return -H + RAYON * (1 - math.cos(a)), MUR + RAYON * math.sin(a), -math.cos(a), math.sin(a)
    return -H + RAYON + d - MUR - ARC, HAUT, 0, 1
creux = lambda d: RAYON - math.sqrt(max(0, RAYON ** 2 - (RAYON - d) ** 2)) if d < RAYON else 0
def coupes(bornes):
    """bornes : (longueur, divisions) à la suite ; rend les positions de 0 à 1."""
    t, x, L = [0.], 0., sum(l for l, _ in bornes)
    for l, n in bornes: t += [(x + l * (k + 1) / n) / L for k in range(n)]; x += l
    return t
def bords(L, debut, fin, pres, m):
    pas = [1 - math.cos(math.pi / 8 * k) for k in range(5)] if pres else [0, .3, 1]; a, b = RAYON / L if debut else 0, RAYON / L if fin else 0
    return sorted({round(a * x, 6) for x in pas} | {round(1 - b * x, 6) for x in pas} | {round(a + (1 - a - b) * k / m, 6) for k in range(m + 1)})

def haie(pres, graine, place, L, debut=False, fin=False, sol=None, cs=None, m=None, tourne=False, T=TOUR):
    """place(l, w) -> (x, y). debut, fin : extrémités libres, refermées par un bout arrondi."""
    p = Buisson(graine); R = p.r
    def brut(l, c):
        w, z, a, b = profil(c); d = (creux(l * L) if debut else 0) + (creux((1 - l) * L) if fin else 0); x, y = place(l, w - a * d); return Vector((x, y, z - b * d))
    S = sol or brut; e0 = .01; sens = 1 if (S(.5, .4 + e0) - S(.5, .4)).cross(S(.5 + e0, .4) - S(.5, .4)).z > 0 else -1   # le dessus regarde vers le haut
    def normale(l, c):
        e = 2e-3; c = min(1 - e, max(e, c)); u = S(min(1, l + e), c) - S(max(0, l - e), c); v = S(l, c + e) - S(l, c - e); n = v.cross(u) * sens
        if n.length < 1e-9: return normale(min(1 - 2 * e, max(2 * e, l)), c + (.02 if c < .5 else -.02))
        return n.normalized()
    cs = cs or coupes([(MUR, 4 if pres else 1), (ARC, 4 if pres else 2), (PLAT, 4 if pres else 1), (ARC, 4 if pres else 2), (MUR, 4 if pres else 1)]); ls = bords(L, debut or bool(sol), fin or bool(sol), pres, m or (4 if pres else 1)); g = {}
    for i, l in enumerate(ls):
        for j, c in enumerate(cs):
            q, n = S(l, c), normale(l, c); loin = min(l, 1 - l) * L
            if pres and 0 < j < len(cs) - 1 and loin > .05 and not (tourne and c > .72): q = q + n * .02 * min(1, loin / .15) * (.3 + 1.5 * noise.noise(q * 6 + Vector((graine, 3, 7))))
            g[i, j] = (q, n, (l * L / COTE + graine * .37, c * T / COTE))
    def pose(k):
        k = [x for a, x in enumerate(k) if (x[0] - k[a - 1][0]).length > 1e-6]
        if sens < 0: k.reverse()
        if len(k) > 2: p.face([x[0] for x in k], [x[1] for x in k], [x[2] for x in k], [ton(x[0].z) for x in k])
    for i in range(len(ls) - 1):
        for j in range(len(cs) - 1): pose([g[i, j], g[i, j + 1], g[i + 1, j + 1], g[i + 1, j]])
    for libre, i, l in ((debut, 0, 0.), (fin, len(ls) - 1, 1.)):   # le bout : une joue plate entre les deux arrondis
        if not libre: continue
        n = (S(l, .5) - S(.5, .5)); n.z = 0; e = S(.02 if l == 0 else .98, .5) - S(l, .5); n = -Vector((e.x, e.y, 0)).normalized(); m = len(cs) - 1; f = [(g[i, j][0], n, (g[i, j][0].x / COTE + g[i, j][0].y / COTE, g[i, j][0].z / COTE)) for j in range(m + 1)]
        for j in range(m // 2):
            k = [f[j], f[j + 1], f[m - j - 1], f[m - j]]; pose(k if i else k[::-1])
        if pres:
            for a in range(4):
                for b in range(4): u, v = (a + R.uniform(.2, .8)) / 4, (b + R.uniform(.2, .8)) / 4; q = f[1][0].lerp(f[m - 1][0], u); p.rameau((q.x, q.y, .05 + (HAUT - .1) * v), n, .12, .62)
    if pres:
        nl, nc = max(3, round(6 * L / COTE)), 15
        for a in range(nl):
            for b in range(nc):
                l, c = (a + R.uniform(.1, .9)) / nl, (b + R.uniform(.1, .9)) / nc; c = .03 + .94 * c; p.rameau(S(l, c), normale(l, c), .12, .6)
        for c0 in (MUR + ARC * .5, TOUR - MUR - ARC * .5):          # un peu plus de rameaux sur les arrondis
            if sol and c0 > TOUR / 2: continue
            for a in range(nl): l = (a + R.uniform(.1, .9)) / nl; c = c0 / TOUR + R.uniform(-.02, .02); p.rameau(S(l, c), normale(l, c), .105, .5)
    return p
droite = lambda l, w: (-H + COTE * l, -w)
def virage(carre):
    """Quart de tour autour du coin intérieur. carre : contour en angle vif adouci, sinon en quart de rond."""
    def place(l, w):
        t = l * math.pi / 2; c, s = max(0, math.cos(t)), max(0, math.sin(t)); k = 9 if carre else 2; r = (H - w) * (c ** k + s ** k) ** (-1 / k); return (-H + r * c, -H + r * s)
    return place
def carrefour(pres, graine, t):
    """T : un seul côté libre, vers -y. Croix : aucun. Les coins rentrants suivent l'arrondi des haies voisines."""
    def sol(l, c):
        x = -H + COTE * l
        if t: d = c * (MUR + ARC + PLAT + RAYON); w, z, _, _ = profil(min(d, MUR + ARC) / TOUR); y = w + max(0, d - MUR - ARC)
        else: y, z = -H + COTE * c, HAUT
        for a in (-H, H):
            for b in ((H,) if t else (-H, H)): z -= creux(math.hypot(x - a, y - b))
        return Vector((x, y, z))
    fin = [1 - math.cos(math.pi / 8 * k) for k in range(5)] if pres else [0, .3, 1]; m = 4 if pres else 1; D = MUR + ARC + PLAT + RAYON
    if t: cs = coupes([(MUR, m), (ARC, 4 if pres else 2), (PLAT, m)] )[:-1]; cs = [c * (D - RAYON) / D for c in cs] + [1 - RAYON / D * x for x in reversed(fin)]
    else: cs = sorted({round(RAYON / COTE * x, 6) for x in fin} | {round(1 - RAYON / COTE * x, 6) for x in fin} | {.5})
    return haie(pres, graine, None, COTE, sol=sol, cs=cs, T=D if t else COTE)

def boule(pres):
    p = Buisson(9); R = .305; z0 = .27; bas = -math.asin(z0 / R); n, m = (14, 8) if pres else (9, 5)
    ang = lambda v: bas + (math.pi / 2 - bas) * v
    pt = lambda u, v: (R * math.cos(ang(v)) * math.cos(2 * math.pi * u), R * math.cos(ang(v)) * math.sin(2 * math.pi * u), z0 + R * math.sin(ang(v)))
    nor = lambda u, v: Vector(pt(u, v)) - Vector((0, 0, z0 - .06))
    p.nappe(pt, nor, lambda u, v: (u * 3, v * 1.35), n, m, .03); p.boite()
    if pres:
        for i in range(105):                               # spirale de Fibonacci : réparties également
            z = math.sin(bas) + (1 - math.sin(bas)) * (i + .5) / 105; t = i * math.pi * (3 - math.sqrt(5)); a = math.asin(z)
            q = Vector((math.cos(a) * math.cos(t), math.cos(a) * math.sin(t), z)); p.rameau(q * R + Vector((0, 0, z0)), q, .125, .62)
    return p

def maille(nom, p, mats):
    d = bpy.data.meshes.new(nom); d.from_pydata(p.v, [], p.f); a = d.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uv = d.uv_layers.new(name='UVMap')
    for m in mats: d.materials.append(m)
    for f in d.polygons:
        f.material_index = p.m[f.index]; f.use_smooth = True
        for i in f.loop_indices: k = d.loops[i].vertex_index; a.data[i].color = p.c[k]; uv.data[i].uv = p.uv[k]
    d.color_attributes.active_color = a; d.normals_split_custom_set_from_vertices([Vector(n).normalized() for n in p.n])
    if 1 not in p.m: d.materials.pop(index=1)
    return d
def matiere(nom, fichier, detoure):
    m = bpy.data.materials.new(nom); m.use_nodes = True; m.use_backface_culling = not detoure; t = m.node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = 1; i = t.nodes.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(str(TEXTURES / fichier), check_existing=True); i.location = (-700, 200)
    c = t.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'Col'; c.location = (-700, -120); x = t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; x.location = (-300, 200)
    t.links.new(i.outputs['Color'], x.inputs[6]); t.links.new(c.outputs['Color'], x.inputs[7]); t.links.new(x.outputs[2], b.inputs['Base Color'])
    if detoure:                                            # un seuil net : pas de tri de transparence
        s = t.nodes.new('ShaderNodeMath'); s.operation = 'GREATER_THAN'; s.inputs[1].default_value = .45; s.location = (-300, -120); t.links.new(i.outputs['Alpha'], s.inputs[0]); t.links.new(s.outputs[0], b.inputs['Alpha'])
    return m
FORMES = {                                                 # côtés raccordés dans la forme de base : 0 +x, 1 +y, 2 -x, 3 -y
    'cube-seul': ((), lambda pres: haie(pres, 1, droite, COTE, True, True)),
    'cube-bout': ((0,), lambda pres: haie(pres, 2, droite, COTE, True, False)),
    'cube-droit': ((0, 2), lambda pres: haie(pres, 3, droite, COTE)),
    'cube-angle': ((2, 3), lambda pres: haie(pres, 4, virage(True), COTE * 1.25, m=8 if pres else 4, tourne=True)),
    'cube-t': ((0, 1, 2), lambda pres: carrefour(pres, 5, True)),
    'cube-croix': ((0, 1, 2, 3), lambda pres: carrefour(pres, 6, False)),
    'quart-seul': ((), lambda pres: haie(pres, 7, virage(False), COTE, True, True, m=7 if pres else 4, tourne=True)),
    'quart-bout-a': ((2,), lambda pres: haie(pres, 8, virage(False), COTE, True, False, m=7 if pres else 4, tourne=True)),
    'quart-bout-b': ((3,), lambda pres: haie(pres, 9, virage(False), COTE, False, True, m=7 if pres else 4, tourne=True)),
    'quart-raccorde': ((2, 3), lambda pres: haie(pres, 10, virage(False), COTE, m=7 if pres else 4, tourne=True)),
    'rond': ((), boule)}
def mailles():
    mats = [matiere('feuillage', 'feuillage.jpg', False), matiere('rameaux', 'rameaux.png', True)]
    return {'buisson-' + n + s: maille('buisson-' + n + s, f(pres), mats) for s, pres in (('', False), ('-pres', True)) for n, (_, f) in FORMES.items()}
def raccorde(plan):
    """plan : {(i, j): 'cube' | 'rond' | ('quart', q)} sur la grille des quarts de case -> [(forme, i, j, quarts de tour)].
    Comme les routes : le joueur pose un élément, sa forme se déduit des voisins."""
    PAS = ((1, 0), (0, 1), (-1, 0), (0, -1)); sens = lambda k, d: k == 'cube' or (isinstance(k, tuple) and d in {(2 + k[1]) % 4, (3 + k[1]) % 4})
    sortie = []
    for (i, j), k in plan.items():
        liens = {d for d, (a, b) in enumerate(PAS) if sens(k, d) and sens(plan.get((i + a, j + b)), (d + 2) % 4)}
        if k == 'rond': sortie.append(('buisson-rond', i, j, 0)); continue
        famille, tours = ('cube', range(4)) if k == 'cube' else ('quart', (k[1],))
        sortie.append(next(('buisson-' + n, i, j, q) for q in tours for n, (base, _) in FORMES.items() if n.startswith(famille) and {(d + q) % 4 for d in base} == liens))
    return sortie

def jardin():
    """Essai de composition sur une place 3 × 3 : (forme, x, y, quarts de tour)."""
    plan = {}
    for q, (a, b) in enumerate(((11, 11), (0, 11), (0, 0), (11, 0))):
        u, v = (-1 if a else 1), (-1 if b else 1); plan[a, b] = ('quart', q)
        for i in (1, 2, 3): plan[a + u * i, b] = plan[a, b + v * i] = 'cube'
    L = [(n, (i - 5.5) * COTE, (j - 5.5) * COTE, q) for n, i, j, q in raccorde(plan)]
    return L + [('buisson-rond', x * 2.35, y * 2.35, q) for q, (x, y) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))]
def labyrinthe():
    """Une haie qui utilise toutes les formes : bouts, droits, angles vifs et ronds, T et croix."""
    plan = {(i, 3): 'cube' for i in range(7)} | {(3, j): 'cube' for j in range(7)} | {(i, 6): 'cube' for i in range(1, 6)} | {(6, j): 'cube' for j in range(1, 6)}
    plan |= {(6, 6): ('quart', 0), (0, 6): ('quart', 1), (0, 5): 'cube', (0, 4): 'cube', (6, 0): 'cube', (5, 0): 'cube', (0, 0): ('quart', 2), (1, 0): 'cube'}
    return [(n, (i - 3) * COTE, (j - 3) * COTE, q) for n, i, j, q in raccorde(plan)]
