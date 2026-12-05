"""Tests unitaires et d'intégration pour l'API GeoTrack (FastAPI + géorepérage)."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent))

from geofence import (  # noqa: E402
    EtatTerminal,
    ZONE_PAR_DEFAUT,
    cercle_vers_polygone,
    dans_polygone,
    dans_zone,
)
from main import create_app  # noqa: E402


def test_dans_polygone_et_cercle():
    carre = [[0.0, 0.0], [0.0, 4.0], [4.0, 4.0], [4.0, 0.0]]
    assert dans_polygone(2.0, 2.0, carre) is True
    assert dans_polygone(5.0, 2.0, carre) is False
    assert dans_polygone(2.0, 4.5, carre) is False

    c_lat, c_lon = ZONE_PAR_DEFAUT["centre"]
    assert dans_polygone(c_lat, c_lon, ZONE_PAR_DEFAUT["polygone"]) is True
    assert dans_polygone(c_lat + 0.02, c_lon + 0.02, ZONE_PAR_DEFAUT["polygone"]) is False

    zone_cercle = {
        "type": "cercle",
        "centre": [c_lat, c_lon],
        "rayon_m": 200.0,
        "polygone": cercle_vers_polygone([c_lat, c_lon], 200.0),
    }
    assert dans_zone(c_lat, c_lon, zone_cercle) is True
    assert dans_zone(c_lat + 0.01, c_lon, zone_cercle) is False


def test_hysteresis_deux_positions_consecutives():
    etat = EtatTerminal(etat_confirme=False)
    sequence = [False, True, True, False, True, True, False, False]
    evenements = [etat.mettre_a_jour(s) for s in sequence]
    assert evenements == [None, None, "ENTREE", None, None, None, None, "SORTIE"]


def test_api_positions_zones_libres_journal_et_websocket(tmp_path):
    app = create_app(db_path=tmp_path / "test_geotrack.db")
    with TestClient(app) as client:
        # 1. Validation Pydantic et rejet > 50 m
        r_imprecis = client.post(
            "/api/positions",
            json={
                "device_id": "TEL-01",
                "ts": datetime.now(timezone.utc).isoformat(),
                "lat": 6.879,
                "lon": -5.23,
                "accuracy": 68.0,
            },
        )
        assert r_imprecis.status_code == 422

        # 2. Modification libre en cercle
        r_cercle = client.put(
            "/api/geofence",
            json={
                "nom": "Zone Test Cercle",
                "type": "cercle",
                "centre": [6.88, -5.23],
                "rayon_m": 150.0,
            },
        )
        assert r_cercle.status_code == 200
        z = r_cercle.json()
        assert z["type"] == "cercle"
        assert z["rayon_m"] == 150.0
        assert len(z["polygone"]) == 64

        # 3. Flux WebSocket + 2 positions dehors -> SORTIE
        with client.websocket_connect("/ws/suivi") as ws:
            # Message journal de connexion WS
            first = ws.receive_json()
            assert first["type"] == "journal"

            p1 = client.post(
                "/api/positions",
                json={
                    "device_id": "TEL-01",
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "lat": 6.88,
                    "lon": -5.23,
                    "accuracy": 8.0,
                    "speed": 12.0,
                },
            )
            assert p1.status_code == 200
            assert p1.json()["dedans"] is True

            # 2 positions consécutives hors du cercle de 150 m
            for lat_out in (6.885, 6.886):
                r = client.post(
                    "/api/positions",
                    json={
                        "device_id": "TEL-01",
                        "ts": datetime.now(timezone.utc).isoformat(),
                        "lat": lat_out,
                        "lon": -5.23,
                        "accuracy": 9.0,
                        "speed": 25.0,
                    },
                )
                assert r.status_code == 200
            assert r.json()["evenement"] == "SORTIE"

        # 4. Vérification GeoJSON, résumé et journal
        gj = client.get("/api/positions/TEL-01").json()
        assert gj["geometry"]["type"] == "LineString"
        assert len(gj["geometry"]["coordinates"]) == 3

        journal = client.get("/api/journal").json()["entrees"]
        assert len(journal) >= 4
        assert any(e["categorie"] == "geofence" for e in journal)

        # 5. Préflight CORS Private Network Access
        r_pna = client.options(
            "/api/geofence",
            headers={
                "Origin": "https://tp2-geolocalisation.vercel.app",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Private-Network": "true",
            },
        )
        assert r_pna.status_code == 200
        assert r_pna.headers.get("access-control-allow-private-network") == "true"

        # 6. Remise à zéro complète des données (en conservant la zone)
        r_reset = client.delete("/api/donnees")
        assert r_reset.status_code == 200
        assert client.get("/api/devices").json()["devices"] == []
        assert client.get("/api/evenements").json()["evenements"] == []
        assert client.get("/api/journal").json()["entrees"] == []
        assert client.get("/api/geofence").json()["nom"] == "Zone Test Cercle"
