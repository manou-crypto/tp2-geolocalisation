"""API FastAPI de suivi GPS temps réel et géorepérage (TP 2).

Implémente :
- Validation Pydantic et stockage SQLite (`position`, `geofence_state`, `geofence_event`)
- Filtrage des positions dont la précision dépasse 50 m
- Export GeoJSON (LineString) de la trace journalière d'un terminal
- Géorepérage par lancer de rayon avec confirmation sur 2 positions consécutives
- Diffusion temps réel par WebSocket (`/ws/suivi`)
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import inspect
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from database import BasePositions, DB_PATH_DEFAUT
from geofence import ZONE_PAR_DEFAUT, dans_polygone


SEUIL_PRECISION_MAX_M = 50.0


class Position(BaseModel):
    """Modèle Pydantic d'une mesure de position transmise par un terminal."""

    device_id: str = Field(..., min_length=1, max_length=64, description="Identifiant du terminal")
    ts: datetime = Field(..., description="Horodatage ISO 8601 (UTC)")
    lat: float = Field(..., ge=-90.0, le=90.0, description="Latitude WGS84 en degrés décimaux")
    lon: float = Field(..., ge=-180.0, le=180.0, description="Longitude WGS84 en degrés décimaux")
    accuracy: float = Field(..., gt=0.0, description="Précision estimée en mètres (> 0)")
    speed: float | None = Field(default=None, ge=0.0, description="Vitesse sol en km/h")


class ZonePayload(BaseModel):
    """Permet d'ajuster l'enceinte polygonale (ex. centrer autour du site de test)."""

    nom: str = Field(..., min_length=1, max_length=120)
    centre: list[float] = Field(..., min_length=2, max_length=2)
    polygone: list[list[float]] = Field(..., min_length=3)


class GestionnaireWebSocket:
    """Gère les clients WebSocket abonnés au flux `/ws/suivi`."""

    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()

    async def connecter(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)

    def deconnecter(self, ws: WebSocket) -> None:
        self.clients.discard(ws)

    async def diffuser(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:
                self.clients.discard(ws)


def _normaliser_ts_utc(ts: datetime) -> str:
    """Convertit un datetime en chaîne ISO 8601 UTC terminée par 'Z'."""
    ts_utc = ts.replace(tzinfo=timezone.utc) if ts.tzinfo is None else ts.astimezone(timezone.utc)
    if ts_utc.microsecond:
        return ts_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    return ts_utc.strftime("%Y-%m-%dT%H:%M:%SZ")


def create_app(db_path: str | Path | None = None) -> FastAPI:
    """Construit l'application FastAPI avec une base SQLite configurable."""
    chemin_db = Path(db_path or os.getenv("TP2_DB_PATH") or DB_PATH_DEFAUT)
    db = BasePositions(chemin_db)
    ws_manager = GestionnaireWebSocket()

    application = FastAPI(
        title="API Suivi GPS Temps Réel & Géorepérage (TP 2)",
        description=(
            "Backend Python FastAPI du TP 2 : réception de positions GNSS, "
            "validation Pydantic, stockage SQLite, export GeoJSON, diffusion WebSocket "
            "et géorepérage polygonal avec hystérésis."
        ),
        version="1.0.0",
    )

    origins_env = os.getenv("CORS_ORIGINS", "*").strip()
    allow_origins = [o.strip() for o in origins_env.split(",") if o.strip()] if origins_env != "*" else ["*"]

    cors_kwargs: dict[str, Any] = {
        "allow_origins": allow_origins,
        "allow_credentials": False,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }
    if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
        cors_kwargs["allow_private_network"] = True

    application.add_middleware(CORSMiddleware, **cors_kwargs)

    async def _enregistrer_et_diffuser(p: Position) -> dict[str, Any]:
        if p.accuracy > SEUIL_PRECISION_MAX_M:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Position rejetée : précision {p.accuracy:.1f} m supérieure "
                    f"au seuil maximal de {SEUIL_PRECISION_MAX_M:.0f} m."
                ),
            )

        ts_iso = _normaliser_ts_utc(p.ts)
        pos_id = db.inserer_position(
            device_id=p.device_id.strip(),
            ts_iso=ts_iso,
            lat=p.lat,
            lon=p.lon,
            accuracy=p.accuracy,
            speed=p.speed,
        )

        zone = db.obtenir_zone()
        dedans_mesure = dans_polygone(p.lat, p.lon, zone["polygone"])
        etat_confirme, evenement = db.appliquer_georeperage(
            device_id=p.device_id.strip(),
            ts_iso=ts_iso,
            lat=p.lat,
            lon=p.lon,
            dedans_actuel=dedans_mesure,
            zone_nom=zone["nom"],
        )

        message_position = {
            "type": "position",
            "id": pos_id,
            "device_id": p.device_id.strip(),
            "ts": ts_iso,
            "lat": p.lat,
            "lon": p.lon,
            "accuracy": p.accuracy,
            "speed": p.speed,
            "dedans": etat_confirme,
            "dedans_brut": dedans_mesure,
        }
        await ws_manager.diffuser(message_position)

        alerte_payload: dict[str, Any] | None = None
        if evenement is not None:
            alerte_payload = {
                "type": "alerte",
                "evenement": evenement,
                "device_id": p.device_id.strip(),
                "zone_nom": zone["nom"],
                "ts": ts_iso,
                "lat": p.lat,
                "lon": p.lon,
            }
            await ws_manager.diffuser(alerte_payload)

        return {
            "statut": "ok",
            "id": pos_id,
            "ts": ts_iso,
            "dedans": etat_confirme,
            "dedans_brut": dedans_mesure,
            "evenement": evenement,
        }

    @application.get("/api/health", tags=["Système"])
    async def health() -> dict[str, Any]:
        return {"statut": "ok", "clients_ws": len(ws_manager.clients)}

    @application.post("/api/positions", tags=["Positions"])
    async def recevoir_position(p: Position) -> dict[str, Any]:
        """Valide, stocke une position (si précision <= 50 m) et applique le géorepérage."""
        return await _enregistrer_et_diffuser(p)

    @application.get("/api/positions/{device_id}", tags=["Positions"])
    async def trace_du_jour(
        device_id: str,
        date: str | None = Query(
            default=None,
            pattern=r"^\d{4}-\d{2}-\d{2}$",
            description="Date UTC au format AAAA-MM-JJ (défaut : aujourd'hui).",
        ),
    ) -> dict[str, Any]:
        """Renvoie les positions de la journée d'un terminal au format GeoJSON (LineString)."""
        jour = date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
        lignes = db.positions_du_jour(device_id, jour)
        coordonnees = [[ligne["lon"], ligne["lat"]] for ligne in lignes]
        derniere = lignes[-1] if lignes else None

        return {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": coordonnees,
            },
            "properties": {
                "device_id": device_id,
                "date": jour,
                "count": len(lignes),
                "derniere_position": derniere,
            },
        }

    @application.get("/api/devices", tags=["Supervision"])
    async def lister_terminaux(
        date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    ) -> dict[str, Any]:
        """Liste les terminaux actifs de la journée avec leur dernière position."""
        return {"devices": db.lister_terminaux_du_jour(date)}

    @application.get("/api/geofence", tags=["Géorepérage"])
    async def obtenir_geofence() -> dict[str, Any]:
        """Retourne le polygone de l'enceinte configurée côté serveur."""
        return db.obtenir_zone()

    @application.put("/api/geofence", tags=["Géorepérage"])
    async def mettre_a_jour_geofence(payload: ZonePayload) -> dict[str, Any]:
        """Met à jour le polygone de géorepérage et notifie les superviseurs."""
        zone = db.definir_zone(payload.nom, payload.centre, payload.polygone)
        await ws_manager.diffuser({"type": "geofence", **zone})
        return zone

    @application.post("/api/geofence/reinitialiser", tags=["Géorepérage"])
    async def reinitialiser_geofence() -> dict[str, Any]:
        """Restaure le polygone par défaut (INP-HB Site Centre, Yamoussoukro)."""
        zone = db.definir_zone(
            ZONE_PAR_DEFAUT["nom"],
            ZONE_PAR_DEFAUT["centre"],
            ZONE_PAR_DEFAUT["polygone"],
        )
        await ws_manager.diffuser({"type": "geofence", **zone})
        return zone

    @application.get("/api/evenements", tags=["Géorepérage"])
    async def lister_evenements(limite: int = Query(default=30, ge=1, le=200)) -> dict[str, Any]:
        """Renvoie les derniers événements ENTREE / SORTIE confirmés."""
        return {"evenements": db.lister_evenements(limite)}

    @application.post("/api/simuler/{device_id}", tags=["Démonstration"])
    async def simuler_trajet(
        device_id: str = "TRK-INP-01",
        delai_s: float = Query(default=0.35, ge=0.0, le=5.0),
    ) -> dict[str, Any]:
        """Simule un parcours sortant puis rentrant dans la zone avec un faux rebond."""
        zone = db.obtenir_zone()
        c_lat, c_lon = zone["centre"]
        # Étapes relatives au centre du polygone (~±0.0055° ≈ ±600 m)
        etapes = [
            (c_lat - 0.0010, c_lon - 0.0010, 8.0, 12.0),   # 1. Dedans (initial)
            (c_lat + 0.0005, c_lon + 0.0005, 7.5, 22.0),   # 2. Dedans
            (c_lat + 0.0048, c_lon + 0.0048, 9.0, 28.0),   # 3. Dehors (1/2 : rebond test)
            (c_lat + 0.0015, c_lon + 0.0015, 7.0, 25.0),   # 4. Dedans (rebond annulé !)
            (c_lat + 0.0050, c_lon + 0.0050, 8.0, 31.0),   # 5. Dehors (1/2)
            (c_lat + 0.0062, c_lon + 0.0060, 8.5, 34.0),   # 6. Dehors (2/2 -> SORTIE !)
            (c_lat + 0.0018, c_lon + 0.0016, 7.5, 27.0),   # 7. Dedans (1/2)
            (c_lat + 0.0002, c_lon + 0.0001, 6.5, 18.0),   # 8. Dedans (2/2 -> ENTREE !)
        ]

        resultats = []
        for lat, lon, acc, spd in etapes:
            res = await _enregistrer_et_diffuser(
                Position(
                    device_id=device_id,
                    ts=datetime.now(timezone.utc),
                    lat=round(lat, 6),
                    lon=round(lon, 6),
                    accuracy=acc,
                    speed=spd,
                )
            )
            resultats.append(res)
            if delai_s > 0:
                await asyncio.sleep(delai_s)

        return {"device_id": device_id, "etapes": len(resultats), "resultats": resultats}

    @application.websocket("/ws/suivi")
    async def websocket_suivi(ws: WebSocket) -> None:
        await ws_manager.connecter(ws)
        try:
            while True:
                # Maintient la connexion ouverte et répond aux pings éventuels
                await ws.receive_text()
        except WebSocketDisconnect:
            ws_manager.deconnecter(ws)
        except Exception:
            ws_manager.deconnecter(ws)

    return application


app = create_app()
