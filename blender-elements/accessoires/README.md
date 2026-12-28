# Accessoires de place

Modèles du ticket 37, décrits par des scripts : pas de `.blend` à tenir à jour. `exporte.py` écrit les `.glb` dans `apps/world-web/bench/assets/accessoires/`, visibles dans le [banc accessoires](../../apps/world-web/bench/README.md).

| Élément | Largeur | Triangles de près | Triangles de loin | Emplacement |
| --- | --- | ---: | ---: | --- |
| Fontaine | 0,98 case | 1 012 | à faire | ancrage central d'une place 3 × 3 |
| Buisson cube | 0,25 case | 538 | 10 | bande de plantation |
| Buisson rond | 0,25 case | 420 | 81 | bande de plantation, coins intérieurs |
| Buisson quart de rond | 0,25 case | 450 | 19 | bande de plantation, angle d'une haie |

- Le cube et le quart de rond ont la même largeur et des faces de contact planes : côte à côte, ils forment une haie continue qui peut tourner.
- De près (`-pres`) : une coque texturée de petites feuilles et des rameaux détourés qui en sortent. De loin : la même texture sur une coque simple.
- Les normales sont celles du volume, pas des rameaux : la touffe s'éclaire d'un bloc. Ne pas les recalculer au chargement.
- `feuillage.py` dessine les deux textures de 512 × 512 (150 Ko en tout), partagées par tous les buissons. Un bruit de Perlin répétable place les touffes claires et les creux sombres.
- Deux matériaux de près : `feuillage` (opaque) et `rameaux` (transparence à seuil, donc sans tri, double face). Un seul de loin.
- Les textures doivent rester en sRGB dans le matériau simple du jeu (`useSRGBBuffers: false` au chargement du glTF), sinon elles sortent presque noires.
- Les deux niveaux ont la même teinte moyenne à 30 unités de distance.
- `essai-jardin.glb` (17 404 triangles) et `essai-jardin-loin.glb` (1 652) sont des essais de composition, pas des modèles du jeu.
- Couleurs de sommets, linéaires dans le `.glb` : le matériau du jeu les attend en sRGB (ticket 103).
- Eau : matériaux `eau-bassin` et `eau-chute`, texture qui défile le long de V. Les objets vides `eclat-` et `jet-` marquent les départs de gouttes. L'opacité du jet est dans l'alpha des sommets ; pour la pierre et les buissons, cet alpha doit être ignoré.
