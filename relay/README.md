# Relais Teams

Cloudflare Worker qui republie les posts du canal Teams (Power Automate → boîte mail → POP3) pour l'onglet Teams d'Epiplan, sans connexion Microsoft dans l'appli.

- `POST /register` (Bearer my.epitech.eu) : le Worker demande à `/auth/verify` qui appelle, vérifie la promo et la ville (`ALLOWED_PROMOTION`, `ALLOWED_CITY`), puis renvoie `{ "url": ".../messages?key=…" }`. Une nouvelle demande remplace la clé précédente.
- `GET /messages?key=…` (Bearer my.epitech.eu) : la clé doit appartenir au compte du Bearer.

Le KV `RELAY` ne garde que le hash des clés : `key:<sha256>` → login, `user:<login>` → `{ keyHash, created }`.

## Déployer

```sh
cd relay && npx wrangler deploy
```

## Révoquer une clé

```sh
npx wrangler kv key get --binding RELAY "user:prenom.nom@epitech.eu" --remote   # donne keyHash
npx wrangler kv key delete --binding RELAY "key:<keyHash>" --remote
npx wrangler kv key delete --binding RELAY "user:prenom.nom@epitech.eu" --remote
```
