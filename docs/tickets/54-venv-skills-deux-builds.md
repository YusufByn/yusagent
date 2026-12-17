# Ticket 54 : venv du kernel partagée entre deux builds, `.pth` d'un skill sur l'autre build

Ouvert le 16/12/2026 depuis le ticket 51 (`docs/tickets/51-skills-indisponibles-kernel.md`, §2.3 et réponse 3 de Yusuf, §7). **Constat seulement, pas maintenant** : aucun travail sur ce ticket avant une demande de Yusuf.

## Ce qui est déjà su

Lignes de `main` à `f1b6bb737`.

- **Le contrôle ne regarde que l'enregistrement.** `recorded_skills_cover` (`crates/pa-core/src/kernel/bootstrap/venv/version.rs:28-47`) compare le fichier `.bootstrap-version` aux skills de la session : nom d'import, chemin du paquet, chemin et empreinte du `pyproject.toml`. Il ne regarde pas vers quel dossier pointe le `.pth` de l'installation éditable.
- **L'enregistrement de l'ancien build est gardé.** `sync_python_skills` (`crates/pa-core/src/kernel/bootstrap/venv.rs:169-258`) reprend les enregistrements dont le dossier existe encore (`venv.rs:186`), puis ajoute ceux du nouveau build. La clé contient le chemin (`version.rs:24-26`) : deux builds donnent deux enregistrements pour le même nom d'import.
- **Retour au build précédent, runtime identique** : ses skills sont encore enregistrés, donc `kernel_ready` est vrai et rien n'est réinstallé. Le `.pth` reste sur l'autre build.
- **Constat local du 16/12/2026** (ticket 51, §1) : la venv enregistre les 8 skills pour `01ef4e08a` et pour `f1b6bb737`, et les `.pth` pointent tous vers `f1b6bb737`.
- **Reproduit par Yusuf hors du produit** : `uv` remplace bien le `.pth`, et l'import échoue si le dossier visé est supprimé.

## Conséquences possibles

- un kernel du build A importe le code des skills du build B, sans erreur ;
- si le dossier du build visé par le `.pth` est supprimé alors que le build courant est encore enregistré : les skills échouent à chaque démarrage de kernel, sans resynchronisation.

## Ajout du 17/12/2026 : skills cités comme variables restaurées

- Vu au contrôle de la PR #117 (ticket 51, §12, point 1) : après une reprise, `[python-state-restored]` cite `agent_message`, `agent_observe`, `goal` et `rlm_heartbeat` parmi les noms restaurés.
- **Hypothèse, cause à confirmer** : la sauvegarde du kernel prend pour des variables les skills sans fonction `run`, importés dans l'espace de noms.
- **Effet possible** : le modèle lit des skills comme des variables de la session précédente. À traiter avec ce ticket, ou à part selon la cause.

## Piste

À l'installation d'un skill, retirer de l'enregistrement les entrées du même `import_name` à un autre chemin. Le build suivant qui ne serait plus couvert réinstallerait alors ses skills.

## À faire quand le ticket sera pris

Constat complet (cas réels, coût d'une réinstallation à chaque changement de build, effet sur deux démons ouverts en même temps), puis plan.
