"""Algorithmes de géorepérage côté serveur (lancer de rayon et hystérésis)."""

from __future__ import annotations

from dataclasses import dataclass


# Enceinte par défaut : INP-HB Site Centre (Yamoussoukro)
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


def dans_polygone(lat: float, lon: float, polygone: list[list[float]]) -> bool:
    """Détermine par lancer de rayon (ray-casting) si (lat, lon) est dans `polygone`.

    Chaque sommet du polygone est au format `[lat, lon]` (comme dans Leaflet).
    """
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


@dataclass
class EtatTerminal:
    """État de géorepérage mémorisé pour un terminal avec hystérésis à 2 positions."""

    etat_confirme: bool
    etat_candidat: bool | None = None
    compteur_candidat: int = 0

    def mettre_a_jour(self, dedans_actuel: bool) -> str | None:
        """Met à jour l'état et renvoie `'ENTREE'`, `'SORTIE'` ou `None`.

        Un changement d'état n'est confirmé qu'après deux positions
        consécutives dans le nouvel état (règle d'hystérésis du TP 2).
        """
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
