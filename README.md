# TAFAT ⵜⴰⴼⴰⵜ — veille incendies

**Le citoyen est le capteur. Le satellite est le témoin. Le modèle décide qui croire.**

TAFAT transforme des signalements citoyens bruités (photos, rumeurs, fermes de bots) + la météo + les détections satellite en **une file de tri priorisée**, avec un point de foyer estimé, une précision en mètres et une explication bilingue (FR / AR) — puis renvoie le verdict à un nœud ESP32 qui peut alerter le village même sans réseau.

Projet hackathon **WEBLINE — CSI UMMTO**, Tizi Ouzou.

---

## 1. Le problème, en une phrase

En Algérie, le goulot d'étranglement n'est pas la détection : c'est **le tri**. Les signalements arrivent en photos Facebook, en notes vocales et en rumeurs, et aucune commune n'a d'outil pour décider lequel envoyer aux moyens.

Le satellite ne sauve pas cette situation : **FIRMS confirme un feu jusqu'à 3 h après le passage**, quand la fumée est déjà visible depuis la route. Le satellite est donc un **témoin**, pas une alarme. L'alarme, c'est le riverain.

## 2. Ce que fait le système

| Étage | Rôle |
|---|---|
| **Citoyen** | place un point sur la carte, décrit, filme 5 s (preuve scellée SHA-256), partage sa position |
| **Comptes** | e-mail + mot de passe (scrypt), session signée HMAC ; réputation qui monte avec l'ancienneté et les signalements validés |
| **Ingestion** | score de confiance 0–1 par modèle additif transparent, chaque facteur visible |
| **Anti-bot** | texte dupliqué, vidéo recyclée, cadence, GPS vs point, distance téléphone↔point, preuves indépendantes |
| **Triangulation** | relèvements (position du témoin → point du feu) résolus aux moindres carrés ; précision calculée depuis les résidus et la géométrie |
| **Satellite** | FIRMS VIIRS 375 m (clé gratuite) + fond NASA GIBS |
| **Météo** | Open-Meteo : température, HR, vent, pluie 24 h → FWI-lite |
| **Verdict** | niveau `calm / watch / alert / evac` renvoyé au nœud ESP32 |
| **Explication** | phrase FR + AR + actions concrètes (14 / 1021, évacuer, ne pas relayer) |

### Pourquoi ce n'est pas « encore un détecteur de feu »

1. **Le score est décomposé** : l'opérateur voit `Témoin à portée de vue +1.1`, `Texte dupliqué −1.5`, et peut contredire la machine.
2. **La triangulation est de la vraie géométrie** : moindres carrés sur des relèvements, avec `precisionM` calculée. Trois témoins alignés donnent ±300 m ; trois témoins répartis donnent ±50 m — et l'interface le dit.
3. **Le stockage est assumé** : en développement, mémoire ; en production, MongoDB. Le badge de l'en-tête indique lequel est actif.
4. **La résilience est un produit**, pas une note de bas de page (voir §7).
5. **La réputation se gagne** : un compte neuf vaut 0,15 et pèse `+0,05` dans le score ; il ne peut pas, à lui seul, faire passer un feu pour confirmé. Cinquante comptes créés en cinq minutes restent cinquante voix neuves — et la corroboration exige toujours des **preuves distinctes**.

---

## 3. Démarrage (60 secondes)

```bash
npm install
npm run dev          # http://localhost:3000
```

Sans aucune variable d'environnement, l'application tourne **en mémoire** : parfait pour une démo locale.

```bash
cp .env.example .env.local   # puis remplir
```

| Variable | Obligatoire | Effet |
|---|---|---|
| `MONGODB_URI` | non | active MongoDB ; sinon store mémoire |
| `MONGODB_DB` | non | défaut `tafat` |
| `FIRMS_MAP_KEY` | non | active la confirmation satellite (sinon l'UI affiche « clé absente », elle ne simule rien) |
| `NODE_SHARED_SECRET` | recommandé | secret exigé du nœud ESP32 |
| `AUTH_SECRET` | production | clé HMAC des sessions ; sans elle, un secret de dev public est utilisé |
| `NEXT_PUBLIC_CARTO_KEY` | non | fond de carte CARTO ; sans clé, repli automatique sur Esri Dark Gray |
| `NEXT_PUBLIC_WS_URL` | non | bascule le client sur le transport WebSocket (sinon SSE) |

Clé FIRMS gratuite : <https://firms.modaps.eosdis.nasa.gov/api/map_key/>

---

## 4. Scénario de démonstration (90 secondes)

Onglet **Opérations** → *Banc de démonstration*.

1. **Rejouer un scénario** — trois témoins placés autour d'un point, avec les conditions réelles du **24 juillet 2025** (Open-Meteo Archive). Leurs relèvements se croisent : un foyer apparaît avec `support = 3` et `±51 m`.
2. **Attaque de bots** — 16 comptes, une seule phrase, aucune preuve, téléphone à 4 km : **16/16 rejetés**. Le compteur « Bots » monte, la file ne bouge pas.
3. **Un faux signalement isolé** est rejeté dans le même lot (score 0,01) — le système ne dit pas oui à tout.
4. **Confirmer** un foyer dans la file → bandeau d'alerte + notification si vous êtes à moins de 25 km.
5. **Expliquer** → phrase française puis arabe, avec les facteurs et les numéros à appeler.

Puis onglet **Citoyen** → *Créer un compte* → e-mail + mot de passe (8 caractères). Le chip d'en-tête affiche la réputation ; un compte neuf pèse presque rien, un compte ancien et validé pèse plus lourd.

Puis *Signaler un feu* → toucher la carte → filmer 5 s → envoyer.

---

## 5. API

| Route | Méthode | Rôle |
|---|---|---|
| `/api/reports` | `GET` / `POST` | liste + ingestion scorée |
| `/api/reports/:id` | `GET` / `PATCH` | détail, confirmation/rejet opérateur |
| `/api/auth/register` | `POST` | création de compte + session |
| `/api/auth/login` | `POST` | connexion (throttle 10 essais / 5 min) |
| `/api/auth/logout` | `POST` | efface le cookie de session |
| `/api/auth/me` | `GET` | profil public + réputation |
| `/api/stream` | `GET` | SSE : `report`, `ignition`, `status` |
| `/api/risk?lat&lng[&date]` | `GET` | météo + FWI-lite + incidents ouverts |
| `/api/firms?w&s&e&n&days` | `GET` | détections VIIRS (proxy, clé côté serveur) |
| `/api/alerts?lat&lng&r` | `GET` | alertes confirmées dans un rayon |
| `/api/node` | `POST` | ingestion ESP32 → verdict `calm/watch/alert/evac` |
| `/api/simulate` | `POST` | `{mode:"replay"|"bot"}` — banc de démo |
| `/api/assistant` | `POST` | explication FR/AR + actions |

Exemple nœud :

```bash
curl -X POST http://localhost:3000/api/node \
  -H "content-type: application/json" \
  -H "x-node-secret: change-me" \
  -d '{"nodeId":"n1","smoke":700,"tempC":33,"rh":22,"lux":40,"lat":36.68,"lng":4.12}'
```

---

## 6. Nœud ESP32 / Wokwi

`firmware/tafat_node.ino` — MQ2 (simulé par un potentiomètre sous Wokwi), DHT22, LDR, buzzer, 2 LED, relais.

| Composant | Broche |
|---|---|
| MQ2 / potentiomètre (AO) | GPIO34 |
| DHT22 (SDA) | GPIO15 |
| LDR (AO) | GPIO35 |
| Buzzer | GPIO25 |
| LED verte / rouge | GPIO26 / GPIO27 |
| Relais | GPIO32 |

Le nœud poste toutes les 5 s, applique le niveau reçu, et **retombe sur des seuils locaux** si le Wi-Fi tombe (fumée > 650 → alerte, > 800 → évacuation). C'est le point clé : le village n'attend pas le serveur pour entendre la sirène.

Sous Wokwi, `API_HOST` doit pointer vers votre machine via `host.wokwi.internal`.

---

## 7. Résilience hors réseau — la vraie réponse

Un feu coupe souvent le réseau **avant** d'atteindre les habitations. On ne peut pas garantir qu'un téléphone en zone morte reçoive une alerte ; on peut garantir trois choses :

1. **Pousser avant la coupure.** Dès que le risque franchit un seuil, le serveur pré-charge sur les appareils de la wilaya un « pack danger » : derniers foyers, refuges, numéros, carte. Le bouton *Télécharger le pack hors-ligne* implémente déjà le principe (cache service worker + `localStorage`, horodaté, jamais présenté comme temps réel).
2. **Écrire sans réseau.** Un signalement envoyé sans réseau est mis en file dans IndexedDB et rejoué dès le retour du signal ; en lecture, la PWA garde la dernière réponse API et affiche sa fraîcheur.
3. **Alerter sans téléphone.** Le nœud ESP32 est autonome : sirène + relais. Pour la portée, la suite est un maillage **LoRa (SX1276)** avec une passerelle communale — indépendant du réseau mobile.

Canaux complémentaires étudiés : SMS (seul canal de masse qui survit à un réseau dégradé), BLE/Wi-Fi Direct pour un relais de proche en proche (limité sur iOS), et diffusion cellulaire (non déployée publiquement en Algérie à notre connaissance — à vérifier avant de la promettre).

---

## 8. Honnêteté technique (à dire au jury avant qu'il ne le demande)

- **FWI-lite** ≠ indice canadien officiel. Formule simplifiée, assumée dans l'interface.
- **MQ2** n'est pas un détecteur de feu certifié (EN 54) : c'est une couche de pré-alarme.
- **Wilayas** : centroïdes approximatifs, pas les limites officielles ADM1. Remplacer par le GeoJSON officiel avant de promettre une précision administrative.
- **FIRMS** : 375 m, latence typique < 3 h après passage ; ce n'est pas du temps réel et ça ne voit pas un feu de 20 m².
- **SSE** : fonctionne partout (Vercel inclus) mais chaque instance garde ses abonnés en mémoire. Pour du multi-instance, Redis pub/sub ou le transport WebSocket (`NEXT_PUBLIC_WS_URL`).
- **Poids du modèle** : `lib/weights.json` est initialisé à la main puis régénérable par `ml/train.py` (supervision faible). Sans jeu de données réel, c'est une hypothèse, pas une preuve.
- **Sessions** : signées HMAC, sans état côté serveur — se déconnecter efface le cookie, mais un cookie volé reste valide jusqu'à expiration (30 j). Pas de révocation serveur ni de vérification d'e-mail dans cette démo ; la réputation et le throttle compensent, ils ne remplacent pas un vrai fournisseur d'identité.
- **File hors-ligne** : un signalement peut partir longtemps après l'observation ; il est alors noté avec la météo de l'envoi, pas celle du moment où le feu a été vu. L'interface le dit, elle ne prétend pas que le délai n'existe pas.

---

## 9. Structure

```
app/            pages + routes API
components/     Console, FireMap (Leaflet), ReportSheet (vidéo), OpsQueue, AuthPanel
lib/            geo, plume (triangulation), scoring, weather, store, ingest, i18n, auth, users, offlineQueue
firmware/       nœud ESP32
ml/train.py     régénération des poids (supervision faible FIRMS)
docs/PLAN.md    décisions, planning 6 h, angles morts
public/         service worker, manifest, icône
```

## 10. Sources

- Incendies 2025 : <https://atlas-mag.net/fr/articles/lalgerie-enregistre-plus-de-800-incendies-en-2025>
- FIRMS API : <https://firms.modaps.eosdis.nasa.gov/api/area/>
- Open-Meteo (offre gratuite) : <https://open-meteo.com/en/pricing>
- NASA GIBS : <https://gibs.earthdata.nasa.gov/>
- Wokwi parts : <https://docs.wokwi.com/parts/wokwi-dht22>

---

**TAFAT** — *tafat* signifie « feu » en tamazight. Fait à Tizi Ouzou, pour Tizi Ouzou.
