# Tente du cartographe — v1 (29 décembre 2026)

Tente de voyageur posée quelques jours près du village d'un autre joueur. Canadienne un peu fatiguée, toile orange vif, carte déroulée devant l'entrée. Forme, couleur et détails choisis par Tristan ; modélisation par Claude (Opus 5.6).

Livraison du modèle seul : **rien n'est intégré au jeu, et rien n'est mesuré dans Babylon.**

![Tente réimportée depuis le GLB](previews/tente-glb-reimporte.png)

*`assets/tente.glb` réimporté dans Blender. Le pavé bleu (villageois de 0,7 m) et le carré clair (case de 2,5 m) sont des repères : ils ne sont pas dans le GLB.*

## Contenu

| Fichier | Rôle |
| --- | --- |
| `assets/tente.glb` | Le modèle à charger dans le jeu : un nœud, un maillage, aucune image. |
| `tente.blend` | Fichier de travail (Blender 5.2). Collections `TENTE` (le modèle), `REPERES` (ne pas exporter) et `RENDU` (caméra, soleil, herbe ; ne pas exporter). |
| `sources/tente_build.py` | Script qui reconstruit la tente de zéro. |
| `previews/` | Aperçus de près, à distance de jeu et après réimport. |

## Mesures

| | Valeur |
| --- | --- |
| Triangles | **470** (toile 114, tout le reste 356) |
| Toile seule | 1,53 × 1,87 m, faîtage à 0,93 m |
| Hauteur totale | 1,07 m (bout des mâts) |
| Emprise totale, cordes et carte comprises | 2,17 × 2,46 m : tient dans une case de 2,5 m |
| Origine | Centre de l'emprise, au sol (Z = 0) |
| Transformations | Identité (position 0, rotation 0, échelle 1) |
| Entrée | −Y dans Blender, soit **+Z dans le GLB** |
| Normales | Vers l'extérieur, vérifiées sur les 470 triangles |

La tente est environ 15 à 20 % plus grande que la cible de départ (1,3 × 1,6 × 0,9 m), à la demande de Tristan.

## Matériaux

Deux matériaux opaques, éclairés, **simple face**, sans texture, métal ni émission :

- `Tente_Toile` : orange uni, `baseColorFactor` (1 ; 0,24 ; 0) en linéaire. Son `COLOR_0` est blanc, donc neutre.
- `Tente_Details` : bois, cordes, pièce recousue et carte. **La couleur vient de `COLOR_0`**, comme `OPUS_terroir` dans le [kit jardins](../carre-potager/README.md). Sans `COLOR_0`, ces parties s'affichent en blanc.

La toile a une épaisseur réelle (3 cm) : l'intérieur se voit par l'entrée sans activer le double face. Le dessous, posé au sol, est ouvert.

Pour changer la couleur de la toile, il suffit de modifier `Tente_Toile`.

## Pose dans le jeu

- Origine au **centre de la case**. La marge n'est que de 1 cm du côté de l'entrée (bord de la carte) : ne pas agrandir le modèle.
- La place libre pour le cartographe est devant l'entrée, à gauche de la carte quand on regarde la tente : vers X = −0,48, Y = −1,08 dans Blender.
- glTF a Y en haut. L'exporteur a déjà converti (x, y, z) en (x, z, −y) : ne pas ajouter de seconde inversion.

![À distance de jeu](previews/tente-distance-jeu.png)

*Caméra, maisons et lumière estimées d'après une capture du jeu ; ce n'est pas un rendu du jeu.*

## Modifier et réexporter

1. Ouvrir `tente.blend` et modifier l'objet `Tente`.
2. Le sélectionner seul, puis Fichier > Exporter > glTF 2.0, format GLB, avec « Objets sélectionnés » coché.

`sources/tente_build.py` ajoute une tente neuve à la scène ouverte ; il ne reprend pas les retouches faites à la main dans `tente.blend`.

## Reste à faire hors du modèle

- Le chargement dans le jeu, et le contrôle des couleurs de `Tente_Details` dans Babylon.
- La lisibilité à la vraie caméra du jeu, de jour et de nuit.
- Un niveau lointain, si la distance le demande : aucun LOD n'est fourni.

## Licence

Tout est modélisé pour le projet, sans élément téléchargé. Modèle et aperçus sous CC BY-NC-SA 4.0, script sous AGPL-3.0-or-later : voir [LICENSE-CONTENT.md](../../LICENSE-CONTENT.md).
