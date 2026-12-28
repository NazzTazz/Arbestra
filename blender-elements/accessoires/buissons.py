"""Buissons taillés pour Arbestra (Blender 5.2). 1 unité = 1 m, une case = 2,5 m.

Le cube et le quart de rond ont la même largeur (un quart de case) et des faces de contact planes :
posés côte à côte, ils forment une haie continue qui peut tourner.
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
    def garnis(s, pt, n, nu, nv, taille, couche=.62):
        for i in range(nu):
            for j in range(nv):
                u, v = (i + s.r.uniform(.15, .85)) / nu, (j + s.r.uniform(.15, .85)) / nv; s.rameau(pt(u, v), n(u, v), taille, couche)

    def lisiere(s, pt, n, nb, taille=.115):
        """Rameaux le long d'une arête : un taillis n'a pas de bord net."""
        for i in range(nb): u = (i + s.r.uniform(.2, .8)) / nb; s.rameau(pt(u), n(u), taille, .5)
    def boite(s):
        """UV projetés selon l'axe dominant de chaque facette : pas de texture pincée au sommet d'une boule."""
        for f, m in zip(s.f, s.m):
            if m: continue
            a, b, c = (Vector(s.v[f[k]]) for k in (0, 1, 2)); q = (b - a).cross(c - a); k = max(range(3), key=lambda x: abs(q[x]))
            for i in f: x = s.v[i]; s.uv[i] = tuple((x[j] / COTE + .31 * k) for j in range(3) if j != k)

def cube(pres):
    p = Buisson(3); d = 5 if pres else 1
    for k in range(4):
        c, w = round(math.cos(k * math.pi / 2)), round(math.sin(k * math.pi / 2)); T = lambda x, y, z, c=c, w=w: (x * c - y * w, x * w + y * c, z)
        cote, nor = lambda u, v, T=T: T(H, -H + COTE * u, HAUT * v), lambda u, v, T=T: T(1, 0, .25 * v)
        p.nappe(cote, nor, lambda u, v, k=k: (u + k * .37, v * HAUT / COTE), d, d)
        if pres:
            p.garnis(lambda u, v: cote(u, .08 + .84 * v), nor, 4, 4, .125)
            p.lisiere(lambda u, T=T: T(H, -H + COTE * u, HAUT), lambda u, T=T: T(.7, 0, 1), 6)
            p.lisiere(lambda u, T=T: T(H, H, HAUT * (.1 + .85 * u)), lambda u, T=T: T(1, 1, .2), 5)
    haut = lambda u, v: (-H + COTE * u, -H + COTE * v, HAUT)
    p.nappe(haut, lambda u, v: (0, 0, 1), lambda u, v: (u + .2, v + .6), d, d)
    if pres: p.garnis(haut, lambda u, v: (0, 0, 1), 6, 6, .13, .55)
    return p

def quart(pres):
    """Quart de disque : le coin du carré reste vif côté intérieur, l'arrondi est vers +x +y."""
    p = Buisson(5); d = 5 if pres else 1; m = 8 if pres else 5
    arc = lambda t, r: (-H + COTE * r * math.cos(t * math.pi / 2), -H + COTE * r * math.sin(t * math.pi / 2)); L = math.pi / 2
    faces = [(lambda u, v: (-H + COTE * u, -H, HAUT * v), lambda u, v: (0, -1, .25 * v), 1, d, 4), (lambda u, v: (-H, H - COTE * u, HAUT * v), lambda u, v: (-1, 0, .25 * v), 1, d, 4),
             (lambda u, v: (*arc(u, 1), HAUT * v), lambda u, v: (math.cos(u * L), math.sin(u * L), .25 * v), L, m, 6)]
    for pt, n, l, nu, g in faces:
        p.nappe(pt, n, lambda u, v, l=l: (u * l, v * HAUT / COTE), nu, d)
        if pres: p.garnis(lambda u, v: pt(u, .08 + .84 * v), n, g, 4, .125); p.lisiere(lambda u: pt(u, 1), lambda u: Vector(n(u, 0)) * .7 + Vector((0, 0, 1)), round(6 * l))
    haut = lambda u, v: (*arc(v, u), HAUT); p.nappe(haut, lambda u, v: (0, 0, 1), lambda u, v: tuple(x / COTE for x in arc(v, u)), 4 if pres else 1, m)
    if pres: p.garnis(lambda u, v: (*arc(v, math.sqrt(u)), HAUT), lambda u, v: (0, 0, 1), 5, 6, .13, .55)
    return p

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
def mailles():
    mats = [matiere('feuillage', 'feuillage.jpg', False), matiere('rameaux', 'rameaux.png', True)]
    return {n + s: maille(n + s, f(pres), mats) for s, pres in (('', False), ('-pres', True)) for n, f in (('buisson-cube', cube), ('buisson-rond', boule), ('buisson-quart', quart))}

def jardin():
    """Essai de composition sur une place 3 × 3 : (forme, x, y, quarts de tour)."""
    L, b = [], 3.75 - COTE / 2
    for q in range(4):
        c, w = round(math.cos(q * math.pi / 2)), round(math.sin(q * math.pi / 2)); T = lambda x, y: (x * c - y * w, x * w + y * c)
        L.append(('buisson-quart', *T(b, b), q))
        for i in (1, 2, 3): L += [('buisson-cube', *T(b - i * COTE, b), q), ('buisson-cube', *T(b, b - i * COTE), q + i)]
        L.append(('buisson-rond', *T(2.35, 2.35), q))
    return L
