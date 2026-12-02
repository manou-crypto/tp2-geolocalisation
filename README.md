# TP 2 – Application web de suivi GPS temps réel avec géorepérage

Implémentation du **TP 2 (Annexe B, pages 65–66)** du cours *Système informatique de géolocalisation* :

- **Frontend (Next.js App Router + TypeScript + Leaflet + Tailwind CSS)** à la racine du dépôt, prêt pour un déploiement HTTPS sur **Vercel**.
- **Backend (Python FastAPI + Pydantic + SQLite + WebSocket + Géorepérage)** dans `backend/`.

---

## Architecture

| Composant | Rôle | Emplacement |
| :--- | :--- | :--- |
| Émetteur mobile | Remplace `emetteur.html` (`watchPosition`, gestion des 3 erreurs Geolocation, POST JSON) | [`src/app/emetteur/page.tsx`](src/app/emetteur/page.tsx) |
| Supervision temps réel | Remplace `suivi.html` (carte Leaflet, polygone, bandeau d'alerte, trace GeoJSON + WS) | [`src/app/suivi/page.tsx`](src/app/suivi/page.tsx), [`src/components/CarteSuivi.tsx`](src/components/CarteSuivi.tsx) |
| API FastAPI | Réception `POST /api/positions` (rejet si `accuracy > 50 m`), `GET /api/positions/{device_id}` (GeoJSON LineString), WebSocket `/ws/suivi` | [`backend/main.py`](backend/main.py) |
| Stockage SQLite | Table `position(id, device_id, ts, lat, lon, accuracy, speed)`, état et journal des alertes | [`backend/database.py`](backend/database.py) |
| Géorepérage serveur | Algorithme du lancer de rayon (*ray-casting*) + confirmation sur 2 positions consécutives | [`backend/geofence.py`](backend/geofence.py) |

---

## Lancement en local

### 1. Démarrer le backend Python (FastAPI)

```bash
cd backend
python -m venv .venv
# Windows PowerShell :
.\.venv\Scripts\Activate.ps1
# Linux / macOS :
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

La documentation interactive Swagger est accessible sur `http://127.0.0.1:8000/docs`.

### 2. Démarrer le frontend Next.js

```bash
npm install
npm run dev
```

Ouvrir `http://localhost:3000` (puis `/emetteur` et `/suivi`).

### 3. Tester le géorepérage sans se déplacer

- Cliquez sur **Simuler sortie / entrée** directement dans l'interface `/suivi`, **ou**
- Exécutez le simulateur CLI Python :

```bash
python backend/simuler_trajet.py --api http://127.0.0.1:8000
```

---

## Déploiement sur Vercel + Backend Python en HTTPS

1. **Déployer le frontend Next.js sur Vercel :**
   - Importez ce dépôt GitHub sur [vercel.com](https://vercel.com) (Root Directory : `.`).
   - Vercel fournit automatiquement un domaine **HTTPS**, indispensable pour `navigator.geolocation` sur smartphone.
2. **Rendre le backend Python accessible en HTTPS/WSS :**
   - *En TP / démonstration rapide :* exposez votre serveur local avec un tunnel HTTPS (`cloudflared tunnel --url http://localhost:8000` ou `ngrok http 8000`).
   - *En hébergement continu :* déployez le dossier `backend/` sur Render, Railway ou Fly.io avec la commande `uvicorn main:app --host 0.0.0.0 --port $PORT`.
3. **Relier les deux :**
   - Dans Vercel, ajoutez la variable d'environnement `NEXT_PUBLIC_API_URL` pointant vers l'URL HTTPS du backend Python (sans slash final), **ou** cliquez sur **Configurer** dans la barre supérieure de l'application pour changer l'URL à la volée.

---

## Tests automatisés

```bash
# Backend Python (validation, SQLite, GeoJSON, géorepérage, WebSocket)
cd backend && pytest -v

# Frontend Next.js (lint + build production)
npm run lint && npm run build
```
