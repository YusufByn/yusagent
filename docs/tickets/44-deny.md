# Ticket 44 : job `deny` rouge (avis serde_json, crates retirées)

Statut : constat et plan, sans code (2026-12-11). Exception à « un ticket par session » : le job
`deny` est un check requis par la protection de `main` et il est rouge sur toute PR.

## 1. Constat

### 1.1 Le job

- Run : CI `48833771795` (PR #100, push A), job `deny (cargo-deny advisories + licenses)`,
  id `150155016288`. Commande du job :
  `cargo-deny --log-level warn --manifest-path ./Cargo.toml --all-features --workspace check advisories licenses`.
  Sortie : `advisories FAILED, licenses ok`.
- Relevé reproductible :
  `gh run view 48833771795 --repo YusufByn/yusagent --log --job 150155016288`.
- Sept erreurs : trois `error[vulnerability]` (serde_json 1.0.151) et quatre `error[yanked]`
  (pin-project-lite 0.2.17 ; serde, serde_core et serde_derive 1.0.229).
- La cause n'est pas dans la PR : `Cargo.lock` est identique à celui de `main`
  (`git diff --quiet main -- Cargo.lock`), et `deny.toml` n'est pas touché. Le dernier run `ci`
  vert de `main` (`46269611915`, 2026-11-29) est antérieur aux avis (2026-12-06) et aux nouvelles
  versions (pin-project-lite 0.2.19 le 2026-12-02, serde 1.0.230 le 2026-12-08).
  L'API de crates.io ne donne pas la date des retraits.
- Toute PR vers `main` est donc bloquée, la PR #100 comprise.

### 1.2 Les trois avis (serde_json)

Version dans `Cargo.lock` : **serde_json 1.0.151**. Spécification : `serde_json = { version = "1",
features = ["preserve_order"] }` (`Cargo.toml:35`), plus la fonction `raw_value` dans
`crates/pa-daemon/Cargo.toml:18`.

Dépendants directs (lus dans `Cargo.lock`) :
- pa-agent, pa-ai, pa-cli, pa-core, pa-daemon, pa-models, pa-perf, pa-telemetry, pa-tui, pa-types ;
- reqwest 0.12.28.

| Avis | Ce qu'il dit | Touchées | Corrigées | Sources |
|---|---|---|---|---|
| RUSTSEC-2026-0649, « Deserializing RawValue from Map skips JSON validation » | Un `RawValue` désérialisé depuis une `serde_json::Map<String, Value>` contenant des données non fiables peut contenir autre chose qu'une seule valeur JSON valide, par exemple des virgules : réinjecté dans un JSON plus large, il peut y ajouter des champs (l'exemple de l'avis fait passer `role` de `user` à `admin`). Un `RawValue` désérialisé depuis du texte JSON (`from_str`, `from_slice`, `from_reader`) ou par `from_value` n'est pas touché. | ≥ 1.0.131 et < 1.0.157 | ≥ 1.0.157 | [avis](https://rustsec.org/advisories/RUSTSEC-2026-0649), [fichier de la base](https://github.com/rustsec/advisory-db/blob/main/crates/serde_json/RUSTSEC-2026-0649.md), [issue serde-rs/json#1382](https://github.com/serde-rs/json/issues/1382) |
| RUSTSEC-2026-0650, « Parsing Value from untrusted input can overflow stack » (déni de service) | La limite de profondeur de 128 du désérialiseur est contournée par une entrée construite autour de `"$serde_json::private::RawValue"` : un `from_str::<Value>` sur une entrée non fiable peut déborder la pile. | ≥ 1.0.29 et < 1.0.157 | ≥ 1.0.157 | [avis](https://rustsec.org/advisories/RUSTSEC-2026-0650), [fichier de la base](https://github.com/rustsec/advisory-db/blob/main/crates/serde_json/RUSTSEC-2026-0650.md), [issue serde-rs/json#1383](https://github.com/serde-rs/json/issues/1383) |
| RUSTSEC-2026-0659, « Deserialization of `bool` in a map key can produce non-UTF-8 error message » (comportement indéfini) | Désérialiser du texte JSON directement vers une map à clé `bool` (`HashMap<bool, _>`) produit un message d'erreur non UTF-8, donc un comportement indéfini, si une clé commence par un caractère non ASCII. Passer par `Value` n'est pas touché. | ≥ 1.0.105 et < 1.0.156 | ≥ 1.0.156 | [avis](https://rustsec.org/advisories/RUSTSEC-2026-0659), [fichier de la base](https://github.com/rustsec/advisory-db/blob/main/crates/serde_json/RUSTSEC-2026-0659.md), [issue serde-rs/json#1364](https://github.com/serde-rs/json/issues/1364) |

Les plages « touchées » viennent du champ `unaffected` de chaque fichier de la base (0649 :
`< 1.0.131` ; 0650 : `< 1.0.29` ; 0659 : `< 1.0.105`), les plages « corrigées » du champ `patched`.

Exposition dans notre code : une lecture rapide, pas un audit.
- 0649 : les `RawValue` du code sont des champs de `SessionInfoMessage` et `SessionInfoEntry`
  (`crates/pa-daemon/src/session_store/info.rs:320-354`). Ils sont désérialisés depuis le texte
  d'une ligne (`serde_json::from_str::<SessionInfoEntry>(trimmed)`, `info.rs:604`), donc hors du
  cas décrit par l'avis.
- 0650 : tout `from_str::<Value>` sur une entrée externe est concerné (trames ACP, réponses des
  fournisseurs).
- 0659 : aucune map à clé `bool` trouvée (`grep -rnE 'Map<bool|HashMap<bool|BTreeMap<bool' crates`
  ne donne rien).

Une seule version corrige les trois avis : **serde_json 1.0.157**. Elle demande `serde ^1.0.220`
et `serde_core ^1.0.220` ([dépendances de 1.0.157](https://crates.io/api/v1/crates/serde_json/1.0.157/dependencies)),
et sa `rust-version` est 1.71. La CI utilise la chaîne 1.98.1 (`.github/workflows/ci.yml:203`).

### 1.3 Les crates retirées (yanked)

Aucune n'a d'avis RustSec : la base n'a pas de dossier `crates/pin-project-lite` ni
`crates/serde` (`https://api.github.com/repos/rustsec/advisory-db/contents/crates/<nom>` → 404).
Les versions et leur statut de retrait viennent de `https://crates.io/api/v1/crates/<nom>/versions`.

| Crate | Dans `Cargo.lock` | Statut | Version non retirée la plus récente | Arrive par (dépendants directs dans `Cargo.lock`) |
|---|---|---|---|---|
| pin-project-lite | 0.2.17 | retirée ; 0.2.12 à 0.2.18 aussi | 0.2.19 (2026-12-02) | async-compression 0.4.47, futures-util 0.3.34, http-body-util 0.1.5, hyper 1.11.1, hyper-util 0.1.20, quinn 0.11.12, reqwest 0.12.28, tokio 1.54.1, tokio-util 0.7.19, tower 0.5.3, tower-http 0.6.11, tracing 0.1.44 (12, aucune crate du workspace en direct) |
| serde | 1.0.229 | retirée | 1.0.230 (2026-12-08) | les dix crates `pa-*`, bit-vec 0.9.1, reqwest 0.12.28, serde_json 1.0.151, serde_urlencoded 0.7.1, url 2.5.9, yaml_serde 0.10.7 ; spécification `serde = { version = "1", features = ["derive"] }` (`Cargo.toml:29`) |
| serde_core | 1.0.229 | retirée | 1.0.230 (2026-12-08) | serde 1.0.229, serde_json 1.0.151, bstr 1.13.1, pem 4.0.0, serde_spanned 1.1.2, time 0.3.55, toml 0.9.12, toml_datetime 0.7.5 |
| serde_derive | 1.0.229 | retirée | 1.0.230 (2026-12-08) | serde 1.0.229, serde_core 1.0.229 |

Raisons connues des retraits, d'après les notes de version :
- **pin-project-lite** : la [note de 0.2.19](https://github.com/taiki-e/pin-project-lite/releases/tag/v0.2.19)
  corrige des syntaxes que la macro acceptait à tort. L'une permettait de violer la garantie de
  `Drop` (`project_replace` avec `PinnedDrop`), les autres de contourner des vérifications. Les
  versions précédentes ont été retirées.
- **serde 1.0.229** (« Update to syn 3 ») : elle déclarait une `rust-version` 1.56 alors que
  serde_derive 1.0.229 demande 1.71. La [note de 1.0.230](https://github.com/serde-rs/serde/releases/tag/v1.0.230)
  dit « Synchronize serde's rust-version with serde_derive's ». **Hypothèse** : c'est la raison du
  retrait ; aucune source ne le dit explicitement.

Contraintes de 1.0.230 :
- `serde 1.0.230` → `serde_core =1.0.230`, `serde_derive ^1` ;
- `serde_core 1.0.230` → `serde_derive =1.0.230` (sous `cfg(any())`, mais pris en compte par la
  résolution) ;
- `serde_derive 1.0.230` → `syn ^3`, `quote ^1.0.35`, `proc-macro2 ^1.0.74`.

`Cargo.lock` a déjà syn 3.0.5, quote 1.0.47 et proc-macro2 1.0.107 : **estimation**, rien d'autre
ne devrait bouger. Le `--dry-run` du plan le vérifie.

## 2. Plan

Branche `ya-44-deny` depuis `main`, PR séparée vers `main`. Seul `Cargo.lock` change : aucune
modification de `Cargo.toml` ni de `deny.toml` (aucune exception), aucun build local. `cargo update`
résout le graphe de dépendances et réécrit `Cargo.lock` sans rien compiler ; il lit l'index de
crates.io.

1. Vérifier sans écrire :
   ```
   cargo update --dry-run -p serde_json --precise 1.0.157
   cargo update --dry-run -p serde --precise 1.0.230
   cargo update --dry-run -p pin-project-lite --precise 0.2.19
   ```
   Si une commande annonce un autre changement que ceux du tableau ci-dessous (par exemple syn ou
   une crate tierce), s'arrêter et le signaler avant d'écrire.
2. Écrire, dans cet ordre : les mêmes trois commandes sans `--dry-run`. `serde` entraîne
   `serde_core` (`=1.0.230`) et `serde_derive` (exigé `=1.0.230` par serde_core). Si
   `serde_derive` reste en 1.0.229, ajouter
   `cargo update -p serde_derive --precise 1.0.230`.
3. Contrôles locaux, sans build :
   - `git diff --stat` : `Cargo.lock` seul ;
   - `git diff Cargo.lock` : uniquement les versions et les sommes de contrôle des cinq paquets du
     tableau ;
   - relevé des versions par un script qui lit `Cargo.lock` (`tomllib`), noté dans la PR.
4. Commit `YA-00: ticket 44 : Cargo.lock, serde_json 1.0.157, serde 1.0.230, pin-project-lite 0.2.19`
   (préfixe du précédent `e7bbad09b`, « YA-00: url 2.5.9 pour RUSTSEC-2026-0592 (job deny) »), push,
   PR prête. La CI fait foi :
   - `deny` vert ;
   - tous les checks requis verts, en particulier les shards de test, clippy et la
     vérification croisée Windows. pin-project-lite 0.2.19 refuse des syntaxes que 0.2.17
     acceptait ; ses utilisateurs (tokio, hyper, tower, etc.) sont compilés là.
5. Après le merge, rebaser `ya-43-panneau-kernel` (PR #100) sur `main` pour que son `deny` passe.

Versions avant et après (après = cible du plan, à confirmer par le `--dry-run`) :

| Paquet | Avant (`Cargo.lock`) | Après |
|---|---|---|
| serde_json | 1.0.151 | 1.0.157 |
| serde | 1.0.229 (retirée) | 1.0.230 |
| serde_core | 1.0.229 (retirée) | 1.0.230 |
| serde_derive | 1.0.229 (retirée) | 1.0.230 |
| pin-project-lite | 0.2.17 (retirée) | 0.2.19 |

Hors du plan :
- aucune exception `[advisories] ignore` ni `allow-yanked` dans `deny.toml` ;
- pas de `cargo update` global : il bougerait d'autres paquets que ceux du constat.

Points ouverts :
- la date des retraits, que l'API de crates.io ne donne pas ;
- la raison exacte du retrait de serde 1.0.229 (hypothèse ci-dessus) ;
- **à décider** : le précédent `e7bbad09b` touchait aussi un fragment de changelog
  (`.changes/url-2-5-9-advisory-bump.md`) et une ligne de `docs/fork-changes.md`
  (`git show --stat e7bbad09b`). Le plan ci-dessus s'en tient à `Cargo.lock` seul, comme demandé.
  Le workflow `Changelog fragment` n'exige pas de fragment pour `Cargo.lock` : seuls les chemins
  `crates/`, `vendor/`, `install-rust.sh`, `prime-agent-runtime/` et `skills/` comptent
  (`.github/workflows/changelog-fragment.yml:40-45`). Reste à décider la ligne de
  `docs/fork-changes.md`.

## 3. Exécution (12/12/2026)

Décision de Yusuf (12/12/2026) : plan validé, avec, comme le précédent `e7bbad09b`, une ligne dans
`docs/fork-changes.md` et un fragment `.changes/`. Arrêt prévu si le `--dry-run` annonce un autre
changement que les cinq paquets du tableau.

**`--dry-run`** (`cargo 1.98.1`) :
- `cargo update --dry-run -p serde_json --precise 1.0.157` : `Updating serde_json v1.0.151 -> v1.0.157`, et aussi **`Adding foldhash v0.2.0`** ;
- `cargo update --dry-run -p serde --precise 1.0.230` : serde, serde_core et serde_derive 1.0.229 → 1.0.230 ;
- `cargo update --dry-run -p pin-project-lite --precise 0.2.19` : pin-project-lite 0.2.17 → 0.2.19.

Arrêt sur `foldhash`, puis décision de Yusuf (12/12/2026) : **foldhash 0.2.0 est accepté comme
sixième paquet**, sans autre changement. Raison :
- la fonction `preserve_order` de serde_json 1.0.157 vaut `["indexmap", "alloc", "dep:foldhash"]`, avec `foldhash ^0.2` en dépendance optionnelle, absente de 1.0.151 ([dépendances de 1.0.157](https://crates.io/api/v1/crates/serde_json/1.0.157/dependencies)) ;
- le workspace active `preserve_order` (`Cargo.toml:35`) ;
- aucune version de serde_json ne corrige RUSTSEC-2026-0649 et -0650 sans cet ajout.

foldhash 0.2.0 : licence Zlib, autorisée par `deny.toml` ; aucune dépendance normale ; non retirée ; aucun avis RustSec.

**Écriture** : les trois commandes sans `--dry-run`, dans l'ordre du plan. `git diff --stat` : `Cargo.lock` seul,
+18 / −11. Paquets avant et après (script `tomllib` sur `git show HEAD:Cargo.lock` et sur le fichier écrit) :

| Paquet | Avant | Après |
|---|---|---|
| serde_json | 1.0.151 | 1.0.157 |
| serde | 1.0.229 (retirée) | 1.0.230 |
| serde_core | 1.0.229 (retirée) | 1.0.230 |
| serde_derive | 1.0.229 (retirée) | 1.0.230 |
| pin-project-lite | 0.2.17 (retirée) | 0.2.19 |
| foldhash | 0.1.5 seule | 0.1.5 et 0.2.0 (ajout) |

Seule autre ligne du diff : la dépendance de hashbrown passe de `"foldhash"` à `"foldhash 0.1.5"`. Cargo
précise la version dès que deux versions coexistent.

**Upstream** : `upstream/main` (`35ca7fa93`, 12/12/2026) a les mêmes six versions, avec les mêmes sommes de
contrôle. Upstream a fait la montée en trois commits :
- `21bc7c01e` (#4414, pin-project-lite) ;
- `7b63251ee` (#4490, serde_json 1.0.154 → 1.0.157) ;
- `509fc1f1f` (#4517, serde).

Ils ne s'appliquent pas tels quels sur notre base (serde_json 1.0.151) ; le résultat sur ces paquets est le même.
