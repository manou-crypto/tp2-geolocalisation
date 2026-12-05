"""Algorithmes de géorepérage côté serveur (lancer de rayon, cercle et hystérésis)."""

from __future__ import annotations

from dataclasses import dataclass
import math


RAYON_TERRE_M = 6_371_000.0

# Enceinte par défaut : INP-HB Site Centre (Yamoussoukro)
ZONE_PAR_DEFAUT = {
    "nom": "INP-HB Site Centre",
    "type": "polygone",
    "centre": [6.87919, -5.23036],
    "rayon_m": None,
    "polygone": [
        [6.8760, -5.2340],
        [6.8760, -5.2265],
        [6.8825, -5.2265],
        [6.8825, -5.2340],
    ],
}


def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance orthodromique en mètres entre deux points WGS84."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * RAYON_TERRE_M * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def dans_polygone(lat: float, lon: float, polygone: list[list[float]]) -> bool:
    """Lancer de rayon : vrai si (lat, lon) est à l'intérieur du polygone [[lat, lon], ...]."""
    n = len(polygone)
    if n < 3:
        return False

    dedans = False
    j = n - 1
    for i in range(n):
        yi, xi = polygone[i]
        yj, xj = polygone[j]
        if (yi > lat) != (yj > lat):
            lon_intersection = (xj - xi) * (lat - yi) / (yj - yi) + xi
            if lon < lon_intersection:
                dedans = not dedans
        j = i
    return dedans


def dans_zone(lat: float, lon: float, zone: dict) -> bool:
    """Test d'appartenance adapté au type de zone (cercle ou polygone)."""
    if zone.get("type") == "cercle" and zone.get("rayon_m"):
        c_lat, c_lon = zone["centre"]
        return haversine(lat, lon, c_lat, c_lon) <= float(zone["rayon_m"])
    return dans_polygone(lat, lon, zone["polygone"])


def cercle_vers_polygone(centre: list[float], rayon_m: float, nb_points: int = 64) -> list[list[float]]:
    """Approxime un cercle par un polygone régulier (utile pour l'affichage)."""
    c_lat, c_lon = centre
    d_lat = math.degrees(rayon_m / RAYON_TERRE_M)
    d_lon = d_lat / max(math.cos(math.radians(c_lat)), 1e-6)
    return [
        [
            round(c_lat + d_lat * math.sin(2 * math.pi * k / nb_points), 7),
            round(c_lon + d_lon * math.cos(2 * math.pi * k / nb_points), 7),
        ]
        for k in range(nb_points)
    ]


def centre_polygone(polygone: list[list[float]]) -> list[float]:
    """Centre approximatif (moyenne des sommets)."""
    n = len(polygone)
    return [
        round(sum(p[0] for p in polygone) / n, 7),
        round(sum(p[1] for p in polygone) / n, 7),
    ]


def surface_polygone_m2(polygone: list[list[float]]) -> float:
    """Surface approchée (formule du lacet après projection locale en mètres)."""
    if len(polygone) < 3:
        return 0.0
    lat0 = math.radians(sum(p[0] for p in polygone) / len(polygone))
    pts = [
        (math.radians(lon) * RAYON_TERRE_M * math.cos(lat0), math.radians(lat) * RAYON_TERRE_M)
        for lat, lon in polygone
    ]
    s = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


@dataclass
class EtatTerminal:
    """État de géorepérage d'un terminal avec confirmation sur 2 positions consécutives."""

    etat_confirme: bool
    etat_candidat: bool | None = None
    compteur_candidat: int = 0

    def mettre_a_jour(self, dedans_actuel: bool) -> str | None:
        """Renvoie 'ENTREE', 'SORTIE' ou None."""
        if dedans_actuel == self.etat_confirme:
            self.etat_candidat = None
            self.compteur_candidat = 0
            return None

        if self.etat_candidat == dedans_actuel:
            self.compteur_candidat += 1
        else:
            self.etat_candidat = dedans_actuel
            self.compteur_candidat = 1

        if self.compteur_candidat >= 2:
            self.etat_confirme = dedans_actuel
            self.etat_candidat = None
            self.compteur_candidat = 0
            return "ENTREE" if dedans_actuel else "SORTIE"

        return None
