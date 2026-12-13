# Robot Odyssey

Robot Odyssey est un jeu d’exploration et d’action en 3D pour navigateur. Pilotez R-01 dans un avant-poste futuriste, récupérez les six cristaux du secteur et franchissez le portail d’extraction. Les sentinelles attaquent à proximité. Votre impulsion de défense les neutralise dans un rayon autour du robot. La boussole et la carte indiquent les objectifs encore actifs.

## Jouer sous Windows

Depuis le dossier du projet, lancez `npm.cmd start`. Le serveur Vite démarre en arrière-plan et affiche son adresse. Le port préféré est **5173**. Si ce port est occupé, le lanceur en choisit un libre. Ouvrez l’adresse affichée dans un navigateur compatible WebGL 2, puis cliquez sur **Jouer**.

| Action | Commande |
| --- | --- |
| Démarrer ou retrouver l’adresse du serveur | `npm.cmd start` |
| Arrêter le serveur lancé en arrière-plan | `npm.cmd run stop` |
| Redémarrer après un arrêt | `npm.cmd start` |
| Développer avec les journaux dans le terminal | `npm.cmd run dev` puis `Ctrl+C` pour arrêter |

Le serveur écoute sur la boucle locale de l’ordinateur. Ses journaux et son identifiant de processus se trouvent dans `.runtime/`.

## Commandes et progression

| Action | Commande par défaut |
| --- | --- |
| Se déplacer | ZQSD, WASD ou flèches |
| Orienter la caméra | Cliquer et faire glisser la souris |
| Sauter | Espace |
| Sprinter | Maintenir Maj pendant le déplacement |
| Déclencher une impulsion | E ou clic gauche bref sur le monde |
| Mettre en pause ou reprendre | Échap |

Un cristal rapporte **100 points**, une sentinelle neutralisée **75 points** et une extraction **400 points**. Le portail s’active après le sixième cristal. Sautez pour atteindre la plateforme. Si l’intégrité de R-01 tombe à zéro, l’écran de défaite permet de recommencer.

L’extraction débloque le secteur suivant. Le navigateur conserve les secteurs débloqués, les étoiles et les meilleurs résultats sur cette adresse de jeu. Les réglages permettent de choisir la difficulté, la qualité graphique et la touche d’impulsion.

## Installation et génération

Le projet utilise Three.js, Vite et JavaScript. Les collisions, les patrouilles et la gravité sont calculées dans le moteur du jeu. Les effets sonores sont synthétisés par Web Audio. Le jeu sert les polices et les modèles depuis le projet.

Les versions utilisées pour la réalisation sont Node.js 26.14.0, npm 11.21.3 et Blender 5.3.1. Sur une nouvelle installation, utilisez les commandes suivantes dans PowerShell.

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run assets
npm.cmd start
```

Les 13 modèles sont livrés avec leurs sources éditables. La commande `assets` recherche Blender dans le PATH, les dossiers Blender Foundation de Program Files et les installations Steam connues. La variable `BLENDER_PATH` permet de désigner un exécutable précis. Pour régénérer un seul modèle, utilisez par exemple `npm.cmd run assets -- hero`.

Le générateur appelle Blender en arrière-plan avec `--python-exit-code 1` et `scripts/generate_assets.py`. Chaque modèle est sauvegardé en `.blend` puis exporté en GLB. Les articulations de R-01 utilisent les clips **Idle** et **Walk**. Les éléments fixes répétés sont instanciés au chargement du niveau.

## Vérification et compilation

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

Playwright ouvre Chromium, lance son serveur de test sur le port 5189 et vérifie le rendu WebGL 2, le contenu des réponses GLB, les commandes, la collecte, le score, les réglages et le redémarrage. Un parcours au clavier récupère les six cristaux du premier secteur, saute sur la plateforme et atteint le portail. Un autre laisse une sentinelle épuiser l’intégrité du robot. Les captures du menu, du jeu, de la victoire et de la défaite sont enregistrées sous `test-results/`.

La compilation produit un site statique dans `dist/`. La commande `preview` affiche son adresse locale.

## Organisation

| Emplacement | Contenu |
| --- | --- |
| `src/world.js`, `src/level.js`, `src/atmosphere.js` | Simulation, niveaux, caméra, rendu et son |
| `index.html`, `src/ui.js`, `src/style.css` | Menus, commandes, affichage de mission et carte |
| `src/main.js`, `src/progression.js` | Démarrage, liaison interface / moteur et sauvegarde locale |
| `scripts/generate_assets.py`, `scripts/generate-assets.mjs` | Création et export avec Blender |
| `assets/blender/` | Fichiers sources Blender |
| `public/models/` | Modèles GLB chargés par le jeu |
| `captures/` | Captures de référence du menu, de la mission et des deux fins |
| `scripts/server.ps1` | Démarrage et arrêt du serveur local |
| `tests/`, `playwright.config.js` | Scénarios Chromium et configuration |
