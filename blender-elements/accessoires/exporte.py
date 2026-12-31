"""Exporte la fontaine, les buissons, le mobilier, les bacs à fleurs et des essais vers le banc accessoires.

Dans Blender 5.2 : blender --background --python blender-elements/accessoires/exporte.py
Sans Blender installé : pip install bpy==5.2.6, puis python blender-elements/accessoires/exporte.py
"""
import hashlib, math, pathlib, sys
ICI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
import bpy, bacs, buissons, fontaine, mobilier
from mathutils import Matrix
SORTIE = ICI.parents[1] / 'apps/world-web/bench/assets/accessoires'

JEU = ICI.parents[1] / 'apps/world-web/public/accessories'

def sort(nom, objets, dossier=SORTIE):
    for o in bpy.context.scene.objects: o.select_set(o in objets)
    bpy.ops.export_scene.gltf(filepath=str(dossier / f'{nom}.glb'), export_format='GLB', use_selection=True, export_yup=True,
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_texcoords=True, export_animations=False)

bpy.ops.wm.read_factory_settings(use_empty=True)
mailles = buissons.mailles() | mobilier.mailles() | bacs.mailles()
def pose(nom, x, y, quarts):
    o = bpy.data.objects.new(nom, mailles[nom]); o.location = (x, y, 0); o.rotation_euler.z = quarts * math.pi / 2
    bpy.context.collection.objects.link(o); return o
for nom, forme in (('cube', 'cube-seul'), ('quart', 'quart-seul'), ('rond', 'rond')):
    for niveau in ('', '-pres'): sort(f'buisson-{nom}{niveau}', [pose(f'buisson-{forme}{niveau}', 0, 0, 0)])
for nom in ('banc', 'puits'): sort(nom, [pose(nom, 0, 0, 0)])
for niveau, fichier in (('-pres', 'bacs'), ('', 'bacs-loin')): sort(fichier, [pose(nom + niveau, *place) for nom, *place in bacs.essai()])
sort('essai-haies', [pose(nom + '-pres', *place) for nom, *place in buissons.labyrinthe()])
centre = fontaine.construit(bpy.context.collection)
sort('fontaine', centre)
sort('essai-jardin', [pose(nom + '-pres', *place) for nom, *place in buissons.jardin()] + centre)
sort('essai-jardin-loin', [pose(*place) for place in buissons.jardin()] + centre)

# Bords de route : un seul fichier pour le jeu, un objet par accessoire et par niveau (`<code>` de près,
# `<code>-far` de loin), à l'origine. Le banc y est centré sur son coin de case.
route = []
for code, nom, niveau in (('bush-cube', 'buisson-cube-seul', '-pres'), ('bush-round', 'buisson-rond', '-pres'),
                          ('planter-low', 'bac-bas-cube-seul', '-pres'), ('planter-high', 'bac-haut-cube-seul', '-pres'), ('bench', 'banc', '')):
    for suffixe, maille in ((('', nom + niveau), ('-far', nom)) if niveau else (('', nom),)):
        m = mailles[maille].copy(); m.name = code + suffixe
        if code == 'bench':
            xs = [v.co.x for v in m.vertices]; m.transform(Matrix.Translation((-(min(xs) + max(xs)) / 2, 0, 0)))
        o = bpy.data.objects.new(code + suffixe, m); bpy.context.collection.objects.link(o); route.append(o)
JEU.mkdir(exist_ok=True)
for ancien in JEU.glob('road-*.glb'): ancien.unlink()
sort('road', route, JEU)
fichier = JEU / 'road.glb'
fichier.rename(JEU / f'road-{hashlib.sha256(fichier.read_bytes()).hexdigest()[:16]}.glb')
for nom, m in mailles.items(): print(nom, sum(len(f.vertices) - 2 for f in m.polygons), 'triangles')
