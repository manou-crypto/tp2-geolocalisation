# Compte Rendu – TP 2 : Application web de suivi en temps réel avec géorepérage

**Cours :** Système informatique de géolocalisation (Annexe B, pages 65–66)  
**Architecture retenue :** Frontend **Next.js (TypeScript + Leaflet)** hébergeable en HTTPS sur Vercel + Backend **Python FastAPI + SQLite + WebSocket**.

---

## 1. Architecture et choix techniques

1. **API et persistance en Python (`backend/`) :**
   - Table SQLite `position(id, device_id, ts, lat, lon, accuracy, speed)` initialisée automatiquement au démarrage (`database.py`).
   - Modèle Pydantic `Position` contrôlant `lat ∈ [-90, 90]`, `lon ∈ [-180, 180]` et `accuracy > 0`.
   - Route `POST /api/positions` rejetant avec le code HTTP `422` toute position dont `accuracy > 50 m`, enregistrant les autres, évaluant le géorepérage et diffusant les mises à jour sur `/ws/suivi`.
   - Route `GET /api/positions/{device_id}` exportant la trace du jour au format **GeoJSON (`LineString`)**.
2. **Géorepérage côté serveur (`backend/geofence.py`) :**
   - Polygone de référence centré sur l'enceinte **INP-HB Site Centre (Yamoussoukro)** (`6,87919° N ; -5,23036° W`), ajustable dynamiquement via `PUT /api/geofence` pour faciliter les essais sur le terrain.
   - Test d'appartenance par **lancer de rayon (*ray-casting*)** et mémorisation par terminal de l'état confirmé + compteur candidat afin de n'émettre `ENTREE` ou `SORTIE` qu'après **deux positions consécutives** dans le nouvel état (hystérésis).
3. **Interface Next.js (`/emetteur` et `/suivi`) :**
   - `/emetteur` exploite `navigator.geolocation.watchPosition` (`enableHighAccuracy: true`) et traite explicitement les codes d'erreur `1`, `2` et `3`.
   - `/suivi` affiche la carte Leaflet centrée sur la zone, charge la trace GeoJSON du jour, maintient une connexion WebSocket `/ws/suivi` avec reconnexion automatique, prolonge la polyligne en direct et affiche les alertes dans un bandeau dédié.

---

## 2. Analyse attendue (contraintes terrain et navigateur)

- **Précision observée :** en extérieur dégagé, un smartphone équipé d'un récepteur A-GPS/multi-constellations atteint typiquement une précision horizontale de **3 à 15 m** (en dessous du seuil de rejet de 50 m). En environnement urbain dense ou sous couvert végétal/bâti, la précision se dégrade vers **20 à 60 m** à cause des multitrajets et du masquage des satellites.
- **Comportement en intérieur :** à l'intérieur des bâtiments, les signaux GNSS sont fortement atténués ; le navigateur bascule souvent sur le positionnement Wi-Fi / réseau cellulaire, produisant des rayons de confiance (`accuracy`) compris entre **30 m et plusieurs centaines de mètres**. Le filtre serveur `accuracy <= 50 m` rejette alors la majorité des points peu fiables et évite de déclencher de fausses alertes de sortie de zone.
- **Consommation de batterie :** l'option `enableHighAccuracy: true` combinée à `watchPosition` maintient la puce GNSS active en continu, ce qui augmente sensiblement la consommation énergétique du smartphone par rapport à une localisation ponctuelle ou basse consommation (Wi-Fi/cellulaire).
- **Limites d'une page web pour le suivi en arrière-plan :** comme rappelé au chapitre 6 du cours, les navigateurs mobiles (Android Chrome et iOS Safari) mettent en veille ou suspendent l'exécution JavaScript des onglets dès que l'écran s'éteint ou que l'application passe en arrière-plan. Une application web ne peut donc pas garantir un suivi continu fiable écran éteint ; un suivi industriel continu nécessite une application mobile native (Android/iOS ou Flutter) utilisant un *foreground service* et la permission de localisation en arrière-plan.
