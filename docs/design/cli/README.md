# Maquettes du CLI yusAgent (ticket 56, YA-10)

Direction choisie par Yusuf le 17/12/2026 : « Panneau », qui devient « une ligne » quand le terminal est trop étroit ou le panneau caché. Canvas d'origine : « yusAgent CLI, directions ».

Les chiffres, fichiers et modèles des maquettes sont des exemples.

## Écrans

| Fichier | Écran |
|---|---|
| `Main` | Conversation en cours, panneau à droite (125 colonnes) |
| `Ligne` | Terminal étroit ou panneau caché (80 colonnes) |
| `Accueil` | Conversation vide |
| `Diff` | Tour fini, diff et fichiers modifiés |
| `Permission` | Demande d'accord (mode manuel) |
| `Modeles` | Choix du modèle et de l'effort |
| `Clair` | `Main` en thème clair |
| `Etats` | États de Uydu, en grand et sur une ligne |

## Validé par Yusuf

- Un CLI épuré, avec Uydu, et les mesures sur le côté.
- Panneau à droite ; une seule ligne sous la saisie quand la place manque.
- Usage : tokens et coût de la session, et ce qu'il reste sur l'abonnement.
- Il utilise Warp aujourd'hui et peut en changer : rien de propre à un terminal.

## Proposé par le chat, à confirmer au constat

- **Grille** : panneau de 34 colonnes (28 utiles), 3 colonnes d'écart, conversation sur le reste. Panneau affiché à partir de 120 colonnes. `/panel` le montre ou le cache.
- **Hauteur insuffisante** : le panneau perd dans l'ordre Python et Server, Changed, l'historique du cache, puis Uydu. Context, Cache, Session et Plan left restent.
- **Pas de cadres** : des fonds et du vide. Le fond général est celui du terminal, jamais peint.
- **Étapes** : une ligne par étape comme la variante A de l'extension (symbole, verbe, cible, détail, durée à droite).
- **Donnée absente** : sa ligne disparaît (par exemple Plan left avec une clé API), pas de zéro inventé.
- **Plan left** : le quota n'est pas lu aujourd'hui par le CLI, seulement la remise à zéro quand la limite est atteinte.

## Uydu

`uydu-pixels.json` : pour chaque état, la grille de pixels en 24 x 20 (donc 24 colonnes sur 10 lignes), et en 34 x 30 pour l'accueil. Une cellule du terminal porte deux pixels, avec le demi-bloc `▀` (couleur de texte pour le haut, de fond pour le bas) ou `▄`. `null` = transparent. `moon_frames` : les 14 positions de la lune, 200 ms chacune ; elle passe derrière l'orbe, comme dans l'extension, donc certaines images la cachent en partie ou en entier.

- Aucun protocole d'image (Kitty, iTerm2, Sixel) : seulement des caractères et des couleurs.
- Sans couleurs 24 bits : palette de 256 couleurs, ou la version d'une ligne.
- Version d'une ligne : `(•‿•)°` travail, `(˙‿˙)°` réflexion, `(•‿-)°` fini, `(×_×)°` échec, `(-‿-)°` arrêté. Repli ASCII à prévoir.
- La lune tourne pendant le travail et la réflexion. Clin d'œil une fois, puis immobile. Rien ne bouge au repos.

## Couleurs

| Rôle | Sombre | Clair |
|---|---|---|
| Texte | `#D9DADF` | `#1F2026` |
| Texte doux | `#A6A8B0` | `#4D4F58` |
| Discret | `#8A8C95` | `#666973` |
| Filet, jauge vide | `#3A3C42` | `#D3D5DC` |
| Fond du panneau | `#1F2023` | `#F3F4F7` |
| Fond de la saisie et du message | `#232427` | `#EEF0F4` |
| Travail | `#9DB8FF` | `#2B45FF` |
| Attente | `#E8C27A` | `#8A6200` |
| Fini | `#86D3A3` | `#007A43` |
| Erreur | `#FF8A7A` | `#C4321A` |
| Ajout | `#C6EED5` | `#00603A` |
| Retrait | `#FFCFC7` | `#9C2A16` |
| Fond ajout | `#1D2A24` | `#E4F4EB` |
| Fond retrait | `#2D2120` | `#FBE9E5` |
| Jauge pleine | `#5C6FA3` | `#8E9BE6` |
