# Polices embarquées (ticket 48, PR A)

Versions variables réduites au latin, licence SIL Open Font License 1.1 (notices : `*-OFL.txt`, embarquées dans le `.vsix`). Fichiers téléchargés le 12/12/2026 depuis le CDN de Fontsource (`https://cdn.jsdelivr.net/fontsource/fonts/<police>:vf@latest/latin-wght-normal.woff2`), notices depuis les paquets npm correspondants.

| Fichier | Paquet Fontsource | sha256 |
|---|---|---|
| `inter-latin-wght.woff2` | `@fontsource-variable/inter` 5.3.2 | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` |
| `geist-latin-wght.woff2` | `@fontsource-variable/geist` 5.3.1 | `19f9c92546aa300c312235e3125af1b81394d8db9a4bc4a425cd5b641d2d54e1` |
| `jetbrains-mono-latin-wght.woff2` | `@fontsource-variable/jetbrains-mono` 5.3.1 | `18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e` |

Chargées par `webview/ya-tokens.css` (`@font-face`), copiées par esbuild dans `dist/webview/`.
