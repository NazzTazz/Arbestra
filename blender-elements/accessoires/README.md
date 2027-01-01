# Accessoires de place

Modèles du ticket 37, décrits par des scripts. `accessoires.blend` (Blender 5.2, textures incluses) en est tiré par `assemble_blend.py`, pour les regarder ou les retoucher : une retouche faite à la main doit être reportée dans les scripts. `exporte.py` écrit les `.glb` dans `apps/world-web/bench/assets/accessoires/`, visibles dans le [banc accessoires](../../apps/world-web/bench/README.md).

| Élément | Largeur | Triangles de près | Triangles de loin | Emplacement |
| --- | --- | ---: | ---: | --- |
| Fontaine | 0,98 case | 1 012 | à faire | ancrage central d'une place 3 × 3 |
| Buisson cube | 0,25 case | 364 à 754 | 14 à 66 | bande de plantation |
| Buisson quart de rond | 0,25 case | 435 à 825 | 44 à 96 | bande de plantation, angle d'une haie |
| Buisson rond | 0,25 case | 420 | 81 | bande de plantation, coins intérieurs |
| Banc | 0,29 case | 108 | le même | ancrage moyen, dossier au bord |
| Puits | 0,48 case | 722 | à faire | ancrage moyen |
| Statue de l'Oracle | 0,43 case | 15 932 | 3 532 | ancrage moyen |
| Bac à fleurs bas, bordure de pierre | 0,25 case | 248 à 276 | 82 à 119 | petit ancrage |
| Bac à fleurs haut, hors-sol en bois | 0,25 case | 260 à 336 | 82 à 119 | petit ancrage |

- Côte à côte, le cube et le quart de rond forment une haie continue aux arêtes arrondies (rayon 0,085, soit 0,034 case).
- **La forme se déduit des voisins**, comme pour les cases de route : seul, bout, droit, angle, T ou croix pour le cube ; seul, bout ou raccordé pour le quart. Seules les arêtes libres sont arrondies, et les faces de contact n'existent pas. La règle est écrite dans `raccorde()` ; le joueur ne choisit que « cube », « quart » ou « rond ».
- **Bacs** (`bacs.py`) : même règle de raccord que les haies, dans une même famille seulement. Seul, un bac est carré ; à la suite, un rectangle de la longueur voulue ; en angle, un angle droit. Le quart de rond fait l'angle arrondi. `bacs.glb` et `bacs-loin.glb` contiennent toutes les formes, posées en essai.
- **Bords de route** : `exporte.py` écrit aussi `apps/world-web/public/accessories/road-<empreinte>.glb.gz`, le seul fichier livré au jeu : les dix formes de haie et de chaque bac, le buisson rond et le banc recentré, de près et `-far`. `allege.py` le réduit (1,5 Mo à 398 Ko) sans retirer un triangle ni toucher aux images : positions sur 16 bits, normales sur 8, gzip. Son nom change avec son contenu : reporter l'adresse dans `road-accessories.ts`, puis relancer `vignettes.py`.
- **Banc et puits** (`mobilier.py`) : le banc regarde vers +x.
- **Statue de l'Oracle** (`statue.py`) : réunit `oracle-statue-LOD0.glb` et `oracle-statue-LOD1.glb` (16 Mo, hors dépôt) en un fichier de 681 Ko livré au jeu, `oracle-statue-<empreinte>.glb.gz` ; reporter l'adresse dans `oracle-statue.ts`. 1 unité = 1 m, 2 m de haut, origine au centre de la base, face vers +z. Deux images WebP de 1024 (couleur, normal map), communes aux deux niveaux. Ombrage lisse : garder les normales du fichier. Le chat (`Chat_LOD0`, `Chat_LOD1`) reste un objet à part. Vue dans le jeu : [de jour](previews/statue-jour.jpg), [de nuit](previews/statue-nuit.jpg).
- De près (`-pres`) : une coque texturée de petites feuilles et des rameaux détourés qui en sortent. De loin : la même texture sur une coque simple.
- Les normales sont celles du volume, pas des rameaux : la touffe s'éclaire d'un bloc. Ne pas les recalculer au chargement.
- `feuillage.py` dessine les deux textures de 512 × 512 (150 Ko en tout), partagées par tous les buissons. Un bruit de Perlin répétable place les touffes claires et les creux sombres.
- Deux matériaux de près : `feuillage` (opaque) et `rameaux` (transparence à seuil, donc sans tri, double face). Un seul de loin.
- Les textures doivent rester en sRGB dans le matériau simple du jeu (`useSRGBBuffers: false` au chargement du glTF), sinon elles sortent presque noires.
- Les deux niveaux ont la même teinte moyenne à 30 unités de distance.
- `essai-jardin.glb`, `essai-jardin-loin.glb` et `essai-haies.glb` sont des essais de composition, pas des modèles du jeu. Le dernier montre toutes les jonctions.
- Couleurs de sommets, linéaires dans le `.glb` : le matériau du jeu les attend en sRGB (ticket 103).
- Eau : matériaux `eau-bassin` et `eau-chute`, texture qui défile le long de V. Les objets vides `eclat-` et `jet-` marquent les départs de gouttes. L'opacité du jet est dans l'alpha des sommets ; pour la pierre et les buissons, cet alpha doit être ignoré.
