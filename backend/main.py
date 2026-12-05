"""API FastAPI de suivi GPS temps réel et géorepérage.

Endpoints principaux :
- POST /api/positions              : réception, validation, stockage et géorepérage
- GET  /api/positions/{device_id}  : trace journalière GeoJSON (LineString)
- GET  /api/devices                : terminaux actifs du jour
- GET  /api/resume                 : statistiques de la journée
- GET/PUT /api/geofence            : lecture et édition libre (polygone ou cercle)
- GET  /api/evenements             : alertes ENTREE / SORTIE confirmées
- GET/DELETE /api/journal          : journal d'activité temps réel
- WS   /ws/suivi                   : diffusion temps réel (positions, alertes, zone, journal)
"""

from __future__ import annotations

from datetime import datetime, timezone
import inspect
import os
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from database import BasePositions, DB_PATH_DEFAUT
from geofence import (
    ZONE_PAR_DEFAUT,
    centre_polygone,
    cercle_vers_polygone,
    dans_zone,
    surface_polygone_m2,
)


SEUIL_PRECISION_MAX_M = 50.0


class Position(BaseModel):
    """Mesure de position transmise par un terminal."""

    device_id: str = Field(..., min_length=1, max_length=64)
    ts: datetime
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)
    accuracy: float = Field(..., gt=0.0)
    speed: float | None = Field(default=None, ge=0.0)


class ZonePayload(BaseModel):
    """Définition d'une zone libre : polygone (au moins 3 sommets) ou cercle (centre + rayon)."""

    nom: str = Field(..., min_length=1, max_length=120)
    type: Literal["polygone", "cercle"] = "polygone"
    centre: list[float] | None = Field(default=None, min_length=2, max_length=2)
    polygone: list[list[float]] | None = None
    rayon_m: float | None = Field(default=None, gt=5.0, le=50_000.0)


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
    ts_utc = ts.replace(tzinfo=timezone.utc) if ts.tzinfo is None else ts.astimezone(timezone.utc)
    if ts_utc.microsecond:
        return ts_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    return ts_utc.strftime("%Y-%m-%dT%H:%M:%SZ")


def _enrichir_zone(zone: dict[str, Any]) -> dict[str, Any]:
    """Ajoute la surface estimée en m² pour affichage dans l'éditeur."""
    if zone.get("type") == "cercle" and zone.get("rayon_m"):
        surface = 3.141592653589793 * (float(zone["rayon_m"]) ** 2)
    else:
        surface = surface_polygone_m2(zone.get("polygone") or [])
    return {**zone, "surface_m2": round(surface, 1)}


def create_app(db_path: str | Path | None = None) -> FastAPI:
    chemin_db = Path(db_path or os.getenv("TP2_DB_PATH") or DB_PATH_DEFAUT)
    db = BasePositions(chemin_db)
    ws_manager = GestionnaireWebSocket()

    application = FastAPI(
        title="GeoTrack API",
        description="Service de suivi GPS temps réel et de contrôle de périmètre.",
        version="2.0.0",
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

    async def _log(niveau: str, categorie: str, message: str, device_id: str | None = None) -> None:
        entree = db.ajouter_journal(niveau, categorie, message, device_id)
        await ws_manager.diffuser({"type": "journal", **entree})

    @application.get("/api/health", tags=["Système"])
    async def health() -> dict[str, Any]:
        return {"statut": "ok", "clients_ws": len(ws_manager.clients)}

    @application.get("/api/resume", tags=["Supervision"])
    async def resume() -> dict[str, Any]:
        return {
            **db.resume_du_jour(),
            "clients_ws": len(ws_manager.clients),
            "zone": _enrichir_zone(db.obtenir_zone()),
        }

    @application.post("/api/positions", tags=["Positions"])
    async def recevoir_position(p: Position) -> dict[str, Any]:
        device_id = p.device_id.strip()
        if p.accuracy > SEUIL_PRECISION_MAX_M:
            await _log(
                "warn",
                "position",
                f"Position rejetée (précision {p.accuracy:.1f} m > {SEUIL_PRECISION_MAX_M:.0f} m)",
                device_id,
            )
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Position rejetée : précision {p.accuracy:.1f} m supérieure "
                    f"au seuil maximal de {SEUIL_PRECISION_MAX_M:.0f} m."
                ),
            )

        ts_iso = _normaliser_ts_utc(p.ts)
        pos_id = db.inserer_position(
            device_id=device_id,
            ts_iso=ts_iso,
            lat=p.lat,
            lon=p.lon,
            accuracy=p.accuracy,
            speed=p.speed,
        )

        zone = db.obtenir_zone()
        dedans_mesure = dans_zone(p.lat, p.lon, zone)
        etat_confirme, evenement = db.appliquer_georeperage(
            device_id=device_id,
            ts_iso=ts_iso,
            lat=p.lat,
            lon=p.lon,
            dedans_actuel=dedans_mesure,
            zone_nom=zone["nom"],
        )

        vitesse_txt = f"{p.speed:.1f} km/h" if p.speed is not None else "0 km/h"
        await _log(
            "info",
            "position",
            f"Position enregistrée ({p.lat:.5f}, {p.lon:.5f}) · ±{p.accuracy:.1f} m · {vitesse_txt}",
            device_id,
        )

        message_position = {
            "type": "position",
            "id": pos_id,
            "device_id": device_id,
            "ts": ts_iso,
            "lat": p.lat,
            "lon": p.lon,
            "accuracy": p.accuracy,
            "speed": p.speed,
            "dedans": etat_confirme,
            "dedans_brut": dedans_mesure,
        }
        await ws_manager.diffuser(message_position)

        if evenement is not None:
            await _log(
                "alerte",
                "geofence",
                f"Alerte {evenement} confirmée sur « {zone['nom']} »",
                device_id,
            )
            await ws_manager.diffuser(
                {
                    "type": "alerte",
                    "evenement": evenement,
                    "device_id": device_id,
                    "zone_nom": zone["nom"],
                    "ts": ts_iso,
                    "lat": p.lat,
                    "lon": p.lon,
                }
            )

        return {
            "statut": "ok",
            "id": pos_id,
            "ts": ts_iso,
            "dedans": etat_confirme,
            "dedans_brut": dedans_mesure,
            "evenement": evenement,
        }

    @application.get("/api/positions/{device_id}", tags=["Positions"])
    async def trace_du_jour(
        device_id: str,
        date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    ) -> dict[str, Any]:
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
        return {"devices": db.lister_terminaux_du_jour(date)}

    @application.get("/api/geofence", tags=["Géorepérage"])
    async def obtenir_geofence() -> dict[str, Any]:
        return _enrichir_zone(db.obtenir_zone())

    @application.put("/api/geofence", tags=["Géorepérage"])
    async def mettre_a_jour_geofence(payload: ZonePayload) -> dict[str, Any]:
        nom = payload.nom.strip()
        if payload.type == "cercle":
            if not payload.centre or payload.rayon_m is None:
                raise HTTPException(
                    status_code=422,
                    detail="Une zone circulaire requiert un centre [lat, lon] et un rayon en mètres.",
                )
            centre = [round(payload.centre[0], 7), round(payload.centre[1], 7)]
            polygone = cercle_vers_polygone(centre, payload.rayon_m)
            rayon_m = round(float(payload.rayon_m), 1)
        else:
            if not payload.polygone or len(payload.polygone) < 3:
                raise HTTPException(
                    status_code=422,
                    detail="Un polygone doit comporter au moins 3 sommets.",
                )
            for pt in payload.polygone:
                if len(pt) != 2 or not (-90 <= pt[0] <= 90) or not (-180 <= pt[1] <= 180):
                    raise HTTPException(status_code=422, detail="Coordonnées de sommet invalides.")
            polygone = [[round(pt[0], 7), round(pt[1], 7)] for pt in payload.polygone]
            centre = payload.centre if payload.centre else centre_polygone(polygone)
            rayon_m = None

        zone = _enrichir_zone(db.definir_zone(nom, payload.type, centre, polygone, rayon_m))
        detail_forme = (
            f"cercle r={rayon_m:.0f} m"
            if payload.type == "cercle" and rayon_m
            else f"polygone ({len(polygone)} sommets)"
        )
        await _log("info", "zone", f"Périmètre mis à jour : « {nom} » ({detail_forme})")
        await ws_manager.diffuser({"type": "geofence", "zone": zone})
        return zone

    @application.post("/api/geofence/reinitialiser", tags=["Géorepérage"])
    async def reinitialiser_geofence() -> dict[str, Any]:
        zone = _enrichir_zone(
            db.definir_zone(
                ZONE_PAR_DEFAUT["nom"],
                ZONE_PAR_DEFAUT["type"],
                ZONE_PAR_DEFAUT["centre"],
                ZONE_PAR_DEFAUT["polygone"],
                ZONE_PAR_DEFAUT["rayon_m"],
            )
        )
        await _log("info", "zone", f"Périmètre réinitialisé : « {zone['nom']} »")
        await ws_manager.diffuser({"type": "geofence", "zone": zone})
        return zone

    @application.get("/api/evenements", tags=["Géorepérage"])
    async def lister_evenements(limite: int = Query(default=30, ge=1, le=200)) -> dict[str, Any]:
        return {"evenements": db.lister_evenements(limite)}

    @application.get("/api/journal", tags=["Journal"])
    async def lister_journal(
        limite: int = Query(default=200, ge=1, le=1000),
        apres_id: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        return {"entrees": db.lister_journal(limite=limite, apres_id=apres_id)}

    @application.delete("/api/journal", tags=["Journal"])
    async def effacer_journal() -> dict[str, str]:
        db.vider_journal()
        return {"statut": "ok"}

    @application.delete("/api/donnees", tags=["Système"])
    async def reinitialiser_donnees() -> dict[str, str]:
        """Efface toutes les positions, alertes, états et entrées du journal."""
        db.vider_donnees()
        await ws_manager.diffuser({"type": "reset"})
        return {"statut": "ok"}

    @application.websocket("/ws/suivi")
    async def websocket_suivi(ws: WebSocket) -> None:
        await ws_manager.connecter(ws)
        await _log("info", "ws", f"Superviseur connecté ({len(ws_manager.clients)} actif(s))")
        try:
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            ws_manager.deconnecter(ws)
            await _log("info", "ws", f"Superviseur déconnecté ({len(ws_manager.clients)} actif(s))")
        except Exception:
            ws_manager.deconnecter(ws)

    return application


app = create_app()
