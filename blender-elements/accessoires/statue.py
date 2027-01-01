"""Réunit les deux niveaux de la statue de l'Oracle dans le fichier livré au jeu.

blender --background --factory-startup --python blender-elements/accessoires/statue.py -- oracle-statue-LOD0.glb oracle-statue-LOD1.glb

Les deux fichiers portent les mêmes images : elles ne sont écrites qu'une fois, en 1024 x 1024 et en WebP.
Le socle, identique lui aussi, n'est gardé qu'une fois. Ni échelle, ni triangle, ni nom d'objet ne changent :
`Chat_LOD0` et `Chat_LOD1` restent des objets à part. Normales du modèle conservées (ombrage lisse).
"""
import gzip, hashlib, json, pathlib, struct, sys, tempfile
import numpy as np
import OpenImageIO as oiio

ici = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ici))
from allege import lit, valeurs

COTE = 1024
# La normal map supporte moins bien la perte que la couleur.
QUALITES = {'Oracle_couleur': 'webp:90', 'Oracle_normal': 'webp:95'}
# 0,12 mm : des positions arrondies se compressent mieux, et dépassent ±1 (pas de 16 bits normalisés).
PAS = 8192


def image(octets, nom, dossier):
    source = dossier / f'{nom}.png'; source.write_bytes(octets)
    petite = oiio.ImageBufAlgo.resize(oiio.ImageBuf(str(source)), roi=oiio.ROI(0, COTE, 0, COTE, 0, 1, 0, 3))
    points = petite.get_pixels(oiio.FLOAT)
    if nom == 'Oracle_normal':
        # La moyenne de plusieurs normales est trop courte : elle redevient unitaire.
        n = points * 2 - 1; points = n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6) / 2 + .5
    rendue = oiio.ImageBuf(oiio.ImageSpec(COTE, COTE, 3, oiio.UINT8))
    rendue.set_pixels(oiio.ROI(0, COTE, 0, COTE, 0, 1, 0, 3), points.astype(np.float32))
    rendue.specmod().attribute('compression', QUALITES[nom])
    sortie = dossier / f'{nom}.webp'
    assert rendue.write(str(sortie)), rendue.geterror()
    return sortie.read_bytes()


def assemble(fichiers):
    lus = [lit(pathlib.Path(f).read_bytes()) for f in fichiers]
    vues, acces, sortie = [], [], bytearray()

    def range_(brut, pas=None):
        while len(sortie) % 4: sortie.append(0)
        vues.append({'buffer': 0, 'byteOffset': len(sortie), 'byteLength': len(brut), **({'byteStride': pas} if pas else {})})
        sortie.extend(brut); return len(vues) - 1

    def ajoute(tableau, code, genre, **plus):
        pas = tableau.strides[0] if genre == 'VEC3' and code == 5120 else None
        acces.append({'bufferView': range_(tableau.tobytes(), pas), 'componentType': code, 'count': len(tableau), 'type': genre, **plus})
        return len(acces) - 1

    def brut(gltf, donnees, i):
        v = gltf['bufferViews'][gltf['images'][i]['bufferView']]; debut = v.get('byteOffset', 0)
        return donnees[debut:debut + v['byteLength']]

    (premier, donnees), (second, autres) = lus
    for i, im in enumerate(premier['images']):
        assert brut(premier, donnees, i) == brut(second, autres, i), f"{im['name']} diffère entre les deux niveaux"
    assert premier['materials'] == second['materials'], 'matières différentes'

    noeuds, mailles = [], []
    for gltf, octets in lus:
        for noeud in gltf['nodes']:
            if any(n['name'] == noeud['name'] for n in noeuds): continue
            assert set(noeud) == {'mesh', 'name'}, 'un objet porte une transformation'
            primitives = []
            for p in gltf['meshes'][noeud['mesh']]['primitives']:
                lu = lambda nom: np.array(valeurs(gltf, octets, p['attributes'][nom]), np.float64)
                positions = (np.round(lu('POSITION') * PAS) / PAS).astype('<f4')
                # Quatre octets par normale, le dernier vide.
                normales = np.pad(np.round(lu('NORMAL') * 127), ((0, 0), (0, 1))).astype('i1')
                neuf = {'POSITION': ajoute(positions, 5126, 'VEC3', min=positions.min(0).tolist(), max=positions.max(0).tolist()),
                        'NORMAL': ajoute(normales, 5120, 'VEC3', normalized=True)}
                if 'TEXCOORD_0' in p['attributes']:
                    uv = lu('TEXCOORD_0'); assert uv.min() >= 0 and uv.max() <= 1, 'texture répétée'
                    neuf['TEXCOORD_0'] = ajoute(np.round(uv * 65535).astype('<u2'), 5123, 'VEC2', normalized=True)
                indices = np.array(valeurs(gltf, octets, p['indices']), '<u2').ravel()
                primitives.append({'attributes': neuf, 'indices': ajoute(indices, 5123, 'SCALAR'), 'material': p['material']})
            mailles.append({'name': noeud['name'], 'primitives': primitives})
            noeuds.append({'name': noeud['name'], 'mesh': len(mailles) - 1})

    with tempfile.TemporaryDirectory() as dossier:
        images = [{'name': im['name'], 'mimeType': 'image/webp', 'bufferView': range_(image(brut(premier, donnees, i), im['name'], pathlib.Path(dossier)))}
                  for i, im in enumerate(premier['images'])]
    while len(sortie) % 4: sortie.append(0)
    extensions = ['EXT_texture_webp', 'KHR_mesh_quantization']
    gltf = {'asset': {'version': '2.0', 'generator': 'arbestra statue.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(noeuds)))}],
            'nodes': noeuds, 'meshes': mailles, 'materials': premier['materials'], 'images': images, 'samplers': premier['samplers'],
            'textures': [{'sampler': t['sampler'], 'extensions': {'EXT_texture_webp': {'source': t['source']}}} for t in premier['textures']],
            'accessors': acces, 'bufferViews': vues, 'buffers': [{'byteLength': len(sortie)}],
            'extensionsUsed': extensions, 'extensionsRequired': extensions}
    texte = json.dumps(gltf, separators=(',', ':')).encode(); texte += b' ' * (-len(texte) % 4)
    return (struct.pack('<III', 0x46546C67, 2, 28 + len(texte) + len(sortie)) + struct.pack('<II', len(texte), 0x4E4F534A) + texte
            + struct.pack('<II', len(sortie), 0x004E4942) + bytes(sortie))


if __name__ == '__main__':
    fichier = assemble(sys.argv[sys.argv.index('--') + 1:])
    dossier = ici.parents[1] / 'apps/world-web/public/accessories'
    for ancien in dossier.glob('oracle-statue-*.glb.gz'): ancien.unlink()
    chemin = dossier / f'oracle-statue-{hashlib.sha256(fichier).hexdigest()[:16]}.glb.gz'
    chemin.write_bytes(gzip.compress(fichier, 9, mtime=0))
    print('STATUE', chemin.name, len(fichier), chemin.stat().st_size)
