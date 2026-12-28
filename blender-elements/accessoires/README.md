# Accessoires de place

Modèles du ticket 37, décrits par des scripts : pas de `.blend` à tenir à jour. `exporte.py` écrit les `.glb` dans `apps/world-web/bench/assets/accessoires/`, visibles dans le [banc accessoires](../../apps/world-web/bench/README.md).

| Élément | Largeur | Triangles de près | Triangles de loin | Emplacement |
| --- | --- | ---: | ---: | --- |
| Fontaine | 0,98 case | 1 012 | à faire | ancrage central d'une place 3 × 3 |
| Buisson cube | 0,25 case | 658 | 90 | pourtour |
| Buisson rond | 0,25 case | 520 | 156 | pourtour |
| Buisson quart de rond | 0,25 case | 528 | 91 | pourtour, angle d'une haie |

- Le cube et le quart de rond ont la même largeur et des faces de contact planes : côte à côte, ils forment une haie continue qui peut tourner.
- De près (`-pres`), les buissons suivent la recette des fanes du kit V8 : un cœur sombre et de petites feuilles de deux triangles, simple face, sombres à la base et claires à la pointe. Les feuilles dépassent la largeur nominale d'environ 0,04 case de chaque côté : l'emprise reste de 0,25 case.
- Les deux niveaux ont la même teinte moyenne à 30 unités de distance.
- Dans une haie, les feuilles des faces accolées sont cachées : elles peuvent être retirées quand le jeu assemblera la haie.
- `essai-jardin.glb` (20 996 triangles) et `essai-jardin-loin.glb` (4 160) sont des essais de composition, pas des modèles du jeu.
- Couleurs de sommets, linéaires dans le `.glb` : le matériau du jeu les attend en sRGB (ticket 103).
- Eau : matériaux `eau-bassin` et `eau-chute`, texture qui défile le long de V. Les objets vides `eclat-` et `jet-` marquent les départs de gouttes. L'opacité du jet est dans l'alpha des sommets ; pour la pierre et les buissons, cet alpha doit être ignoré.
