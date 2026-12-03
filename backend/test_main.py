"""Tests unitaires et d'intégration pour l'API FastAPI et le géorepérage du TP 2."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent))

from geofence import EtatTerminal, ZONE_PAR_DEFAUT, dans_polygone  # noqa: E402
from main import create_app  # noqa: E402


def test_dans_polygone_carre_et_inphb():
    carre = [[0.0, 0.0], [0.0, 4.0], [4.0, 4.0], [4.0, 0.0]]
    assert dans_polygone(2.0, 2.0, carre) is True
    assert dans_polygone(5.0, 2.0, carre) is False
    assert dans_polygone(2.0, 4.5, carre) is False

    c_lat, c_lon = ZONE_PAR_DEFAUT["centre"]
    assert dans_polygone(c_lat, c_lon, ZONE_PAR_DEFAUT["polygone"]) is True
    assert dans_polygone(c_lat + 0.02, c_lon + 0.02, ZONE_PAR_DEFAUT["polygone"]) is False


def test_hysteresis_deux_positions_consecutives():
    # Séquence inspirée de l'exercice 6.5 : dehors, dehors, dedans, dedans, dehors, dedans, dedans, dehors, dehors
    etat = EtatTerminal(etat_confirme=False)
    sequence = [False, True, True, False, True, True, False, False]
    evenements = [etat.mettre_a_jour(s) for s in sequence]
    assert evenements == [None, None, "ENTREE", None, None, None, None, "SORTIE"]


def test_api_validation_stockage_geojson_georeperage_et_websocket(tmp_path):
    app = create_app(db_path=tmp_path / "test_tp2.db")
    with TestClient(app) as client:
        # 1. Validation Pydantic : lat hors [-90, 90] ou accuracy <= 0 -> 422
        r_lat = client.post(
            "/api/positions",
            json={
                "device_id": "TEL-01",
                "ts": datetime.now(timezone.utc).isoformat(),
                "lat": 95.0,
                "lon": -5.23,
                "accuracy": 10.0,
            },
        )
        assert r_lat.status_code == 422

        r_acc_zero = client.post(
            "/api/positions",
            json={
                "device_id": "TEL-01",
                "ts": datetime.now(timezone.utc).isoformat(),
                "lat": 6.879,
                "lon": -5.23,
                "accuracy": 0.0,
            },
        )
        assert r_acc_zero.status_code == 422

        # 2. Rejet métier : accuracy > 50 m -> 422 et non enregistré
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
        assert "50 m" in r_imprecis.json()["detail"]

        # 3. Flux WebSocket + 2 positions dedans puis 2 dehors (SORTIE confirmée)
        c_lat, c_lon = ZONE_PAR_DEFAUT["centre"]
        with client.websocket_connect("/ws/suivi") as ws:
            p1 = client.post(
                "/api/positions",
                json={
                    "device_id": "TEL-01",
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "lat": c_lat,
                    "lon": c_lon,
                    "accuracy": 8.0,
                    "speed": 15.5,
                },
            )
            assert p1.status_code == 200
            assert p1.json()["dedans"] is True
            assert p1.json()["evenement"] is None
            msg1 = ws.receive_json()
            assert msg1["type"] == "position"
            assert msg1["device_id"] == "TEL-01"

            # 1re position hors zone : pas encore de SORTIE
            p2 = client.post(
                "/api/positions",
                json={
                    "device_id": "TEL-01",
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "lat": c_lat + 0.01,
                    "lon": c_lon + 0.01,
                    "accuracy": 9.0,
                    "speed": 32.0,
                },
            )
            assert p2.status_code == 200
            assert p2.json()["dedans"] is True
            assert p2.json()["evenement"] is None
            msg2 = ws.receive_json()
            assert msg2["type"] == "position"

            # 2e position hors zone consécutive -> SORTIE confirmée + alerte WebSocket !
            p3 = client.post(
                "/api/positions",
                json={
                    "device_id": "TEL-01",
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "lat": c_lat + 0.012,
                    "lon": c_lon + 0.012,
                    "accuracy": 7.5,
                    "speed": 35.0,
                },
            )
            assert p3.status_code == 200
            assert p3.json()["dedans"] is False
            assert p3.json()["evenement"] == "SORTIE"
            msg3 = ws.receive_json()
            assert msg3["type"] == "position"
            alerte = ws.receive_json()
            assert alerte["type"] == "alerte"
            assert alerte["evenement"] == "SORTIE"
            assert alerte["device_id"] == "TEL-01"

        # 4. Vérification GET /api/positions/{device_id} au format GeoJSON LineString
        r_geojson = client.get("/api/positions/TEL-01")
        assert r_geojson.status_code == 200
        gj = r_geojson.json()
        assert gj["type"] == "Feature"
        assert gj["geometry"]["type"] == "LineString"
        assert len(gj["geometry"]["coordinates"]) == 3
        assert gj["geometry"]["coordinates"][0] == [c_lon, c_lat]
        assert gj["properties"]["count"] == 3

        # 5. Préflight Private Network Access (HTTPS Vercel -> http://127.0.0.1:8000)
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
