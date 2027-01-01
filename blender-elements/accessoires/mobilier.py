"""Petit banc et puits (Blender 5.2). 1 unité = 1 m, une case = 2,5 m. Tout est en couleurs de sommets.

Les deux tiennent sur un ancrage moyen (une demi-case). Le banc regarde vers +x, le dossier au bord
de l'ancrage : il s'adosse à une haie, et la place de s'asseoir reste devant lui."""
import math, random
from mathutils import Vector
from fontaine import Piece, ROND, hexa, maille, mat, pierre
BOIS, TUILE = ['9a6b42', 'a5764b', '8d6039', 'ab7d52'], ['a4553c', 'b0614a', '974a34', 'a95b42']
ECHELLE_BANC = .65
rnd = random.Random(5); teinte = lambda liste, k=1.0: hexa(rnd.choice(liste), k * rnd.uniform(.95, 1.05))

def planche(p, centre, u, v, w, col):
    """Bloc orienté : u, v et w sont ses demi-axes, en trièdre direct."""
    c, u, v, w = map(Vector, (centre, u, v, w)); p.bloc([tuple(c + u * i + v * j + w * k) for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)], col)

def banc():
    p = Piece(); dos = Vector((-.17, 0, 1)).normalized(); face = Vector((dos.z, 0, -dos.x))   # dossier légèrement penché
    for y in (-.38, .38):
        p.boite((-.345, y, .13), (.30, .11, .26), 0, pierre(.88))
        planche(p, Vector((-.505, y, .26)) + dos * .19, face * .02, (0, .035, 0), dos * .21, teinte(BOIS, .72))
    for i in range(3): p.boite((-.45 + i * .115, 0, .285), (.105, 1.12, .05), 0, teinte(BOIS, 1.0 + .04 * i))
    for h in (.17, .32): planche(p, Vector((-.475, 0, .26)) + dos * h, face * .018, (0, .56, 0), dos * .058, teinte(BOIS, 1.02))
    # À la taille des villageois (0,69 de haut, jambes de 0,2) : deux s'y assoient. Le dossier reste au bord de l'ancrage.
    bord = min(x for x, _, _ in p.v); p.v = [(bord + (x - bord) * ECHELLE_BANC, y * ECHELLE_BANC, z * ECHELLE_BANC) for x, y, z in p.v]
    return p

def puits():
    p = Piece(); ombres = [.80, .95, .84, .94, .78, 1.0, 1.08, .62]
    p.tour([(.575, 0), (.575, .06), (.50, .06), (.50, .20), (.50, .34), (.565, .34), (.565, .43), (.385, .43), (.385, .14)], 14, ROND, lambda j, k: pierre(ombres[j]))
    p.tour([(.385, .14), (0, .14)], 14, ROND, lambda j, k: hexa('3d6470', .75))
    for y in (-.475, .475): p.boite((0, y, .80), (.075, .075, .76), 0, teinte(BOIS, .8))
    # Le treuil, sa manivelle, la corde et le seau.
    def rouleau(r, y0, y1, z, n, col):
        a = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]
        for k in range(n):
            (x0, h0), (x1, h1) = a[k], a[(k + 1) % n]; p.face([(x0, y1, z + h0), (x1, y1, z + h1), (x1, y0, z + h1), (x0, y0, z + h0)], col)
    rouleau(.055, -.44, .44, .93, 6, teinte(BOIS, .92)); rouleau(.068, -.09, .09, .93, 6, hexa('d9c79a'))
    p.boite((0, .535, .93), (.03, .05, .03), 0, hexa('5d5f63')); p.boite((0, .56, .86), (.03, .022, .17), 0, hexa('5d5f63'))
    p.boite((.06, 0, .79), (.018, .018, .26), 0, hexa('d9c79a'))
    seau = [(.075, .50), (.10, .68), (.08, .68), (.07, .60), (0, .60)]
    avant = len(p.v); p.tour(seau, 8, ROND, lambda j, k: teinte(BOIS, (.82, 1.05, .6, .5)[j])); p.tour([(0, .50), (.075, .50)], 8, ROND, lambda j, k: teinte(BOIS, .5))
    p.v[avant:] = [(x + .06, y, z) for x, y, z in p.v[avant:]]
    # Le toit : trois rangs de tuiles de bois qui se recouvrent, sur chaque pente.
    for cote in (-1, 1):
        pente = Vector((cote * .40, 0, -.27)); L = pente.length; pente.normalize(); dehors = Vector((cote * .27, 0, .40)).normalized(); axe = dehors.cross(pente)
        for rang in range(3):
            for i in range(4):
                c = Vector((0, 0, 1.46)) + pente * (L * (rang + .5) / 3) + dehors * (.012 * (rang % 2)) + Vector((0, -.4275 + .285 * i, 0))
                planche(p, c, pente * (L / 6 + .012), axe * .1395, dehors * .018, teinte(TUILE, .88 + .08 * rang))
    p.boite((0, 0, 1.475), (.09, 1.17, .05), 0, teinte(BOIS, .75))
    for y in (-.475, .475):                                # pignons
        for s in (1, -1):
            t = [(-.31, y + s * .02, 1.215), (.31, y + s * .02, 1.215), (0, y + s * .02, 1.43)]; p.face(t if s < 0 else t[::-1], teinte(BOIS, .9))
        p.boite((0, y, 1.20), (.62, .05, .05), 0, teinte(BOIS, .8))
    return p

def mailles():
    m = mat('mobilier', True); return {nom: maille(nom, f(), m) for nom, f in (('banc', banc), ('puits', puits))}
