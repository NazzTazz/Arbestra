"""Allège un fichier GLB exporté par Blender, sans retirer un triangle ni changer une image.

python blender-elements/accessoires/allege.py entree.glb dossier

Positions sur 16 bits et normales sur 8 (KHR_mesh_quantization), coordonnées de texture des seules
matières qui ont une image, puis gzip : le jeu le décompresse (scene/road-accessories.ts). Les
positions tiennent dans ±1 : elles restent en mètres, sans échelle à rendre. Écrit
`<nom>-<empreinte>.glb.gz` dans le dossier et rend son chemin.
"""
import gzip, hashlib, json, pathlib, struct, sys

TYPES = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
TAILLES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def lit(octets):
    n = struct.unpack('<I', octets[12:16])[0]
    return json.loads(octets[20:20 + n]), octets[20 + n + 8:]

def valeurs(gltf, donnees, i):
    a = gltf['accessors'][i]; v = gltf['bufferViews'][a['bufferView']]; lettre, taille = TYPES[a['componentType']]
    n = TAILLES[a['type']]; pas = v.get('byteStride', n * taille); debut = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [struct.unpack_from(f'<{n}{lettre}', donnees, debut + k * pas) for k in range(a['count'])]

def allege(octets):
    gltf, donnees = lit(octets)
    vues, acces, sortie = [], [], bytearray()
    def range_(brut, pas=None):
        while len(sortie) % 4: sortie.append(0)
        vues.append({'buffer': 0, 'byteOffset': len(sortie), 'byteLength': len(brut), **({'byteStride': pas} if pas else {})})
        sortie.extend(brut); return len(vues) - 1
    def ajoute(lignes, lettre, code, genre, pas=None, **plus):
        format_ = f'<{TAILLES[genre]}{lettre}'; vide = b'\0' * ((pas or struct.calcsize(format_)) - struct.calcsize(format_))
        vue = range_(b''.join(struct.pack(format_, *l) + vide for l in lignes), pas)
        acces.append({'bufferView': vue, 'componentType': code, 'count': len(lignes), 'type': genre, **plus}); return len(acces) - 1
    for image in gltf.get('images', []):
        v = gltf['bufferViews'][image['bufferView']]; debut = v.get('byteOffset', 0)
        image['bufferView'] = range_(donnees[debut:debut + v['byteLength']])
    for maille in gltf['meshes']:
        for p in maille['primitives']:
            a = p['attributes']; lu = lambda nom: valeurs(gltf, donnees, a[nom])
            matiere = gltf['materials'][p['material']].get('pbrMetallicRoughness', {})
            positions = [tuple(round(c * 32767) for c in l) for l in lu('POSITION')]
            assert max(abs(c) for l in positions for c in l) <= 32767, 'une position dépasse un mètre'
            neuf = {'POSITION': ajoute(positions, 'h', 5122, 'VEC3', 8, normalized=True,
                                       min=[min(c) for c in zip(*positions)], max=[max(c) for c in zip(*positions)]),
                    'NORMAL': ajoute([tuple(round(c * 127) for c in l) for l in lu('NORMAL')], 'b', 5120, 'VEC3', 4, normalized=True),
                    'COLOR_0': ajoute(lu('COLOR_0'), 'H', 5123, 'VEC4', normalized=True)}
            if 'baseColorTexture' in matiere: neuf['TEXCOORD_0'] = ajoute(lu('TEXCOORD_0'), 'f', 5126, 'VEC2')
            p['attributes'], p['indices'] = neuf, ajoute(valeurs(gltf, donnees, p['indices']), 'H', 5123, 'SCALAR')
    while len(sortie) % 4: sortie.append(0)
    gltf |= {'accessors': acces, 'bufferViews': vues, 'buffers': [{'byteLength': len(sortie)}]}
    for cle in ('extensionsUsed', 'extensionsRequired'): gltf[cle] = sorted({*gltf.get(cle, []), 'KHR_mesh_quantization'})
    texte = json.dumps(gltf, separators=(',', ':')).encode(); texte += b' ' * (-len(texte) % 4)
    return (struct.pack('<III', 0x46546C67, 2, 28 + len(texte) + len(sortie)) + struct.pack('<II', len(texte), 0x4E4F534A) + texte
            + struct.pack('<II', len(sortie), 0x004E4942) + bytes(sortie))

def ecrit(entree, dossier):
    entree, leger = pathlib.Path(entree), allege(pathlib.Path(entree).read_bytes())
    chemin = pathlib.Path(dossier) / f"{entree.stem.split('-')[0]}-{hashlib.sha256(leger).hexdigest()[:16]}.glb.gz"
    chemin.write_bytes(gzip.compress(leger, 9, mtime=0)); return chemin

if __name__ == '__main__': print(ecrit(*sys.argv[1:]))
