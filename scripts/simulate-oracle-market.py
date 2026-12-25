"""Simulation du marché de l'Oracle (docs/SPEC-EQUILIBRAGE-ECONOMIQUE-2026-12-24.md, §5.2).

    python scripts/simulate-oracle-market.py verif | regles | taille | robustesse | retour

Bibliothèque standard seulement, moins d'une minute par série. Les villages sont le relevé
anonyme du §1.1 : remplacer ALPHA par un relevé récent avant la livraison.

Les comportements sont des hypothèses : le résultat sert à comparer des règles, pas à prédire un prix.
"""
import random
import sys
from statistics import mean, median

# (carottes en stock et dans les parcelles, parcelles, habitants)
ALPHA = [
    (4359924, 524, 645), (4039924, 602, 2282), (1026842, 263, 167), (757852, 217, 602),
    (467366, 90, 642), (16262, 19, 57), (3666, 2, 20), (1250, 2, 40),
]
VALEUR = {'bois': 1.0, 'pierre': 1.0, 'oeuvre': 1.5, 'taillee': 1.5, 'carotte': 0.25}
MATIERES = ('bois', 'pierre', 'oeuvre', 'taillee')
COMMISSION, TARIF_GUICHET = 0.9, 0.7
CAROTTES_PAR_PARCELLE_HEURE, REPAS_PAR_JOUR = 6, 9
COUPE_PAR_JOUR = 9600  # un habitant : 10 par minute, 16 h par jour (10 h de travail pour 5 h de repos), hors trajet
# Achats successifs d'un débutant qui n'a que du bois, une fois le marché ouvert.
PROJETS = [('univ. 1', 'pierre', 300), ('maison 2', 'oeuvre', 300), ('univ. 2', 'pierre', 600), ('univ. 3', 'pierre', 1200)]


class Marche:
    def __init__(s, cible=20000, plafond=4, retour=0.10, guichet=0, avance=1, limite=None, propres=False):
        s.T = {k: cible / v for k, v in VALEUR.items()}
        s.plafond, s.retour, s.guichet, s.avance, s.limite, s.propres = plafond, retour, guichet, avance, limite, propres
        s.reserves, s.solde, s.vendu = {}, {}, {}

    def res(s, v):
        """réserves communes, ou propres à chaque village"""
        return s.reserves.setdefault(v if s.propres else 0, dict(s.T))

    def heure(s):
        for R in s.reserves.values():
            for k in R:
                R[k] += (s.T[k] - R[k]) * s.retour / 24
        for v in s.solde:
            s.solde[v] = min(s.guichet * s.avance, s.solde[v] + s.guichet / 24)

    def solde_de(s, v):
        return s.solde.setdefault(v, s.guichet * s.avance)

    def marginal(s, v, a, b):
        """valeur reçue pour 1 de valeur offerte au marché commun, commission comprise ; 0 si l'Oracle refuse"""
        R = s.res(v)
        if R[a] >= s.plafond * s.T[a] - 1:
            return 0
        return R[b] / R[a] * COMMISSION * VALEUR[b] / VALEUR[a]

    def commun(s, v, a, b, q):
        R = s.res(v)
        q = min(q, max(0, s.plafond * s.T[a] - R[a]))
        if a == 'carotte' and s.limite is not None:
            q = min(q, s.limite - s.vendu.get(v, 0))
        if q <= 0:
            return 0, 0
        r = R[b] * q * COMMISSION / (R[a] + q * COMMISSION)
        R[a] += q
        R[b] -= r
        if a == 'carotte':
            s.vendu[v] = s.vendu.get(v, 0) + q
        return q, r

    def echange(s, v, a, b, q):
        """au mieux pour le village : marché commun tant qu'il bat le guichet, puis guichet, puis marché commun"""
        pris = recu = 0.0
        pas = max(1.0, q / 20)
        while q - pris > 1e-9:
            n = min(pas, q - pris)
            solde = s.solde_de(v)
            if solde > 1e-9 and s.marginal(v, a, b) < TARIF_GUICHET:
                n = min(n, solde / VALEUR[a])
                r = n * VALEUR[a] * TARIF_GUICHET / VALEUR[b]
                s.solde[v] -= n * VALEUR[a]
            else:
                n, r = s.commun(v, a, b, n)
                if n <= 0:
                    break
            pris += n
            recu += r
        return pris, recu


class Monde:
    """calme : les gros villages ne vendent rien. carottes : tous vendent leurs carottes. suivent : les cinq plus
    gros y ajoutent des bûcherons qui coupent ou extraient ce qui se vend bien. inondent : ces bûcherons vendent
    du bois à n'importe quel prix."""

    def __init__(s, marche, comportement, bucherons=1, tirage=1, patience=0.0):
        s.M, s.c, s.patience = marche, comportement, patience
        s.travail = COUPE_PAR_JOUR * bucherons / 24
        s.hasard = random.Random(tirage)
        s.stock = [v[0] for v in ALPHA]
        s.gain = [[] for _ in ALPHA]

    def jour(s):
        s.M.vendu = {}
        for g in s.gain:
            g.append(0.0)

    def heure(s):
        s.M.heure()
        ordre = list(range(len(ALPHA)))
        s.hasard.shuffle(ordre)
        for i in ordre:
            _, parcelles, habitants = ALPHA[i]
            s.stock[i] = max(0, s.stock[i] + parcelles * CAROTTES_PAR_PARCELLE_HEURE - habitants * REPAS_PAR_JOUR / 24)
            if s.c == 'calme':
                continue
            s.carottes(i, habitants * REPAS_PAR_JOUR * 7)
            if i < 5 and s.c == 'inondent':
                b = max(('pierre', 'oeuvre', 'taillee'), key=lambda b: s.M.marginal(i, 'bois', b))
                s.gain[i][-1] += s.M.echange(i, 'bois', b, s.travail)[1] * VALEUR[b]
            if i < 5 and s.c == 'suivent':
                s.suit_les_prix(i)

    def carottes(s, i, garde):
        for _ in range(12):
            dispo = s.stock[i] - garde
            if dispo < 1:
                return
            b = max(MATIERES, key=lambda b: s.M.marginal(i, 'carotte', b))
            q = 5000
            if s.M.marginal(i, 'carotte', b) < s.patience:
                q = s.M.solde_de(i) / VALEUR['carotte']
            n, r = s.M.echange(i, 'carotte', b, min(dispo, q)) if q >= 1 else (0, 0)
            if n < 1:
                return
            s.stock[i] -= n
            s.gain[i][-1] += r * VALEUR[b]

    def suit_les_prix(s, i):
        reste = s.travail
        for _ in range(8):
            a, b = max(((a, b) for a in ('bois', 'pierre') for b in MATIERES if a != b), key=lambda x: s.M.marginal(i, *x))
            if s.M.marginal(i, a, b) < TARIF_GUICHET or reste < 1:
                return
            n, r = s.M.commun(i, a, b, reste / 8 if reste > 8 else reste)
            reste -= n
            s.gain[i][-1] += r * VALEUR[b]


def ligne(nom, comportement, autres=0, tous_les=1, bucherons=1, tirage=1, patience=0.0, avant=10, duree=60, **regle):
    M = Marche(**regle)
    W = Monde(M, comportement, bucherons, tirage, patience)
    faits, k, eu, etat = {}, 0, 0.0, None
    for j in range(avant + duree):
        W.jour()
        for h in range(24):
            W.heure()
            if h != 20 or j < avant:
                continue
            for d in range(autres):
                M.echange(f'autre{d}', 'bois', 'pierre', 300)
            while (j - avant) % tous_les == 0 and k < len(PROJETS):
                projet, b, q = PROJETS[k]
                n, r = M.echange('debutant', 'bois', b, max(1, (q - eu) * VALEUR[b] / 0.6))
                eu += r
                if n < 1e-6 or eu < q - 0.5:
                    break
                faits[projet] = j - avant + 1
                k, eu = k + 1, 0.0
        if j == 39:
            etat = {x: M.res(0)[x] / M.T[x] for x in VALEUR}
    jours = ' '.join(f"{faits.get(p[0], '>%d' % duree):>8}" for p in PROJETS)
    print(f"{nom:44s}| {jours} | {max(g[0] for g in W.gain):7.0f} {mean(sum(g[29:60]) / 31 for g in W.gain):7.0f} | "
          + ' '.join(f"{etat[x] * 100:7.0f}" for x in VALEUR))


def entete(titre):
    print(f"\n{titre}\n{'':44s}| " + ' '.join(f"{p[0]:>8}" for p in PROJETS) + f" | {'max j1':>7} {'moy/j':>7} | "
          + ' '.join(f"{x:>7}" for x in VALEUR) + '   (réserves au jour 40, % de la cible)')


GUICHET = dict(guichet=400, avance=3)


def regles():
    for c, t in (('calme', 'Gros villages absents'), ('carottes', 'Tous vendent leurs carottes'),
                 ('suivent', 'Carottes + un bûcheron par gros village, qui suit les prix'),
                 ('inondent', 'Carottes + un bûcheron par gros village, à n’importe quel prix')):
        entete(t)
        for nom, r in (('réserves communes seules', {}), ('+ limite de 1 000 carottes par jour', dict(limite=1000)),
                       ('réserves communes x4', dict(cible=80000)), ('réserves propres à chaque village, 8 000', dict(propres=True, cible=8000)),
                       ('+ guichet 400, 3 jours', GUICHET)):
            ligne(nom, c, **r)


def taille():
    entete('Pire cas, joueur quotidien')
    for g in (0, 100, 200, 300, 400, 600, 800):
        for a in (1, 3):
            ligne(f'guichet {g}, {a} j d’avance', 'inondent', guichet=g, avance=a)
    entete('Pire cas, joueur présent un jour sur trois')
    for a in (1, 3):
        ligne(f'guichet 400, {a} j d’avance', 'inondent', tous_les=3, guichet=400, avance=a)


def robustesse():
    entete('Guichet 400, 3 jours')
    for t in range(1, 6):
        ligne(f'pire cas, tirage {t}', 'inondent', tirage=t, **GUICHET)
    ligne('pire cas, 100 autres débutants', 'inondent', autres=100, **GUICHET)
    ligne('pire cas, 10 bûcherons par gros village', 'inondent', bucherons=10, **GUICHET)
    ligne('prix suivis, 10 bûcherons par gros village', 'suivent', bucherons=10, **GUICHET)
    ligne('vendeurs patients, au-dessus de 50 %', 'carottes', patience=0.5, **GUICHET)
    ligne('gros absents, 100 autres débutants', 'calme', autres=100, **GUICHET)
    entete('Sans guichet')
    ligne('gros absents, 100 autres débutants', 'calme', autres=100)
    ligne('prix suivis, 100 autres débutants', 'suivent', autres=100)


def retour():
    for taux in (0.10, 0.25):
        M = Marche(retour=taux, **GUICHET)
        W = Monde(M, 'carottes')
        for _ in range(30):
            W.jour()
            for _ in range(24):
                W.heure()
        prix = lambda: M.res(0)['bois'] / M.res(0)['carotte'] / VALEUR['carotte']
        depart, vus = prix(), {}
        for j in range(1, 90):
            for _ in range(24):
                M.heure()
            for seuil in (0.5, 0.8):
                if prix() >= seuil:
                    vus.setdefault(seuil, j)
        print(f'caravanes {taux:.0%} par jour : carotte à {depart:.0%} du départ après 30 j de ventes ; sans vente, 50 % en {vus.get(0.5)} j, 80 % en {vus.get(0.8)} j')
    for c in ('carottes', 'suivent', 'inondent'):
        M = Marche(guichet=400)
        W = Monde(M, c)
        gains = []
        for j in range(40):
            W.jour()
            for _ in range(24):
                W.heure()
            if j >= 10:
                a, b = max(((a, b) for a in VALEUR for b in VALEUR if a != b), key=lambda x: M.marginal('x', x[1], x[0]))
                n, r = M.echange('x', a, b, 400 / VALEUR[a])
                gains.append((M.commun('x', b, a, r)[1] - n) * VALEUR[a])
        print(f'{c} : acheter au guichet et revendre au marché rapporte {median(gains):.0f} par jour (médiane), {max(gains):.0f} au plus')


def verif():
    hasard = random.Random(7)
    for _ in range(20000):
        M = Marche()
        a, b = hasard.sample(list(VALEUR), 2)
        R = M.res(0)
        for k in R:
            R[k] = float(hasard.randint(500, int(3 * M.T[k])))
        q = min(hasard.randint(1, 5000), int(4 * M.T[a] - R[a]))
        attendu = int(R[b]) * q * 90 // (int(R[a]) * 100 + q * 90)
        assert -1e-6 <= M.commun('x', a, b, q)[1] - attendu < 1 + 1e-6, 'écart avec la formule entière du §5.1'
    M, joueurs = Marche(**GUICHET), {k: 1e6 for k in VALEUR}
    M.res(0)
    total = lambda: sum((joueurs[k] + M.res(0)[k]) * VALEUR[k] for k in VALEUR)
    depart, caravanes, guichet, par_village = total(), 0.0, 0.0, {}
    for h in range(24 * 30):
        avant = total()
        M.heure()
        caravanes += total() - avant
        for v in range(10):
            a, b = hasard.sample(list(VALEUR), 2)
            solde = M.solde_de(v)
            n, r = M.echange(v, a, b, hasard.randint(1, 3000))
            joueurs[a] -= n
            joueurs[b] += r
            guichet += solde - M.solde[v]
            par_village[v] = par_village.get(v, 0) + solde - M.solde[v]
            assert par_village[v] <= 1200 + 400 * (h + 1) / 24 + 1e-6, 'guichet dépassé'
    assert abs(total() - depart - caravanes + (1 - TARIF_GUICHET) * guichet) < 1e-3, 'matière inexpliquée'
    print('formule du §5.1, conservation et borne du guichet : conformes')


if __name__ == '__main__':
    series = dict(verif=verif, regles=regles, taille=taille, robustesse=robustesse, retour=retour)
    if len(sys.argv) != 2 or sys.argv[1] not in series:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding='utf-8')
    series[sys.argv[1]]()
