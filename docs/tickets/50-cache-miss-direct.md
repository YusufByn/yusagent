# Ticket 50 : misses de cache côté OpenAI, visibles en direct depuis la PR D (constat à faire)

Ouvert le 14/12/2026, sur une note de Yusuf faite au contrôle de la PR D du ticket 48 (`docs/tickets/48-design.md` §20.10).

## Observation (Yusuf, en direct, `openai-codex`)

Depuis la PR D, la barre sous la saisie et le bilan de Details montrent le cache de chaque requête, tel que le fournisseur le renvoie. Yusuf a vu :
- « cache 0 % » sur la **seconde requête du premier tour** d'une conversation ;
- « cache 0 % » sur la **requête d'un tour arrêté**.

## À relier

Le point ouvert « miss de cache en début de session côté serveur » : `docs/tickets/14-ya09-cache-miss.md`, « Cause retenue ». Il y est jugé probable, côté serveur, et déclenché par les petits prompts du début de session.

## Statut

Constat à faire, sans code. Ce n'est pas encore planifié.
