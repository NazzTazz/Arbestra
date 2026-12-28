# Accessoires de place

Modèles du ticket 37, décrits par des scripts : pas de `.blend` à tenir à jour. `exporte.py` écrit les `.glb` dans `apps/world-web/bench/assets/accessoires/`, visibles dans le [banc accessoires](../../apps/world-web/bench/README.md).

| Élément | Largeur | Triangles | Emplacement |
| --- | --- | --- | --- |
| Fontaine | 0,98 case | 1 012 | ancrage central d'une place 3 × 3 |
| Buisson cube | 0,25 case | 90 | pourtour |
| Buisson rond | 0,25 case | 156 | pourtour |
| Buisson quart de rond | 0,25 case | 91 | pourtour, angle d'une haie |

- Le cube et le quart de rond ont la même largeur et des faces de contact planes : côte à côte, ils forment une haie continue qui peut tourner.
- `essai-jardin.glb` est un essai de composition, pas un modèle du jeu.
- Couleurs de sommets, linéaires dans le `.glb` : le matériau du jeu les attend en sRGB (ticket 103).
- Eau : matériaux `eau-bassin` et `eau-chute`, texture qui défile le long de V. Les objets vides `eclat-` et `jet-` marquent les départs de gouttes. L'opacité du jet est dans l'alpha des sommets ; pour la pierre et les buissons, cet alpha doit être ignoré.
