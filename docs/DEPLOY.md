# Déploiement

Deux options : Vercel (lien public, ce que la démo utilise) ou un serveur Node
quelconque. Aucune des deux ne demande de modifier le code.

## 1. Vercel

```bash
npx vercel login
npx vercel link              # choisir/créer le projet
npx vercel env add FIRMS_MAP_KEY production
npx vercel env add NODE_SHARED_SECRET production
npx vercel env add AUTH_SECRET production
npx vercel env add MONGODB_URI production
npx vercel env add MONGODB_DB production
npx vercel env add NEXT_PUBLIC_CARTO_KEY production
npx vercel --prod
```

`NEXT_PUBLIC_CARTO_KEY` doit aussi exister en *build* : c'est la seule variable
lue côté navigateur, elle est figée dans le bundle au moment du build. Si elle
change, il faut redéployer.

### Variables

| Variable | Requis | Rôle |
|---|---|---|
| `FIRMS_MAP_KEY` | oui pour le satellite | clé NASA FIRMS (gratuite) |
| `MONGODB_URI` | oui en production | état partagé entre instances |
| `MONGODB_DB` | non | défaut `tafat` |
| `AUTH_SECRET` | oui | HMAC des cookies de session |
| `NODE_SHARED_SECRET` | oui | secret partagé avec le nœud ESP32 |
| `NEXT_PUBLIC_CARTO_KEY` | non | fond de carte CARTO ; sans elle, repli Esri |
| `NEXT_PUBLIC_WS_URL` | non | transport WebSocket au lieu de SSE |

## 2. MongoDB Atlas

1. Cluster M0 gratuit, région la plus proche (Paris).
2. Database Access → utilisateur dédié, mot de passe long.
3. Network Access → `0.0.0.0/0` : les fonctions Vercel n'ont pas d'IP fixe.
   C'est acceptable pour une démo ; en production, un accès privé (VPC peering)
   ou un proxy est préférable.
4. Connection string `mongodb+srv://...` → `MONGODB_URI`.

Sans `MONGODB_URI`, l'application démarre en mémoire. Elle fonctionne, mais
chaque instance serverless a son propre état : un signalement écrit par une
lambda peut être invisible pour la lambda qui sert la console. C'est écrit dans
l'en-tête de l'application (`mémoire (dev)`) pour que personne ne s'y trompe.

## 3. Vérifier après déploiement

```bash
curl -s https://<domaine>/api/reports | head -c 200      # "store":"mongo"
curl -s https://<domaine>/api/firms?lat=36.68&lng=4.12   # "configured":true
curl -s -X POST https://<domaine>/api/simulate \
  -H 'content-type: application/json' -d '{"mode":"replay"}'
```

Le rejeu doit rendre `ignitions: 1`, `support: 3`, `precisionM` ≈ 50 m, et une
météo `open-meteo-archive:2025-07-24` (36,8 °C, FWI 41) — pas la pluie de
décembre.

## 4. Limites connues de l'hébergement

- **SSE** : le bus d'événements vit dans un processus. Sur Vercel, un événement
  émis par une lambda n'atteint pas les abonnés d'une autre. La console
  interroge donc l'API toutes les 15 s ; le direct reste un bonus, pas la
  source de vérité. Pour du multi-instance réel : Redis pub/sub ou WebSocket.
- **Durée des fonctions** : une connexion SSE est coupée par la plateforme ;
  `EventSource` se reconnecte seul.
- **Stockage des preuves vidéo** : la démo ne conserve que l'empreinte SHA-256
  et une vignette, jamais la vidéo. Un vrai déploiement doit passer par un
  stockage objet avec une politique de conservation.
