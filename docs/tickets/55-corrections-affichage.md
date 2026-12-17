# Ticket 55 : corrections d'affichage vues au contrôle de la PR #117 (YA-10)

Vues au contrôle de Yusuf du 16/12/2026 (PR #117, ticket 51, §12, points 2 à 4). Branche `ya-55-affichage`, depuis `main` = `90f0f3c36`. Le premier commit (`ed1342b8e`) porte les notes gardées en local : clôture des tickets 51 et 34, points du contrôle, et le point 1 reporté au ticket 54.

**Constat et plan seulement** : aucun code, rien compilé, aucun appel de modèle. Lignes de `90f0f3c36`.

**Préfixe** : aucun des trois correctifs ne touche ce qui part au modèle :
- le défaut 1 ajoute une lecture hors de la file des cellules (ticket 43, §Q.6) ;
- les défauts 2 et 3 ne touchent que la vue de l'extension.

| Défaut | Fichiers | Lignes upstream | Livrable |
|---|---|---|---|
| 1. Pastille Python absente après une reprise | `crates/pa-daemon/src/acp/ya_turns/kernel.rs` (fork) | 0 (option A) | nouveau binaire |
| 2. Ombre du panneau coupée | `extensions/vscode/webview/ya-kernel.css` (fork) | 0 | .vsix seulement |
| 3. En-tête yusAgent vide | `extensions/vscode/webview/ya-agent.tsx`, `Chat.tsx`, `ya-details.tsx` (fork) | 0 | .vsix seulement |

## 1. Après une reprise, la pastille Python peut manquer alors que les variables existent

### Cause (prouvée à la lecture)

- **La pastille vient de la liste des variables** que le pont envoie par `_yus/kernel/changed`. Le pont ne lit cette liste qu'au réveil de son veilleur (`crates/pa-daemon/src/acp/ya_turns/kernel.rs:180-215`), sur trois événements :
  - la fin d'une cellule `python_repl`, qui fait lire les commandes et les variables ;
  - la fin de l'agent et un `[bash-done]`, qui ne font lire que les commandes.
- **À l'ouverture de la vue**, `_yus/kernel/watch` (`open: true`) fait lire les deux listes une fois (`:324-333`).
- **À la reprise d'une session qui a un instantané**, le kernel démarre tout de suite (`crates/pa-core/src/session_engine/engine.rs:738-743`, `has_snapshot`) :
  - le démarrage restaure l'espace de noms, puis lance l'amorçage, puis appelle `on_restore` (`crates/pa-core/src/kernel/provisioner.rs:1191-1336`) ;
  - le manager n'est publié qu'au règlement du démarrage (`:405-445`) ;
  - jusque-là, l'action du worker répond `Kernel is not running` (`crates/pa-daemon/src/ya_permissions/kernel.rs:24-33`, `provisioner.manager()` vide).
- **Lecture pendant le démarrage** : le veilleur garde alors la liste précédente et n'envoie rien (`ya_turns/kernel.rs:452-458`). Une liste vide n'est pas envoyée non plus tant que rien ne l'a été (`:483-485`).
- **Ensuite**, aucun événement ne relance la lecture des variables avant la fin d'une cellule. Un tour sans cellule, ou un réveil, laisse la pastille absente alors que les variables sont revenues.
- **Déjà vu au ticket 51** :
  - premier échec de T-A3 en CI (§11) : pas de variable listée en 30 s après l'ouverture de la vue ;
  - premier lancement de `ya51_prefix.py` : rien en 120 s ;
  - le test et le script rouvrent maintenant la vue chaque seconde, ce qui contourne le défaut sans le corriger.
- **Historique** : le ticket 43 prévoyait de réveiller le veilleur sur le `message_start` de la ligne `ipython_state_restored` (`docs/tickets/43-retour-arriere.md`, §Q.5). C'était retiré au §Q.14, faute de diffusion de cette ligne par le worker. Le test du pont fixe ce retrait : « the resume notice wakes nothing » (`ya_turns/kernel.rs:763-765`).
- **Ce qui a changé depuis** : la PR #117 fait écrire et diffuser cette ligne par le worker, en `message_start` d'une ligne `custom`, avec les lignes de tête de la livraison qui la porte. Chaque événement du worker passe par le veilleur (`crates/pa-daemon/src/acp/daemon.rs:432-437`).

### Signal de fin de restauration : ce qui existe

- **Aucun événement du worker ni du pont** ne marque la fin du démarrage du kernel :
  - les étapes « Restoring Python state... » et « Preparing Python runtime... » vont aux écouteurs du provisioner (`provisioner.rs:868-893`), qui ne sont pas relayés au démon ;
  - le rappel `on_restore` (`engine.rs:544-556`, upstream) dépose la ligne dans la boîte du tour suivant, sans autre signal.
- **La ligne `ipython_state_restored`** n'existe qu'une fois la restauration et l'amorçage finis (`provisioner.rs:1314-1336`). Elle est diffusée au début de la première livraison qui suit : le premier prompt, ou le premier réveil. C'est donc un signal sûr, mais tardif : il ne couvre pas l'intervalle entre la reprise et le premier prompt.

### Correctif

- **Option A, recommandée, la plus simple** :
  - dans `input_of` (`ya_turns/kernel.rs:201-212`), le `message_start` d'une ligne `custom` de type `ipython_state_restored` réveille la lecture des variables (`wake(false, true)`). Environ 3 lignes, fichier du fork ;
  - la pastille paraît au début du premier tour après la reprise, même si ce tour ne lance aucune cellule ;
  - limite : avant le premier prompt, elle reste absente si la vue s'est ouverte pendant le démarrage.
- **Option B, complète, plus chère** : un signal à la fin du démarrage.
  - Le worker attendrait le démarrage déjà lancé par la reprise, puis émettrait un événement que le veilleur lit.
  - Il faut savoir qu'un démarrage est en cours sans en lancer un. `ensure()` (`provisioner.rs:350`) démarre un kernel s'il n'y en a pas, ce que les actions du panneau s'interdisent (`ya_permissions/kernel.rs:6-7`). Il faudrait donc un module du fork sous le provisioner, déclaré par 1 ligne `mod` dans `provisioner.rs` (upstream), plus un événement du worker à faire passer jusqu'au pont.
  - Environ 1 à 3 lignes upstream, nouveau binaire.
- **Écarté** : relire en boucle après l'ouverture (demande de Yusuf).

### Test rouge prévu (option A)

- **Unitaire** : `the_events_that_wake_the_panel` (`ya_turns/kernel.rs:730-777`). L'assertion `:765` (la ligne ne réveille rien) devient : elle réveille les variables, pas les commandes. Rouge sur son assertion.
- **e2e** (`crates/pa-cli/tests/ya_acp_kernel_e2e.rs`) :
  1. une cellule pose une variable, arrêt du démon, attente de l'instantané, puis `--resume`, **sans** ouvrir la vue ;
  2. prompts à réponse texte (aucune cellule) jusqu'à celui dont la requête porte `[python-state-restored]`, 5 au plus ;
  3. un `_yus/kernel/changed` qui liste la variable arrive pendant ce tour.
  - Rouge sur `main`, déterministe : aucune cellule, donc aucune lecture des variables.

### Livrable

Nouveau binaire (pont). Le .vsix ne change pas : l'extension traite déjà `changed`.

## 2. L'ombre du panneau « Agent's REPL variables » est coupée en rectangle net

### Cause (prouvée à la lecture)

- **L'ombre** : la liste ouverte (`.kernel-stack`) prend la règle commune du verre (`extensions/vscode/webview/ya-screen.css:343-353`), donc `box-shadow: var(--ya-glass-shadow)`.
  - En sombre : `inset 0 1px 0 …, 0 12px 32px rgb(0 0 0 / 0.45)` (`ya-tokens.css:60`). L'ombre descend jusqu'à environ 44 px sous la liste et déborde d'environ 32 px sur les côtés.
  - En clair : `0 10px 28px rgb(14 14 16 / 0.08)` (`:114`), presque invisible. C'est pourquoi le défaut se voit en sombre.
- **La coupe** : chaque liste est dans un `.kernel-collapse` dont l'enfant coupe ce qui dépasse (`ya-kernel.css:70-73`, `overflow: hidden`). C'est nécessaire à l'animation d'ouverture (`grid-template-rows` de `0fr` à `1fr`, `:55-68`).
  - La boîte coupée s'arrête 6 px sous la liste (`margin-bottom: 6px`, `:140`) : l'ombre s'y arrête net (`Kernel.tsx:244-252`).
  - Le panneau entier est dans un second `.kernel-collapse` (`Kernel.tsx:225-226`), qui coupe aussi, à 12 px des côtés et 8 px au-dessus (padding de `.kernel-tray`, `ya-kernel.css:102-106`).
- **Origine** : l'ombre du verre est arrivée sur la liste au commit `1d2257fbc` (ticket 48, PR logo, 13/12/2026). La feuille d'Unharnessed n'y mettait qu'un filet (`ya-kernel.css:136-147`), que la coupe ne gênait pas.
- **Non vérifié à l'écran** par Claude : la preuve sera le contrôle de Yusuf en sombre.

### Correctif

- **Option A, recommandée** : couper seulement pendant l'animation.
  - Une fois le repli ouvert, son enfant passe en `overflow: visible`, après la durée de l'ouverture (420 ms), par une transition discrète (`transition: overflow 0s 420ms`, `transition-behavior: allow-discrete`). À la fermeture, la coupe revient tout de suite (règle de base).
  - Environ 6 lignes dans `ya-kernel.css`, sur `.kernel-collapse.is-shown > div`. Les deux niveaux sont couverts : la liste et le panneau.
  - VS Code 1.110 (`extensions/vscode/package.json:15`) embarque un Chromium qui gère `transition-behavior` (Chromium 117 ou plus).
- **Option B** : `overflow: clip` avec `overflow-clip-margin: 44px`, sur les listes ouvertes seulement.
  - Plus court, mais pendant l'ouverture, 44 px de la liste se verraient sous la boîte qui grandit.
  - Sur un repli fermé, le contenu invisible prendrait les clics (sous le panneau : la saisie). C'est pourquoi l'option ne vaut que sur les listes ouvertes.
- **Option C, une ligne** : retirer l'ombre portée de `.kernel-stack` et garder le filet. Cela change le dessin validé au ticket 48.

### Test rouge prévu

- **Test statique de la feuille**, comme au ticket 53 (`extensions/vscode/test/unit/composer-bar.test.ts`) : nouveau `kernel-shadow.test.ts`. La règle `.kernel-collapse.is-shown > div` rend `overflow: visible` après 420 ms, et la règle de base garde `overflow: hidden`.
  - Rouge : la règle n'existe pas.
  - Le test n'a pas de moteur de mise en page : la preuve reste le contrôle de Yusuf.

### Livrable

.vsix seulement.

## 3. Un tour sans texte de réponse affiche le logo et « yusAgent » sans rien dessous

### Cause (prouvée à la lecture)

- **`AgentReply`** (`extensions/vscode/webview/ya-agent.tsx:50-85`) affiche toujours le logo et le nom (`:53-62`). La bulle n'apparaît que s'il y a des textes (`:67`), suivie des fichiers (`:83`).
- **Où il est rendu** : à la fin de chaque tour, en Simple (`Chat.tsx:476`) comme en Details (`ya-details.tsx:82`), sans condition.
- **Les textes de la réponse** (`answerTexts`, `ya-agent.tsx:106-108`) sont ceux, non vides, qui suivent la dernière cellule (`answer`, `extensions/vscode/src/ya/steps.ts:273-298`).

### Quand cela arrive

| Cas | En direct | Au rejeu | Ce qu'on voit sous le nom |
|---|---|---|---|
| Tour en cours, pas encore de texte | oui | non (un tour rejoué est fini) | rien, mais le logo s'anime (travail, réflexion) et des points suivent le nom : voulu (ticket 48, §18) |
| Tour fini dont le dernier message suit la dernière cellule sans texte (message vide, ou réflexion seule) | oui | oui | rien |
| Tour fini dont le texte précède la dernière cellule (il va dans les étapes, `steps.ts:298`) | oui | oui | rien |
| Prompt `/compact` : une ligne de compaction, aucun texte de l'agent (`src/chat.ts:1405-1411`) | oui | oui | rien |
| Réveil (`[bash-done]`, suite d'objectif) sans texte | oui | oui | rien |
| Tour arrêté avant tout texte | oui | oui | rien dans la colonne ; « Stopped » vient après le bloc, hors de sa colonne (`Chat.tsx:295`) |
| Tour en échec avant tout texte | oui | oui | rien dans la colonne ; l'erreur vient après (`Chat.tsx:297-298`) |

- Le rejeu ne diffère pas du direct : il produit les mêmes entrées de tour, rendues par le même code. Seul le logo diffère : un tour rejoué reste immobile (`useTurnLogo`, `ya-agent.tsx:19-42`).

### Ce que je propose d'afficher

- **Tour fini sans texte ni fichier** : rien, ni logo ni nom. Le tour se termine sur ses étapes repliées, ou sa ligne de compaction. Le clin d'œil de fin ne se joue pas pour ces tours.
- **Tour arrêté ou en échec** : le logo (yeux fermés, ou oups) et le nom restent. « Stopped » ou l'erreur passent sous le nom, dans la colonne de la bulle, au lieu de venir après le bloc : l'en-tête n'est plus vide, et le message reste là où on lit la réponse.
- **Tour en cours** : inchangé.
- **Autre option** : garder l'en-tête et mettre sous le nom une ligne discrète, par exemple « No reply. », pour un tour fini sans texte.

### Correctif

- **Calcul** : une fonction pure dans `extensions/vscode/src/ya/steps.ts`, à côté de `turnSteps`. Elle dit si la réponse a quelque chose à montrer : tour en cours, textes, fichiers (`fileRows`, `ya-files.tsx:15`), arrêt ou échec.
- **Rendu** :
  - `AgentReply` reçoit en plus la fin du tour (« Stopped » ou l'erreur) ;
  - `Chat.tsx` et `ya-details.tsx` ne le rendent que si la fonction le dit ;
  - les lignes `:295` et `:297-298` de `Chat.tsx` passent dans `AgentReply`.
- Environ 20 à 30 lignes, fichiers du fork, 0 ligne upstream.

### Test rouge prévu

- **Unitaire** (`extensions/vscode/test/unit/steps.test.ts`) : la fonction, sur des tours faits à la main (cellule seule, compaction seule, arrêté, en échec, en cours, avec texte).
  - Pour qu'il soit rouge sur son assertion et pas sur un import manquant, la fonction est ajoutée d'abord, en rendant toujours vrai.
- **e2e de l'extension** (`extensions/vscode/test/e2e/suite.ts`) : un cas de l'agent factice, « cellule sans réponse » (une cellule finie, aucun texte, fin), dans `test/fake-agent/fake-agent.mjs`.
  - Une fois le tour fini, aucun `.turn .ya-reply` n'est affiché. Rouge aujourd'hui.
  - Selon la réponse à la question 4, « Stopped » doit aussi se trouver dans `.ya-reply-main`.

### Livrable

.vsix seulement.

## Questions

1. Défaut 1 : option A (la ligne `ipython_state_restored` réveille la lecture des variables : 0 ligne upstream, mais la pastille peut manquer avant le premier prompt) ou option B (signal de fin de démarrage : 1 à 3 lignes upstream dans `provisioner.rs`, plus un événement du worker) ?
2. Défaut 1 : le test unitaire du pont qui fixe « the resume notice wakes nothing » (`ya_turns/kernel.rs:763-765`, décision du ticket 43, §Q.14) est inversé. D'accord ?
3. Défaut 2 : option A (coupe pendant l'animation seulement), B (`overflow-clip-margin`, listes ouvertes seulement) ou C (retirer l'ombre portée de la liste) ?
4. Défaut 3 : pour un tour fini sans texte ni fichier, ne rien afficher (ma proposition), ou garder l'en-tête avec une ligne « No reply. » ?
5. Défaut 3 : pour un tour arrêté ou en échec, faut-il passer « Stopped » et l'erreur sous le nom, dans la colonne de la bulle, ou les laisser où ils sont ?
6. Découpage : une seule PR (binaire et .vsix), ou deux (défaut 1 côté binaire ; défauts 2 et 3 côté .vsix) ?
7. Branche : les deux commits de doc (`ed1342b8e`, puis ce constat) sont locaux. Je pousse la branche et j'ouvre la PR en brouillon pour la relecture, ou j'attends tes réponses ?

## Réponses de Yusuf (17/12/2026)

1. Défaut 1, ni A ni B : **option C**.
   - Quand la lecture des variables échoue avec « Kernel is not running » et que la vue est visible, la boucle du pont la refait avec sa minuterie (`next_timer`), toutes les 2 s, pendant 60 s au plus.
   - Elle s'arrête à la première lecture réussie, même vide, ou quand la vue se ferme. 0 ligne upstream.
   - Vérifier aussi le `watch` reçu avant que la session soit chargée.
   - Test rouge : reprise avec une variable, vue ouverte pendant le démarrage du kernel, aucun prompt ; la variable arrive au client.
2. Sans objet : le test « the resume notice wakes nothing » reste tel quel.
3. Défaut 2, **option A** : `overflow` masqué pendant l'animation d'ouverture et de fermeture, visible une fois ouvert. Vérifier que le repli extérieur ne coupe pas l'ombre à son tour. Comportement correct avec `prefers-reduced-motion`.
4. Défaut 3, tour fini sans texte ni fichier :
   - pas de logo ni de nom si une autre ligne du tour se voit (étapes, réflexion, compaction) ;
   - sinon l'en-tête avec « No reply. » en gris ;
   - même règle en direct et au rejeu, en Simple et en Details.
5. Quand le tour n'a pas de texte, « Stopped » ou l'erreur passe sous le nom. Avec du texte, rien ne change. L'erreur de connexion (ya-auth) ne change pas.
6. Une seule PR.
7. Pousser les tests rouges, ouvrir la PR en brouillon, puis coder.

## Réalisation

PR #118, branche `ya-55-affichage`.

### Défaut 1 (nouveau binaire)

`crates/pa-daemon/src/acp/ya_turns/kernel.rs` (fichier du fork) :
- **Relance** : `Retry` ouvre une fenêtre de 60 s au premier refus `Kernel is not running` d'une lecture des variables faite pendant que la vue montre la session. Un refus suivant ne l'allonge pas.
  - Tant qu'elle est ouverte et qu'une vue est visible, `next_timer` ajoute un délai de 2 s et dit ce que la minuterie lit (`due`). Les commandes ne sont relues que si leur propre minuterie tombe aussi.
  - Une lecture réussie, même vide, ferme la fenêtre. Fermer la vue aussi.
- **`watch` avant l'installation de la session** : avec l'extension, ce cas n'arrive pas.
  - Le pont installe la session avant la réponse à `session/load` (`crates/pa-daemon/src/acp/daemon.rs:1425-1438`).
  - L'extension n'envoie `watch` qu'une fois la session « open », c'est-à-dire après cette réponse (`extensions/vscode/src/session.ts:53-55`, `src/kernel.ts:162-169`).
  - Pour un autre client, un tel `watch` ouvre la même fenêtre : à chaque tick, `rejoin` cherche de nouveau la session, la suit dès qu'elle est installée, puis lit les deux listes.
- **Coût borné** : une session sans instantané n'a pas de kernel avant sa première cellule. Vue ouverte, elle fait au plus 30 lectures refusées (60 s, toutes les 2 s), puis plus rien. Remplacé au contrôle : seule une session chargée par `session/load` est relue (voir « Contrôle »).

### Défaut 2 (.vsix)

`extensions/vscode/webview/ya-kernel.css` :
- `.kernel-collapse.is-shown > div` passe à `overflow: visible` après 420 ms (`transition: overflow 0s 420ms allow-discrete`). La règle de base n'a pas de transition d'`overflow` : à la fermeture, la coupe revient tout de suite.
- La règle vaut pour les deux replis imbriqués. Le repli extérieur coupait aussi : à 12 px sur les côtés et 8 px au-dessus (padding de `.kernel-tray`).
- `prefers-reduced-motion: reduce` : les replis n'ont plus de transition. Ils s'ouvrent d'un coup, et l'ombre paraît avec eux.
  - Avant, l'ouverture s'animait même avec ce réglage.
  - Garder l'animation de la hauteur en rendant `overflow` visible tout de suite aurait montré le contenu hors du repli pendant qu'il grandit.

### Défaut 3 (.vsix)

`extensions/vscode/src/ya/steps.ts` :
- `replyShape(turn, { files, others })` dit si l'en-tête se montre, et quelle ligne passe sous le nom :
  - en cours, ou avec un texte de réponse : l'en-tête, comme avant ;
  - arrêté sans texte : « Stopped » ;
  - en échec sans texte, avec une erreur autre que de connexion : l'erreur ;
  - erreur de connexion : comme avant ;
  - avec des rangées de fichier : l'en-tête ;
  - sinon, rien si une autre ligne du tour se voit, ou l'en-tête et « No reply. ».
- `replyEnd(turn)` dit à `Chat.tsx` de ne pas répéter « Stopped » ni l'erreur après le bloc.

Ce que chaque vue compte comme autre ligne visible :
- **Simple** : les étapes (repli compris), une compaction, une annonce. La réflexion d'un tour sans cellule n'est pas montrée en Simple : un tel tour reçoit « No reply. » en Simple, et pas d'en-tête en Details, où sa réflexion se voit.
- **Details** : les étapes, la ligne de bilan, une réflexion, une compaction, une annonce.

Pour un tour arrêté ou en échec avec des fichiers et sans texte, la ligne de fin passe sous le nom, au-dessus des fichiers.

## Contrôle (17/12/2026)

### Échec du job « e2e vrai binaire » (run 50007482671)

- « refus : fichier absent, Declined, le tour s'arrête ; le message porte [user-reverted] » : `texte fixe à la fin du message, dans la session` (`extensions/vscode/test/e2e/suite-real.ts:250`).
- « Stop pendant une cellule » : `délai dépassé : carte call-slow en attente d'accord`. Conséquence du premier : « suivant » n'est pas parti, la réponse « jamais demandé… » restée dans le script a répondu à « lent ».
- Cause, établie à la lecture et vue une seule fois : `yaUndoFile` retire le fichier (`extensions/vscode/src/chat.ts:1273`) avant de noter `[user-reverted]` (`chat.ts:1279`). Le test `edit()` passait au message suivant dès le fichier disparu (`suite-real.ts:237`).
- La piste de la relecture des variables ne tenait pas : la fin de la première cellule lit les variables avec succès et arrête la relecture, avant le test en échec.

### Réponses de Yusuf

1. Pas de relance du job : le push suivant refait le run.
2. La relecture ne s'arme que pour une session reprise (`session/load`), le reste de l'option C gardé. Le `watch` reçu avant l'installation de la session suit la même règle. 0 ligne upstream.
3. Corriger la course dans `suite-real.ts`, dans un commit à part : attendre « Undone » sur la rangée. Pas de changement dans `chat.ts`, pas d'entrée dans « Instabilité probable ».

### Réalisation

- `crates/pa-daemon/src/acp/ya_turns/kernel.rs` : la requête `session/load` arrive au crochet du fork qui transmet déjà `_yus/kernel/watch` (`crates/pa-daemon/src/acp/daemon.rs:1134`, `daemon/ya_providers.rs:176`). Elle y est lue avant l'installation de la session, donc avant tout `watch` pour elle. `Retry::arm` n'ouvre la fenêtre que pour la session chargée.
- Écart : le test e2e de la reprise ouvrait sa session par `--resume` puis `session/new`. Ce chemin n'est plus relu ; le test charge maintenant la conversation par `session/load`, comme l'extension (`extensions/vscode/src/session.ts:110-113`).
- `suite-real.ts` : le test `edit()` attend « See Undone » sur la rangée du fichier. Les tests de `suite.ts` qui font Undo puis envoient un message l'attendaient déjà (`suite.ts:2490-2491`, `suite.ts:2562-2563`).

## Clôture (17/12/2026)

- Contrôle manuel de Yusuf conforme sur b90c4e008, en sombre et en clair, en Simple et en Details.
- Écarts acceptés : relecture des variables pour une reprise par `session/load` seulement ; rouge des tests unitaires Rust pas vu en CI (la prochaine fois, PR en « ready » le temps de voir le rouge).
- Build macOS de la branche : run 50026802989, relancé une fois (job annulé sans runner ni étape), succès.
- PR #118 mergée sur b90c4e008 après revérification des 17 checks requis ; commit de merge 58b85b036.
- Build macOS de `main` : run 50036474730 (workflow_dispatch sur 58b85b036), succès sans relance (10:55:42 à 11:08:04 UTC).
