# Ticket 51 : `[python-skills-unavailable]` dans une seule des requêtes d'une session

Constat d'abord, sans code. Ce ticket est ouvert à la suite d'un échec du `ci` de la PR #111 (ticket 48, réflexion visible). Le commit en cause ne touchait que du CSS et de la doc.

**But** : trouver la cause, puis rendre le test déterministe. Un test du fork qui échoue au hasard se rend déterministe : on ne le liste pas comme instable (décision de Yusuf du 14/12).

## Constat (run `ci` 49346491006, commit 488536d9b, shard 8/8)

Test : `a_rewind_then_a_prompt_continues_from_before_the_prompt`, en T7 (`crates/pa-cli/tests/ya_acp_rewind_e2e.rs:789-807`, ticket 43). Il s'appuie sur le vrai binaire, un serveur de modèle local et un kernel réel. Il envoie le prompt ALPHA puis le prompt BRAVO, revient avant BRAVO, puis envoie CHARLIE. Il compare ensuite la deuxième et la troisième requête au modèle jusqu'au point du retour.

- **Assertion en échec** (`:807`) : « the request runs to the point as before ».
- **Deuxième requête (BRAVO)** : elle commence par un message utilisateur `[python-skills-unavailable]`, avant ALPHA. Il dit : « These installed Python skill modules failed to import into the Python kernel ». Les 8 modules intégrés y sont listés, chacun avec « No module named … » : `agent_message`, `agent_observe`, `attach_image`, `compact`, `edit`, `goal`, `refine`, `rlm_heartbeat`.
- **Troisième requête (CHARLIE, après le retour)** : ALPHA, `answer 1`, `[conversation-rewound] …`, puis CHARLIE. Le message `[python-skills-unavailable]` n'y est plus.
- **Même code Rust, run vert** : ce test passe sur `f21909885` (run 49314096079), avec un code Rust identique, puisque 488536d9b ne change que du CSS et de la doc. C'est donc un échec au hasard.

## Ce que dit le code

- **Origine du message** : le message est produit par `notice_message` (`crates/pa-core/src/session_engine/skills_unavailable_notice.rs:36-50`). Son texte vient de `notice_content` (`:18-34`).
- **Quand il est déposé** : au démarrage du kernel, l'amorçage signale les imports de skills en échec par le rappel `on_unavailable_skills` (`crates/pa-core/src/session_engine/engine.rs:557-570`). Ce rappel dépose la ligne dans `boot_notice_rows`, et elle part avec le prochain tour admis, avant son prompt.

## Deux questions, et ce qu'elles touchent

1. **Les 8 modules intégrés en échec au démarrage du kernel, d'un coup.**
   - **Hypothèse** : le dossier des skills n'est pas encore importable quand le kernel s'amorce. Ce serait une course entre l'installation ou la synchronisation des skills et l'amorçage.
   - **À vérifier** : le chemin d'import, l'ordre de démarrage et ce que contient la venv du kernel en CI.
   - **Usage réel** : si la course existe hors CI, le modèle apprend en début de session que `edit()`, `goal()`, `compact()`, etc. sont indisponibles, alors qu'ils marchent peut-être une fois le kernel prêt. Cela peut changer son comportement, pas seulement le test.
2. **Le message disparaît après un retour en arrière.**
   - Il est dans la requête de BRAVO, avant ALPHA, mais plus dans celle de CHARLIE. Pourtant, le retour se fait avant BRAVO, donc après ce message.
   - **Hypothèse** : la ligne déposée au démarrage n'est pas reconstruite par le retour (persistance, ou reconstruction du contexte depuis le fichier de session).
   - **Usage réel** : le début de la requête change après un retour. C'est un miss de cache possible, en lien avec le ticket 14 et le ticket 50, et le contexte du modèle devient incohérent.

## Suite proposée

1. Reproduire en local sans build lourd : lire les journaux du kernel du test (amorçage, marqueur des skills) dans les artefacts ou les journaux du run, et chercher d'autres occurrences dans les runs récents.
2. Trouver la cause de la question 1, puis de la question 2.
3. Rendre T7 déterministe : soit en attendant que le kernel soit prêt, soit en comparant les requêtes sans les lignes d'amorçage, selon la cause trouvée. Ce choix sera soumis à Yusuf.
