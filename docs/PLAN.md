# TAFAT — plan de construction

Décisions verrouillées, planning 6 h, angles morts. À lire avant de toucher au code.

## 1. Décisions verrouillées

| # | Décision | Choix | Conséquence |
|---|---|---|---|
| 1 | Utilisateur principal | **citoyen qui signale → console opérateur** | la carte publique et la file de tri sont deux onglets d'une seule page |
| 2 | Nouveauté | **C (supervision faible FIRMS) + D (risque météo) + B (triangulation)** | B est le « wow » visuel, C la réponse méthodo, D le contexte |
| 3 | Données d'entraînement | **rejeu d'un épisode réel + libellés manuels** | scénario daté du 24/07/2025 via Open-Meteo Archive, jamais présenté comme du temps réel |
| 4 | Modèle | **règles dures + régression logistique additive + LLM optionnel** | chaque facteur est affiché ; pas de boîte noire |
| 5 | Anti-bot | **5 heuristiques exposées dans l'UI** | bouton « attaque de bots » = moment de démo |
| 6 | Satellite | **FIRMS (points) + NASA GIBS (fond)** | pas de Sentinel-2 : revisite 5 jours, inutile pour un feu du jour |
| 7 | Transport | **SSE par défaut, WebSocket optionnel** | Vercel ne tient pas de WS ; `NEXT_PUBLIC_WS_URL` bascule |
| 8 | Hors réseau | **pré-chargement + PWA + sirène du nœud** | voir §4 |

## 2. Ce qui est déjà fait (itération 0)

- [x] Ingestion scorée, 15 facteurs, contributions visibles
- [x] Triangulation par relèvements (moindres carrés + précision calculée)
- [x] Météo Open-Meteo (temps réel **et** archive pour le rejeu)
- [x] FIRMS proxy + fond satellite GIBS
- [x] SSE live, file de tri, confirmation/rejet opérateur
- [x] Preuve vidéo 5 s + SHA-256 + détection de réutilisation
- [x] Distance téléphone↔point, précision GPS, refus hors Algérie
- [x] Alertes géofencées (rayon 25 km) + notification navigateur
- [x] Pack hors-ligne + service worker
- [x] Nœud ESP32 + verdict serveur + repli local
- [x] Scénario de rejeu + attaque de bots
- [x] MongoDB avec repli mémoire
- [x] Comptes e-mail + mot de passe scrypt, session HMAC, réputation par compte (`lib/auth.ts`, `lib/users.ts`)

## 3. Reste à faire (par ordre de valeur)

1. **File d'envoi hors-ligne** — mettre les signalements en IndexedDB et les rejouer à la reconnexion (aujourd'hui on affiche seulement un message).
2. **Web Push réel** (VAPID) — la notification actuelle n'existe que si l'onglet est ouvert.
3. **Polygones ADM1** — remplacer les centroïdes de wilaya par les limites officielles.
4. **Cône de propagation** — `spreadCone()` existe dans `lib/plume.ts`, pas encore dessiné sur la carte.
5. **Réentraînement réel** — collecter 200 signalements, labelliser avec FIRMS à ±2 km / 3 h, remplacer `lib/weights.json`.
6. **Révocation de session** — les sessions sont sans état : ajouter une table de jetons révoqués si le déploiement dépasse la démo.

## 4. Résilience hors réseau

Contrainte : un téléphone en zone morte ne reçoit rien. On ne promet donc pas la notification ; on livre trois garanties.

**a. Pousser avant la coupure.** Le risque (FWI-lite + foyers actifs) est connu des heures à l'avance. Au-delà d'un seuil, le serveur pré-charge un « pack danger » (foyers, refuges, numéros, carte) sur les appareils de la wilaya. Le pack est horodaté et l'UI affiche sa fraîcheur.

**b. Lire sans réseau.** Service worker : coquille applicative + dernières réponses API. Mode avion → l'app s'ouvre, affiche le dernier état connu et la date.

**c. Alerter sans téléphone.** Le nœud ESP32 déclenche sirène + relais sur seuil local. Extension : maillage **LoRa SX1276** + passerelle communale, indépendant du GSM.

Canaux de masse : SMS (le plus robuste en pratique), BLE/Wi-Fi Direct (relais de proche en proche, contraint sur iOS), diffusion cellulaire (⚠️ non déployée publiquement en Algérie à notre connaissance — ne pas la promettre sans source).

## 5. Anti-bot — les signaux exposés

| Signal | Ce qu'il tue | Où |
|---|---|---|
| Texte dupliqué | ferme de comptes qui copie-colle | `text_dup` |
| Vidéo déjà vue (SHA-256) | recyclage de la vidéo d'un autre feu | `video_reuse` (rejet dur) |
| Cadence du compte | inondation | `rate` |
| Distance téléphone↔point | « je signale depuis mon canapé » | `device_near` / `device_far` (rejet dur > 15 km) |
| Diversité des preuves | 16 fois la même histoire | `crowd` = textes **distincts**, pas nombre brut |
| Réputation du compte | cinquante comptes neufs | `account_trust` (0,15 à la création, monte avec les validations) |

Le point subtil : **la corroboration exige des preuves indépendantes**. Seize bots qui se citent ne font pas un témoin. C'est ce qui fait passer l'attaque de 16 signalements à 0 dans la file.

## 6. Planning 6 h (2 personnes)

| Heure | Dev A (données/ML/API) | Dev B (UI/carte/nœud) | Commit |
|---|---|---|---|
| 00:00 | schéma + `store` + scoring | layout + carte Leaflet | `feat: socle` |
| 00:45 | ingestion + météo | formulaire + géoloc | `feat: ingestion` |
| 01:30 | triangulation | file de tri + facteurs | `feat: tri` |
| 02:15 | FIRMS + risque | SSE + bandeau alerte | `feat: live` |
| 03:00 | scénario rejeu + bots | preuve vidéo | `feat: démo` |
| 03:45 | **intégration** (personne ne code seul) | idem | `chore: intégration` |
| 04:15 | durcissement + erreurs | PWA + pack hors-ligne | `fix:` |
| 05:00 | **déploiement** Vercel + Atlas, test mobile | README + captures | `docs:` |
| 05:30 | gel des fonctionnalités | répétition du pitch ×3 | — |

Règle : **déployer à 05:00, pas à 05:55.** Le poster exige une plateforme en ligne ; une démo locale ne compte pas.

## 7. Les trois questions qui font mal

1. **« Votre modèle, vous l'avez entraîné sur quoi ? »**
   → Sur aucune donnée réelle de signalements : elles n'existent pas publiquement. Les poids sont initialisés à partir de la physique du problème et régénérables par supervision faible FIRMS (`ml/train.py`). Nous préférons un modèle additif transparent, contestable par l'opérateur, à un réseau de neurones non vérifiable.
2. **« Un feu visible depuis la route, le satellite le voit-il ? »**
   → Souvent non, et c'est le point : FIRMS est un **témoin tardif** (≤ 3 h, 375 m). L'alerte précoce vient du riverain ; le satellite sert à confirmer et à corriger.
3. **« Et si personne ne signale ? »**
   → Le nœud de bord couvre les points fixes (col, entrée de village) et crie tout seul. Le système est un filet à trois mailles : citoyen, nœud, satellite.

## 8. Ce qu'on ne fera pas

- Pas de détection de feu par caméra (coût, angle mort, vie privée).
- Pas de prédiction de propagation physique (pente, combustibles) — hors périmètre 6 h, et une fausse carte d'évacuation tue.
- Pas de chiffres inventés : si une statistique n'est pas sourcée, elle n'est pas dans le pitch.
