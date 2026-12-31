"""Fabrique accessoires.blend : jardin d'essai, haie avec toutes les jonctions, et chaque forme de buisson à part.

Même lancement que exporte.py. Le fichier est produit par les scripts : une retouche faite à la main dans Blender
sera perdue à la prochaine fabrication, sauf si elle est reportée dans les scripts."""
import math, pathlib, sys
ICI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
import bpy, bacs, buissons, fontaine, mobilier

bpy.ops.wm.read_factory_settings(use_empty=True)
jardin = bpy.context.scene; jardin.name = 'Jardin'
mailles = buissons.mailles()
def pose(collection, nom, x, y, quarts):
    o = bpy.data.objects.new(nom, mailles[nom]); o.location = (x, y, 0); o.rotation_euler.z = quarts * math.pi / 2; collection.objects.link(o)

fontaine.construit(jardin.collection)
mobiliers = bpy.data.scenes.new('Mobilier et bacs'); mailles |= mobilier.mailles() | bacs.mailles()
pose(mobiliers.collection, 'banc', -4, 0, 0); pose(mobiliers.collection, 'puits', -4, 2, 0)
for nom, *place in bacs.essai(): pose(mobiliers.collection, nom + '-pres', *place)
for nom in ('pierre', 'eau-bassin', 'eau-chute', 'mobilier', 'bacs'):          # aperçu dans Blender : couleurs des sommets et eau transparente
    t = bpy.data.materials[nom].node_tree; b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    c = t.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'Col'; t.links.new(c.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .2 if nom.startswith('eau') else .9
    if nom == 'eau-chute':
        m = t.nodes.new('ShaderNodeMath'); m.operation = 'MULTIPLY'; m.inputs[1].default_value = .5
        t.links.new(c.outputs['Alpha'], m.inputs[0]); t.links.new(m.outputs[0], b.inputs['Alpha'])
haies = bpy.data.collections.new('Haies'); jardin.collection.children.link(haies)
for nom, *place in buissons.jardin(): pose(haies, nom + '-pres', *place)
formes = bpy.data.scenes.new('Buissons')
for i, nom in enumerate(n for n in mailles if n.startswith('buisson')): pose(formes.collection, nom, i % 11 - 5, -1.2 * (i // 11), 0)
jonctions = bpy.data.scenes.new('Haies toutes jonctions')
for nom, *place in buissons.labyrinthe(): pose(jonctions.collection, nom + '-pres', *place)

bpy.ops.file.pack_all()
for image in bpy.data.images: image.filepath = '//textures/' + pathlib.Path(image.filepath).name
bpy.ops.wm.save_as_mainfile(filepath=str(ICI / 'accessoires.blend'), compress=True, relative_remap=False)
