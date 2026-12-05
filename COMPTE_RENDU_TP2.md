# Rapport détaillé – TP 2 : Application web de suivi GPS en temps réel avec géorepérage

**Établissement :** Institut National Polytechnique Félix Houphouët-Boigny (INP-HB) – Yamoussoukro  
**Filière / Niveau :** EIT-3  
**Module :** Système informatique de géolocalisation (Annexe B – TP 2, pages 65–66)  
**Dépôt GitHub :** https://github.com/manou-crypto/tp2-geolocalisation  
**Déploiement Frontend (HTTPS) :** https://tp2-geolocalisation.vercel.app  

---

## 1. Contexte et objectifs du TP

Ce travail pratique vise à concevoir et déployer une chaîne complète de **géolocalisation temps réel avec géorepérage (*geofencing*)**, allant de l'acquisition de la position sur un terminal mobile jusqu'à sa supervision cartographique en direct.

Les objectifs fonctionnels et techniques couverts sont les suivants :
1. **Collecter** la position d'un terminal (smartphone ou navigateur) à l'aide de l'API Web Geolocation (`watchPosition` en haute précision).
2. **Transmettre** les mesures en HTTP `POST` (JSON) vers une API Python **FastAPI** sécurisée par validation **Pydantic** et filtrage de qualité (`précision ≤ 50 m`).
3. **Stocker** les positions horodatées dans une base de données **SQLite** et exposer la trace journalière au format **GeoJSON (`LineString`)**.
4. **Détecter** automatiquement les franchissements d'une enceinte polygonale côté serveur (algorithme du **lancer de rayon**) avec une règle d'**hystérésis à deux positions consécutives** pour éviter les fausses alertes.
5. **Superviser** en temps réel la position, la trajectoire et les alertes `ENTREE` / `SORTIE` sur une carte **Leaflet** alimentée par **WebSocket** (`/ws/suivi`).

---

## 2. Architecture générale du système

### 2.1 Choix d'une architecture hybride Next.js + Python FastAPI

Afin de respecter strictement l'énoncé (toute la logique serveur en **Python**) tout en facilitant l'accès **HTTPS** requis par l'API Geolocation sur smartphone, le projet est structuré en deux couches complémentaires :

- **Frontend Next.js 16 (App Router, TypeScript, Tailwind CSS, Leaflet)** à la racine du dépôt, hébergé en **HTTPS** sur **Vercel**. Il remplace les pages statiques `emetteur.html` et `suivi.html` par des routes dédiées (`/emetteur` et `/suivi`) et une barre de configuration dynamique de l'URL de l'API Python.
- **Backend Python FastAPI (`backend/`)** exécuté avec **Uvicorn**. Il conserve l'intégralité du traitement métier : validation Pydantic, persistance SQLite, calcul de géorepérage par lancer de rayon, gestion d'état par terminal et serveur WebSocket `/ws/suivi` (un serveur WebSocket persistant et un fichier SQLite local ne pouvant pas fonctionner de manière persistante en mode serverless pur sur Vercel).

### 2.2 Schéma d'architecture et flux de données

```mermaid
flowchart LR
    Phone["Terminal mobile<br/>Next.js /emetteur<br/>(watchPosition)"]
    API["Backend Python FastAPI<br/>(backend/main.py)"]
    DB[("Base SQLite<br/>suivi_gps.db")]
    Geo["Moteur de géorepérage<br/>(backend/geofence.py)<br/>Lancer de rayon + Hystérésis"]
    Sup["Supervision PC<br/>Next.js /suivi<br/>(Carte Leaflet + Alertes)"]

    Phone -- "POST /api/positions (JSON)" --> API
    API -- "Validation Pydantic + précision <= 50 m" --> DB
    API -- "Test d'appartenance (lat, lon)" --> Geo
    Geo -- "État confirmé + ENTREE / SORTIE" --> DB
    API -- "WebSocket /ws/suivi (positions + alertes)" --> Sup
    Sup -- "GET /api/positions/{device_id} (GeoJSON)" --> API
```

### 2.3 Inventaire des composants réalisés

| Couche | Fichier | Rôle principal |
| :--- | :--- | :--- |
| Backend Python | `backend/main.py` | Application FastAPI, modèle `Position`, routes REST, diffusion WebSocket `/ws/suivi`, CORS + *Private Network Access*. |
| Backend Python | `backend/database.py` | Initialisation SQLite (`position`, `geofence_state`, `geofence_event`, `geofence_config`) et requêtes journalières. |
| Backend Python | `backend/geofence.py` | Polygone par défaut (INP-HB Site Centre), fonction `dans_polygone` (lancer de rayon) et classe `EtatTerminal` (hystérésis 2 pts). |
| Backend Python | `backend/simuler_trajet.py` | Script CLI simulant un smartphone sortant puis rentrant dans l'enceinte. |
| Backend Python | `backend/test_main.py` | Suite de tests automatisés `pytest` (géorepérage, validation, rejet `> 50 m`, GeoJSON, WebSocket, CORS PNA). |
| Frontend Next.js | `src/app/page.tsx` | Page d'accueil présentant l'architecture, l'état de santé du backend (`/api/health`) et le lien Swagger `/docs`. |
| Frontend Next.js | `src/app/emetteur/page.tsx` | Émetteur GPS mobile (`watchPosition`, gestion des 3 erreurs Geolocation, compteurs, centrage de zone). |
| Frontend Next.js | `src/app/suivi/page.tsx` | Tableau de bord temps réel (WebSocket + repli HTTP 2 s, bandeau d'alerte, sélecteur de site INP-HB, simulation). |
| Frontend Next.js | `src/components/CarteSuivi.tsx` | Composant client Leaflet (tuiles OpenStreetMap, polygone, polylignes, marqueurs dynamiques et popups). |
| Frontend Next.js | `src/components/Navbar.tsx` & `src/lib/api.ts` | Navigation, types TypeScript et configuration à chaud de l'URL backend (`NEXT_PUBLIC_API_URL` ou `localStorage`). |

---

## 3. Partie 1 – API de réception, validation et stockage

### 3.1 Modèle de données SQLite (`backend/database.py`)

Conformément à la partie 1.1 du TP, la table principale `position` stocke chaque mesure validée :

```sql
CREATE TABLE IF NOT EXISTS position (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    ts        TEXT NOT NULL,
    lat       REAL NOT NULL,
    lon       REAL NOT NULL,
    accuracy  REAL NOT NULL,
    speed     REAL
);
CREATE INDEX IF NOT EXISTS idx_position_device_ts ON position (device_id, ts);
```

Trois tables complémentaires assurent la persistance du géorepérage entre deux redémarrages du serveur :
- `geofence_state(device_id, etat_confirme, etat_candidat, compteur_candidat, updated_at)` : mémorise l'état confirmé et le compteur d'hystérésis de chaque terminal ;
- `geofence_event(id, device_id, ts, evenement, zone_nom, lat, lon)` : journalise chaque événement confirmé (`ENTREE` ou `SORTIE`) ;
- `geofence_config(id, nom, centre, polygone)` : stocke l'enceinte active en JSON.

> **Équivalence PostGIS :** dans un déploiement PostgreSQL/PostGIS, les colonnes `lat` et `lon` seraient remplacées par une colonne `geom GEOGRAPHY(POINT, 4326)` indexée en `GiST`, permettant l'export direct via `ST_AsGeoJSON(ST_MakeLine(geom::geometry ORDER BY ts))` et le géorepérage via `ST_Intersects`.

### 3.2 Validation Pydantic et filtrage de précision (`backend/main.py`)

Le modèle `Position` impose les bornes géographiques et de qualité dès la désérialisation JSON :
- `device_id` : chaîne non vide (`1` à `64` caractères) ;
- `ts` : objet `datetime`, normalisé en chaîne ISO 8601 UTC terminée par `Z` ;
- `lat` : flottant contraint dans `[-90, 90]` ;
- `lon` : flottant contraint dans `[-180, 180]` ;
- `accuracy` : flottant strictement positif (`gt=0`) ;
- `speed` : flottant optionnel (`ge=0`), exprimé en **km/h**.

Dans la route `POST /api/positions`, un contrôle métier rejette toute mesure dont `accuracy > 50.0 m` en retournant un statut **HTTP `422 Unprocessable Content`** avec un message explicite, sans l'insérer en base ni la diffuser sur WebSocket.

### 3.3 Inventaire des routes de l'API

| Méthode / Protocole | Route | Description |
| :--- | :--- | :--- |
| `POST` | `/api/positions` | Valide, filtre (`accuracy <= 50 m`), enregistre la position, évalue le géorepérage et diffuse par WebSocket. |
| `GET` | `/api/positions/{device_id}` | Renvoie les positions de la journée (UTC, paramètre `?date=AAAA-MM-JJ` optionnel) au format **GeoJSON `Feature` (`LineString`)** avec coordonnées `[lon, lat]`. |
| `WS` | `/ws/suivi` | Flux WebSocket diffusant en temps réel les nouvelles positions, alertes `ENTREE`/`SORTIE` et mises à jour de zone. |
| `GET` | `/api/devices` | Liste les terminaux actifs de la journée avec leur dernière position et leur état de zone. |
| `GET` / `PUT` | `/api/geofence` | Lit ou met à jour dynamiquement le polygone d'enceinte côté serveur. |
| `POST` | `/api/geofence/reinitialiser` | Restaure l'enceinte par défaut (INP-HB Site Centre). |
| `GET` | `/api/evenements` | Renvoie l'historique des alertes confirmées (`ENTREE` / `SORTIE`). |
| `POST` | `/api/simuler/{device_id}` | Rejoue un trajet de 8 points (incluant un faux rebond hors zone, une `SORTIE` confirmée puis une `ENTREE` confirmée). |
| `GET` | `/api/health` & `/docs` | État du service (nombre de clients WS) et interface interactive Swagger/OpenAPI. |

---

## 4. Partie 2 – Émetteur mobile (`src/app/emetteur/page.tsx`)

La page `/emetteur` reproduit et modernise `emetteur.html` :
1. **Interface claire :** champ de saisie `Identifiant du terminal` (verrouillé pendant le suivi), boutons **Démarrer** et **Arrêter**, compteurs de positions **transmises** et **rejetées (`> 50 m` / erreurs)**, précision courante et carte récapitulative de la dernière position acceptée (latitude, longitude, vitesse en km/h, horodatage UTC, état par rapport à l'enceinte).
2. **Acquisition haute précision :** lancement de `navigator.geolocation.watchPosition` avec `{ enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }`, arrêt propre par `clearWatch` au clic sur **Arrêter** ou au démontage du composant React. La vitesse fournie par l'API (`coords.speed` en `m/s`) est convertie en `km/h` (`× 3,6`).
3. **Gestion exhaustive des 3 codes d'erreur Geolocation :**
   - **Code 1 (`PERMISSION_DENIED`) :** autorisation refusée par l'utilisateur (rappel de l'exigence HTTPS).
   - **Code 2 (`POSITION_UNAVAILABLE`) :** position indisponible (signal GNSS/réseau insuffisant).
   - **Code 3 (`TIMEOUT`) :** délai maximal d'acquisition dépassé.
4. **Aide aux essais terrain :** un bouton **Centrer la zone sur ma position** appelle `PUT /api/geofence` pour créer une enceinte carrée (`±275 m`) autour de la position réelle de l'utilisateur si celui-ci teste le TP hors du campus par défaut.

---

## 5. Partie 3 – Supervision temps réel (`src/app/suivi/page.tsx` et `CarteSuivi.tsx`)

### 5.1 Carte interactive Leaflet sous Next.js

Leaflet manipulant directement le DOM (`window`), le composant `CarteSuivi` est importé dynamiquement via `next/dynamic(..., { ssr: false })` afin d'éviter toute erreur de rendu serveur lors du build Next.js/Vercel.

À l'ouverture de `/suivi` :
- la carte charge le fond **OpenStreetMap**, trace le polygone de l'enceinte en vert pointillé (`L.polygon`) et recadre automatiquement la vue (`fitBounds`) ;
- les traces de la journée des terminaux actifs sont chargées via `GET /api/positions/{device_id}` (inversion automatique `[lon, lat]` GeoJSON → `[lat, lon]` Leaflet) ;
- chaque terminal est représenté par une polyligne bleue (`L.polyline`) et un marqueur circulaire (`L.circleMarker`, bleu à l'intérieur de la zone, rouge à l'extérieur) doté d'une **popup** affichant l'identifiant, l'heure locale, la vitesse en km/h, la précision et l'état de zone.

### 5.2 Diffusion WebSocket et résilience réseau

Le client ouvre une connexion sur `/ws/suivi` (`ws://` en HTTP local, `wss://` en HTTPS) et traite trois types de trames JSON :
- `{"type": "position", ...}` : met à jour le marqueur et prolonge instantanément la polyligne ;
- `{"type": "alerte", "evenement": "SORTIE" | "ENTREE", ...}` : affiche le **bandeau d'alerte** en haut de page (rouge pour `SORTIE`, vert pour `ENTREE`) et alimente le journal des alertes ;
- `{"type": "geofence", ...}` : redessine l'enceinte en direct si elle a été modifiée.

Deux mécanismes de robustesse ont été ajoutés suite aux essais sur navigateur :
- **Reconnexion automatique WebSocket** (toutes les 4 s) et **repli automatique en polling HTTP (toutes les 2 s)** si le navigateur bloque `ws://` depuis une origine `https://` ;
- **Activation de `allow_private_network=True`** dans le middleware CORS de FastAPI (Starlette 1.10+), indispensable pour autoriser le pré-contrôle *Private Network Access* (`Access-Control-Request-Private-Network: true`) envoyé par Edge/Chrome.

---

## 6. Partie 4 – Géorepérage côté serveur (`backend/geofence.py`)

### 6.1 Définition de l'enceinte polygonale

L'enceinte par défaut couvre l'**INP-HB Site Centre (Yamoussoukro)** autour du point `(6,87919° N ; -5,23036° W)` :

```python
ZONE_PAR_DEFAUT = {
    "nom": "INP-HB Site Centre (Yamoussoukro)",
    "centre": [6.87919, -5.23036],
    "polygone": [
        [6.8760, -5.2340],  # Sud-Ouest
        [6.8760, -5.2265],  # Sud-Est
        [6.8825, -5.2265],  # Nord-Est
        [6.8825, -5.2340],  # Nord-Ouest
    ],
}
```

Un sélecteur intégré dans `/suivi` permet également de basculer en un clic sur **INP-HB Site Nord / ESA** (`6,88845° N ; -5,22427° W`) ou **INP-HB Site Sud / ENSTP** (`6,86650° N ; -5,23700° W`).

### 6.2 Algorithme du lancer de rayon (*ray-casting*)

La fonction `dans_polygone(lat, lon, polygone)` trace une demi-droite horizontale vers l'Est depuis le point `(lat, lon)` et compte le nombre d'arêtes du polygone qu'elle traverse. Pour chaque arête reliant `(yi, xi)` à `(yj, xj)` :
- si l'arête encadre `lat` (`(yi > lat) != (yj > lat)`), on calcule la longitude d'intersection :
  $$x_{\text{inter}} = \frac{(x_j - x_i) \cdot (\text{lat} - y_i)}{y_j - y_i} + x_i$$
- si $\text{lon} < x_{\text{inter}}$, on inverse le booléen `dedans`.

Un nombre impair d'intersections indique un point intérieur ; un nombre pair indique un point extérieur. Cette approximation plane est précise pour une enceinte de quelques centaines de mètres à quelques kilomètres.

### 6.3 Détection de transitions avec hystérésis à 2 positions consécutives

```mermaid
stateDiagram-v2
    [*] --> Dedans : 1re position dedans
    [*] --> Dehors : 1re position dehors

    Dedans --> CandidatDehors : 1re pos. dehors (compteur = 1)
    CandidatDehors --> Dedans : pos. dedans (faux rebond ignoré)
    CandidatDehors --> Dehors : 2e pos. dehors consécutive -> Alerte SORTIE

    Dehors --> CandidatDedans : 1re pos. dedans (compteur = 1)
    CandidatDedans --> Dehors : pos. dehors (faux rebond ignoré)
    CandidatDedans --> Dedans : 2e pos. dedans consécutive -> Alerte ENTREE
```

Cette logique, implémentée dans `EtatTerminal.mettre_a_jour()`, empêche qu'une unique mesure bruitée à la frontière du campus ne génère une fausse alerte suivie d'une alerte inverse quelques secondes plus tard.

---

## 7. Tests, résultats observés et déploiement

### 7.1 Tests automatisés (Backend & Frontend)

- **Backend Python (`pytest test_main.py -v`) :** **3/3 tests réussis** :
  - `test_dans_polygone_carre_et_inphb` : validation du lancer de rayon sur un carré de référence (Exercice 6.4) et sur le polygone INP-HB.
  - `test_hysteresis_deux_positions_consecutives` : validation exacte de la séquence de l'Exercice 6.5 (suppression d'un rebond isolé, émission de `ENTREE` puis `SORTIE` uniquement après 2 points consécutifs).
  - `test_api_validation_stockage_geojson_georeperage_et_websocket` : vérification du rejet `422` pour `lat > 90`, `accuracy = 0` et `accuracy = 68 m > 50 m`, réception WebSocket en direct de l'événement `SORTIE`, format GeoJSON `LineString` et réponse `200 OK` au préflight *Private Network Access*.
- **Frontend Next.js (`npm run lint` et `npm run build`) :** 0 erreur ESLint et compilation production Next.js 16.4.6 validée (`/`, `/emetteur`, `/suivi`).

### 7.2 Résultat d'une simulation complète en direct (`simuler_trajet.py`)

Exécution réelle observée contre le serveur Uvicorn actif (zone sélectionnée : *INP-HB Site Sud / ENSTP*, terminal `SIM-VERIF`) :

| Étape | Statut HTTP | `dedans_brut` (mesuré) | `dedans` (confirmé) | Événement émis | Interprétation |
| :---: | :---: | :---: | :---: | :---: | :--- |
| 1/6 | 200 | `True` | `True` | `None` | Initialisation de l'état dans la zone |
| 2/6 | 200 | `True` | `True` | `None` | Déplacement à l'intérieur |
| 3/6 | 200 | `False` | `True` | `None` | 1ʳᵉ mesure hors zone (en attente de confirmation) |
| 4/6 | 200 | `False` | `False` | **`SORTIE`** | 2ᵉ mesure consécutive hors zone → alerte diffusée |
| 5/6 | 200 | `True` | `False` | `None` | 1ʳᵉ mesure de retour (en attente de confirmation) |
| 6/6 | 200 | `True` | `True` | **`ENTREE`** | 2ᵉ mesure consécutive dans la zone → alerte diffusée |

### 7.3 Déploiement et contraintes réseau constatées

- Le dépôt est versionné sur GitHub (`https://github.com/manou-crypto/tp2-geolocalisation`, branche `main`) et déployé automatiquement en production **HTTPS** sur **Vercel** (`https://tp2-geolocalisation.vercel.app`).
- **Observation pratique sur Microsoft Edge :** lorsqu'on ouvre la page publique `https://tp2-geolocalisation.vercel.app` et qu'on tente d'appeler un backend local non chiffré `http://127.0.0.1:8000`, le navigateur bloque la requête en amont (politique *Mixed Content* / accès réseau local depuis HTTPS). Deux modes de fonctionnement répondent proprement à cette contrainte :
  1. **Essai local sur PC :** utiliser le frontend local `http://localhost:3000` face au backend `http://127.0.0.1:8000` (WebSocket et Geolocation actifs sans blocage).
  2. **Essai sur smartphone via Vercel HTTPS :** exposer le port `8000` via un tunnel HTTPS/WSS (`cloudflared tunnel --url http://127.0.0.1:8000`) et renseigner l'URL `https://....trycloudflare.com` via le bouton **Configurer** (ou `NEXT_PUBLIC_API_URL` sur Vercel).

---

## 8. Analyse critique (exigences du compte rendu, page 66)

### 8.1 Précision observée et comportement en intérieur

Lors des essais réels sur poste fixe connecté au réseau Wi-Fi en intérieur, l'API Geolocation a renvoyé une précision estimée de **`212,0 m`**, immédiatement rejetée par l'API FastAPI avec le code **HTTP `422`** (`Position rejetée : précision 212.0 m supérieure au seuil maximal de 50 m`).

Cette observation illustre concrètement le comportement des systèmes de positionnement en intérieur :
- Les signaux satellites GNSS (très faibles, autour de `-130 dBm`) sont fortement atténués ou réfléchis par les murs et toitures (phénomène de **multitrajet**).
- En l'absence de fix satellite fiable, le navigateur bascule sur une estimation par points d'accès Wi-Fi ou adresse IP/cellule réseau, dont l'incertitude varie couramment de **30 m à plusieurs centaines de mètres**.
- À l'extérieur, à ciel dégagé, un smartphone équipé d'un récepteur GNSS multi-constellations (GPS + Galileo + GLONASS) assisté (A-GPS) atteint généralement **3 à 15 m** de précision, passant aisément sous le seuil des `50 m`.
- Le couplage **filtre de précision (`<= 50 m`) + hystérésis à 2 positions** s'avère donc essentiel pour garantir la fiabilité du géorepérage.

### 8.2 Consommation de batterie

L'activation conjointe de `watchPosition` et de `enableHighAccuracy: true` sollicite en permanence la puce GNSS du smartphone ainsi que la radio réseau (4G/Wi-Fi) pour chaque requête `POST` HTTP. Par rapport à une localisation ponctuelle ou basse consommation, l'impact énergétique est important. En production, on réduit cette consommation en adaptant la fréquence d'envoi à la vitesse (ex. 1 point toutes les 15 s en mouvement, 1 point toutes les 5 à 10 min à l'arrêt) et en regroupant éventuellement les envois.

### 8.3 Limites d'une page web pour le suivi en arrière-plan

Même servie en HTTPS sur Vercel, une application web reste soumise aux restrictions strictes des navigateurs mobiles (Chrome sur Android, Safari sur iOS) :
- Dès que l'écran du smartphone s'éteint ou que l'utilisateur change d'application, le système d'exploitation **suspend l'exécution JavaScript** de l'onglet afin de préserver la batterie et la vie privée.
- Le flux `watchPosition` s'interrompt alors jusqu'à la réouverture de la page.
- Par conséquent, une page web convient parfaitement à un prototype pédagogique ou à un suivi ponctuel écran allumé, mais un suivi continu en production (flotte de véhicules, sécurité) nécessite soit un **traceur matériel dédié** (module GNSS + GSM/MQTT), soit une **application mobile native** (Android avec *Foreground Service* et permission `ACCESS_BACKGROUND_LOCATION`, iOS *Core Location* « Toujours », ou Flutter).

### 8.4 Sécurité et cadre réglementaire

Dans une mise en production réelle (notamment vis-à-vis de la loi ivoirienne n° 2013-450 sur la protection des données à caractère personnel), il conviendrait d'ajouter :
- une **authentification** des terminaux et des superviseurs (jetons JWT ou clés API) pour empêcher l'usurpation de `device_id` ;
- un chiffrement **HTTPS / WSS** systématique de bout en bout ;
- l'information des utilisateurs, un mode « vie privée » hors horaires de service et une politique de **purge automatique** de la table `position` au-delà de la durée de conservation nécessaire.

---

## 9. Conclusion

L'ensemble des fonctionnalités demandées pour le TP 2 a été implémenté, testé et validé de bout en bout : réception et filtrage des positions en Python FastAPI, stockage SQLite et export GeoJSON, géorepérage par lancer de rayon avec hystérésis à 2 positions, diffusion temps réel par WebSocket et interface cartographique Leaflet développée avec Next.js et déployée sur Vercel. Les essais réels ont permis de vérifier aussi bien le comportement nominal (simulation de sortie/entrée de zone) que les contraintes concrètes du positionnement web (rejet à `212 m` en intérieur, exigence HTTPS/WSS et limites du suivi en arrière-plan).
