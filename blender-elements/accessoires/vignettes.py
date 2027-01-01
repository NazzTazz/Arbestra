"""Rend les vignettes des accessoires de bord de route (384 x 240, fond transparent) depuis le fichier livré au jeu.

blender --background --python blender-elements/accessoires/vignettes.py
"""
import bpy, gzip, pathlib, tempfile
from mathutils import Vector
racine = pathlib.Path(__file__).resolve().parents[2] / "apps/world-web/public"
bpy.ops.wm.read_factory_settings(use_empty=True)
livre=pathlib.Path(tempfile.mkdtemp())/'road.glb'; livre.write_bytes(gzip.decompress(next((racine/'accessories').glob('road-*.glb.gz')).read_bytes()))
bpy.ops.import_scene.gltf(filepath=str(livre))
sc=bpy.context.scene
sc.render.engine='BLENDER_EEVEE'; sc.render.film_transparent=True; sc.view_settings.view_transform='Standard'
sc.render.resolution_x, sc.render.resolution_y=384,240
for m in bpy.data.materials:
    t=m.node_tree; b=next(n for n in t.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Specular IOR Level'].default_value=0; b.inputs['Roughness'].default_value=1
s=bpy.data.objects.new('s',bpy.data.lights.new('s','SUN')); s.data.energy=3.2; s.rotation_euler=(.7,.25,.9); s.data.color=(1,.93,.82); sc.collection.objects.link(s)
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.75,.85,.95,1); w.node_tree.nodes['Background'].inputs[1].default_value=.75
c=bpy.data.objects.new('c',bpy.data.cameras.new('c')); sc.collection.objects.link(c); sc.camera=c; c.data.type='ORTHO'
for code, nom in {'bush-cube': 'hedge-cube-seul', 'bush-quarter': 'hedge-quart-seul', 'bush-round': 'bush-round', 'planter-low': 'planter-low-cube-seul',
                  'planter-low-quarter': 'planter-low-quart-seul', 'planter-high': 'planter-high-cube-seul', 'planter-high-quarter': 'planter-high-quart-seul', 'bench': 'bench'}.items():
    for o in bpy.data.objects:
        if o.type=='MESH': o.hide_render = o.name!=nom
    o=bpy.data.objects[nom]
    zs=[(o.matrix_world@Vector(v)).z for v in o.bound_box]; milieu=Vector((0,0,(min(zs)+max(zs))/2))
    d=Vector((1,-1.25,.85)).normalized(); c.location=milieu+d*6; c.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); c.data.ortho_scale={'bench':1.14}.get(code,1.55)
    sc.render.filepath=str(racine/'thumbnails'/f'{code}.png'); bpy.ops.render.render(write_still=True)
# La fontaine et le puits ne vont que sur une place : leurs modeles sont encore ceux du banc. La statue est celle du jeu.
banc = pathlib.Path(__file__).resolve().parents[2] / "apps/world-web/bench/assets/accessoires"
statue=livre.with_name('statue.glb'); statue.write_bytes(gzip.decompress(next((racine/'accessories').glob('oracle-statue-*.glb.gz')).read_bytes()))
for code, fichier in (('fountain', banc/'fontaine.glb'), ('well', banc/'puits.glb'), ('oracle_statue', statue)):
    for o in bpy.data.objects:
        if o.type=='MESH': o.hide_render=True
    avant=set(bpy.data.objects); connus=set(bpy.data.materials)
    bpy.ops.import_scene.gltf(filepath=str(fichier))
    for m in set(bpy.data.materials)-connus:
        b=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Specular IOR Level'].default_value=0; b.inputs['Roughness'].default_value=1
    pieces=[o for o in set(bpy.data.objects)-avant if o.type=='MESH' and not o.name.endswith('_LOD1')]
    for o in set(bpy.data.objects)-avant: o.hide_render=o not in pieces
    print('PIECES', code, [o.name for o in pieces])
    # Cadre calculé sur les sommets vus par la caméra : rien ne dépasse, même en hauteur.
    d=Vector((1,-1.25,.85)).normalized(); q=(-d).to_track_quat('-Z','Y'); points=[q.inverted()@(o.matrix_world@v.co) for o in pieces for v in o.data.vertices]
    (x0,x1),(y0,y1)=[(min(p[a] for p in points),max(p[a] for p in points)) for a in (0,1)]
    c.location=q@Vector(((x0+x1)/2,(y0+y1)/2,0))+d*9; c.rotation_euler=q.to_euler(); c.data.ortho_scale=max(x1-x0,(y1-y0)*384/240)*1.06
    sc.render.filepath=str(racine/'thumbnails'/f'{code}.png'); bpy.ops.render.render(write_still=True)
