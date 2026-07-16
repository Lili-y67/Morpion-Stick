# Déploiement Railway

Cette base est prête pour Railway avec `railway.json`.

## Variables

À configurer dans Railway :

- `SESSION_SECRET` : une longue chaîne aléatoire.
- `DATA_DIR` : optionnel. Si un volume Railway est attaché, le serveur utilise automatiquement `RAILWAY_VOLUME_MOUNT_PATH`.

`PORT` est fourni par Railway automatiquement, le serveur l'utilise déjà.

## Persistance des comptes

Le jeu stocke actuellement les comptes, stats et leaderboard dans `users.json`.

Pour éviter de perdre les données après un redéploiement :

1. Créer un volume Railway.
2. L'attacher au service.
3. Monter le volume par exemple sur `/data`.
4. Ne pas définir `DATA_DIR`, ou définir `DATA_DIR=/data`.

Plus tard, on pourra remplacer ce JSON par PostgreSQL pour un vrai mode production.

## Commandes

Local :

```bash
npm install
npm run dev
```

Railway :

```bash
npm start
```

Healthcheck :

```text
/api/health
```

## Notes

- `railway.json` force `npm ci`, `npm start`, un healthcheck et une politique de restart.
- Discord OAuth reste préparé côté routes, mais il faudra ajouter les variables Discord quand on le branche vraiment.
