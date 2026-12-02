"""Script CLI de simulation d'un smartphone sortant puis rentrant dans l'enceinte."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import time

import httpx


def main() -> None:
    parser = argparse.ArgumentParser(description="Simulateur de trajet GPS pour le TP 2.")
    parser.add_argument("--api", default="http://127.0.0.1:8000", help="URL de l'API FastAPI")
    parser.add_argument("--device-id", default="SIM-SMARTPHONE-01", help="Identifiant du terminal")
    parser.add_argument("--pause", type=float, default=1.0, help="Pause entre deux points (s)")
    args = parser.parse_args()

    with httpx.Client(base_url=args.api, timeout=10.0) as client:
        zone = client.get("/api/geofence").json()
        c_lat, c_lon = zone["centre"]
        print(f"Zone active : {zone['nom']} (centre {c_lat}, {c_lon})")

        points = [
            (c_lat - 0.0010, c_lon - 0.0010, 9.0, 10.0),
            (c_lat + 0.0005, c_lon + 0.0004, 8.0, 20.0),
            (c_lat + 0.0052, c_lon + 0.0052, 8.5, 29.0),  # 1re hors zone (non confirmée)
            (c_lat + 0.0064, c_lon + 0.0062, 7.5, 33.0),  # 2e hors zone -> SORTIE
            (c_lat + 0.0012, c_lon + 0.0010, 8.0, 24.0),  # 1re dans zone (non confirmée)
            (c_lat + 0.0000, c_lon + 0.0000, 6.5, 14.0),  # 2e dans zone -> ENTREE
        ]

        for idx, (lat, lon, acc, speed) in enumerate(points, start=1):
            payload = {
                "device_id": args.device_id,
                "ts": datetime.now(timezone.utc).isoformat(),
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "accuracy": acc,
                "speed": speed,
            }
            resp = client.post("/api/positions", json=payload)
            print(f"[{idx}/{len(points)}] HTTP {resp.status_code} -> {resp.json()}")
            if idx < len(points):
                time.sleep(args.pause)


if __name__ == "__main__":
    main()
