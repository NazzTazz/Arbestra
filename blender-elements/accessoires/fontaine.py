"""Fontaine de place pour Arbestra (Blender 5.2). 1 unité = 1 m, une case = 2,5 m.
Pierre en couleurs de sommets ; l'eau est à part, avec des UV : V suit l'écoulement."""
import bpy, math, random
lin = lambda v: v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
def hexa(h, k=1.0): return tuple(lin(min(1, int(h[i:i + 2], 16) / 255 * k)) for i in (0, 2, 4)) + (1.0,)
PIERRE = ['dfe2e4', 'e9ebec', 'd3d7da', 'e4e5e3', 'd9dadb']
rnd = random.Random(11); pierre = lambda k=1.0: hexa(rnd.choice(PIERRE), k * rnd.uniform(.96, 1.04))
OCT = lambda a: math.cos(math.pi / 8) / math.cos((a + math.pi / 8) % (math.pi / 4) - math.pi / 8)   # pans coupés
ROND = lambda a: 1.0
class Piece:
    def __init__(s): s.v, s.f, s.c, s.uv, s.alpha = [], [], [], [], {}
    def face(s, pts, col=(1, 1, 1, 1), uv=None):
        i = len(s.v); s.v += pts; s.f.append(tuple(range(i, i + len(pts)))); s.c.append(col); s.uv += uv or [(0, 0)] * len(pts)
    def tour(s, profil, n, forme, col):
        """Surface de révolution ; profil lu de l'extérieur : bas en haut, puis vers le centre."""
        pt = lambda r, z, a: (r * forme(a) * math.cos(a), r * forme(a) * math.sin(a), z)
        for j, ((r0, z0), (r1, z1)) in enumerate(zip(profil, profil[1:])):
            for k in range(n):
                a, b = (2 * math.pi * (k + d) / n + math.pi / 8 for d in (0, 1))   # un sommet sur chaque angle
                q = [pt(r0, z0, a), pt(r0, z0, b), pt(r1, z1, b), pt(r1, z1, a)]
                s.face(q[:3] if r1 < 1e-6 else q, col(j, k))
    def boite(s, c, t, a, col):
        x, y, z = c; e, f, h = (d / 2 for d in t); u, w = math.cos(a), math.sin(a)
        p = [(x * u - y * w + (i * e) * u - (j * f) * w, x * w + y * u + (i * e) * w + (j * f) * u, z + k * h) for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)]
        s.bloc(p, col)
    def bloc(s, p, col):
        """Huit coins, x puis y puis z."""
        for q in ((4, 5, 7, 6), (0, 1, 5, 4), (3, 2, 6, 7), (2, 0, 4, 6), (1, 3, 7, 5), (2, 3, 1, 0)): s.face([p[i] for i in q], col)

def maconnerie():
    p = Piece(); n = 24
    ombres = [.82, 1.0, .86, .94, .80, 1.0, 1.06, .90, .55]
    #        marche           mur, deux assises        margelle                    intérieur
    p.tour([(1.32, 0), (1.32, .07), (1.12, .07), (1.12, .18), (1.12, .28), (1.19, .28), (1.19, .36), (.93, .36), (.93, .315), (.93, .06)], n, OCT, lambda j, k: pierre(ombres[j]))
    p.tour([(.93, .06), (0, .06)], 8, OCT, lambda j, k: hexa('3d6470', .8))
    o2 = [.84, 1.0, .9, .96, 1.0, .84, .92, 1.1, .8, .9]
    p.tour([(.22, .06), (.22, .32), (.13, .40), (.11, .66), (.15, .71), (.31, .85), (.34, .93), (.34, .96), (.285, .96), (.265, .90), (.10, .88)], 12, ROND, lambda j, k: pierre(o2[min(j, 9)]))
    p.tour([(.10, .88), (.07, 1.02), (.10, 1.08), (.07, 1.14), (0, 1.15)], 8, ROND, lambda j, k: pierre(1.0))
    for i in range(4): p.boite((.355, 0, .94), (.11, .11, .032), math.pi / 4 + i * math.pi / 2, pierre(1.12))
    return p
def eau_bassin():
    p = Piece()
    for r, z, n, f in ((.94, .285, 8, OCT), (.282, .935, 12, ROND)):
        for k in range(n):
            t = [(0, 0, z)] + [(r * f(a) * math.cos(a), r * f(a) * math.sin(a), z) for a in (2 * math.pi * (k + d) / n + math.pi / 8 for d in (0, 1))]
            p.face(t, uv=[(x / .9, y / .9) for x, y, _ in t])
    return p
ARRIVEE = .60
def eau_chute():
    p = Piece(); m = 7
    for i in range(4):                                     # quatre nappes, des becs au bassin
        a = math.pi / 4 + i * math.pi / 2; u, w = math.cos(a), math.sin(a)
        def pt(j, x):
            t = j / m; r = .395 + (ARRIVEE - .395) * t; z = .957 - (.957 - .27) * t * t
            l = .045 + .018 * t; r += .018 * (1 - x * x)     # légèrement bombée
            return (r * u - x * l * w, r * w + x * l * u, z)
        for j in range(m):
            for x in (-1, 0):
                p.face([pt(j + 1, x), pt(j + 1, x + 1), pt(j, x + 1), pt(j, x)], uv=[((X + 1) * .3, 1 - J * .72 / m) for J, X in ((j + 1, x), (j + 1, x + 1), (j, x + 1), (j, x))])
    # Le jet : il s'élargit et se défait en montant, opaque au bec et invisible en haut (alpha des sommets).
    prof = [(.024, 1.12, 1), (.025, 1.32, 1), (.027, 1.50, .82), (.030, 1.66, .55), (.034, 1.80, .28), (.039, 1.92, .09), (.044, 2.02, 0)]; n = 8
    for (r0, z0, a0), (r1, z1, a1) in zip(prof, prof[1:]):
        for k in range(n):                                 # V descend quand on monte : la texture file vers le haut
            q = [(r0, z0, k), (r0, z0, k + 1), (r1, z1, k + 1), (r1, z1, k)]
            p.face([(r * math.cos(2 * math.pi * kk / n), r * math.sin(2 * math.pi * kk / n), z) for r, z, kk in q], uv=[(kk * .125, (1.12 - z) * .5) for r, z, kk in q])
            p.alpha[len(p.f) - 1] = (a0, a0, a1, a1)
    return p

def mat(nom, recto):
    m = bpy.data.materials.new(nom); m.use_backface_culling = recto; m.use_nodes = True
    for x in m.node_tree.nodes:
        if x.type == 'BSDF_PRINCIPLED': x.inputs['Base Color'].default_value = (1, 1, 1, 1)   # sinon 0,8 : tout s'assombrit
    return m
def maille(nom, p, m, col=None):
    d = bpy.data.meshes.new(nom); d.from_pydata(p.v, [], p.f); a = d.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uv = d.uv_layers.new(name='UVMap'); q = 0
    for f in d.polygons:
        for j, i in enumerate(f.loop_indices):
            a.data[i].color = (col or p.c[f.index])[:3] + (p.alpha.get(f.index, (1,) * 32)[j],); uv.data[i].uv = p.uv[q]; q += 1
    d.color_attributes.active_color = a; d.materials.append(m); return d

def construit(collection):
    def objet(*args): d = maille(*args); o = bpy.data.objects.new(d.name, d); collection.objects.link(o); return o
    os = [objet('fontaine-pierre', maconnerie(), mat('pierre', True)), objet('fontaine-eau-bassin', eau_bassin(), mat('eau-bassin', True), hexa('6fa9c4')),
          objet('fontaine-eau-chute', eau_chute(), mat('eau-chute', False), hexa('c4e4ee'))]
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2; e = bpy.data.objects.new(f'eclat-{i}', None); e.empty_display_size = .06
        e.location = (ARRIVEE * math.cos(a), ARRIVEE * math.sin(a), .29); collection.objects.link(e); os.append(e)
    e = bpy.data.objects.new('jet-0', None); e.empty_display_size = .06; e.location = (0, 0, 1.15); collection.objects.link(e); os.append(e)
    return os
