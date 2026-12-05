"""Couche de persistance SQLite (positions, géorepérage, zone et journal d'activité)."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Iterator

from geofence import EtatTerminal, ZONE_PAR_DEFAUT


DB_PATH_DEFAUT = Path(__file__).with_name("suivi_gps.db")


def maintenant_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def aujourd_hui() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


class BasePositions:
    """Gestionnaire SQLite du système de suivi."""

    def __init__(self, db_path: str | Path = DB_PATH_DEFAUT) -> None:
        self.db_path = Path(db_path)
        self._init_schema()

    @contextmanager
    def _connexion(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    # ------------------------------------------------------------------ schéma
    def _init_schema(self) -> None:
        with self._connexion() as conn:
            conn.executescript(
                """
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

                CREATE TABLE IF NOT EXISTS geofence_state (
                    device_id         TEXT PRIMARY KEY,
                    etat_confirme     INTEGER NOT NULL,
                    etat_candidat     INTEGER,
                    compteur_candidat INTEGER NOT NULL DEFAULT 0,
                    updated_at        TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS geofence_event (
                    id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id  TEXT NOT NULL,
                    ts         TEXT NOT NULL,
                    evenement  TEXT NOT NULL,
                    zone_nom   TEXT NOT NULL,
                    lat        REAL NOT NULL,
                    lon        REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS geofence_config (
                    id        INTEGER PRIMARY KEY CHECK (id = 1),
                    nom       TEXT NOT NULL,
                    centre    TEXT NOT NULL,
                    polygone  TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS journal (
                    id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts         TEXT NOT NULL,
                    niveau     TEXT NOT NULL,
                    categorie  TEXT NOT NULL,
                    message    TEXT NOT NULL,
                    device_id  TEXT
                );
                """
            )

            # Migration douce : type de zone et rayon pour les cercles
            colonnes = {r["name"] for r in conn.execute("PRAGMA table_info(geofence_config)")}
            if "type" not in colonnes:
                conn.execute("ALTER TABLE geofence_config ADD COLUMN type TEXT NOT NULL DEFAULT 'polygone'")
            if "rayon_m" not in colonnes:
                conn.execute("ALTER TABLE geofence_config ADD COLUMN rayon_m REAL")
            if "updated_at" not in colonnes:
                conn.execute("ALTER TABLE geofence_config ADD COLUMN updated_at TEXT")

            if not conn.execute("SELECT 1 FROM geofence_config WHERE id = 1").fetchone():
                conn.execute(
                    """
                    INSERT INTO geofence_config (id, nom, centre, polygone, type, rayon_m, updated_at)
                    VALUES (1, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ZONE_PAR_DEFAUT["nom"],
                        json.dumps(ZONE_PAR_DEFAUT["centre"]),
                        json.dumps(ZONE_PAR_DEFAUT["polygone"]),
                        ZONE_PAR_DEFAUT["type"],
                        ZONE_PAR_DEFAUT["rayon_m"],
                        maintenant_iso(),
                    ),
                )

    # --------------------------------------------------------------- positions
    def inserer_position(
        self,
        device_id: str,
        ts_iso: str,
        lat: float,
        lon: float,
        accuracy: float,
        speed: float | None,
    ) -> int:
        with self._connexion() as conn:
            cur = conn.execute(
                "INSERT INTO position (device_id, ts, lat, lon, accuracy, speed) VALUES (?, ?, ?, ?, ?, ?)",
                (device_id, ts_iso, lat, lon, accuracy, speed),
            )
            return int(cur.lastrowid)

    def positions_du_jour(self, device_id: str, date_iso: str | None = None) -> list[dict]:
        jour = date_iso or aujourd_hui()
        with self._connexion() as conn:
            rows = conn.execute(
                """
                SELECT id, device_id, ts, lat, lon, accuracy, speed
                FROM position
                WHERE device_id = ? AND substr(ts, 1, 10) = ?
                ORDER BY ts ASC, id ASC
                """,
                (device_id, jour),
            ).fetchall()
        return [dict(r) for r in rows]

    def lister_terminaux_du_jour(self, date_iso: str | None = None) -> list[dict]:
        jour = date_iso or aujourd_hui()
        with self._connexion() as conn:
            rows = conn.execute(
                """
                SELECT p.device_id, p.ts, p.lat, p.lon, p.accuracy, p.speed,
                       gs.etat_confirme AS dedans
                FROM position p
                INNER JOIN (
                    SELECT device_id, MAX(id) AS max_id
                    FROM position
                    WHERE substr(ts, 1, 10) = ?
                    GROUP BY device_id
                ) latest ON p.id = latest.max_id
                LEFT JOIN geofence_state gs ON gs.device_id = p.device_id
                ORDER BY p.ts DESC
                """,
                (jour,),
            ).fetchall()
        resultats = []
        for r in rows:
            item = dict(r)
            item["dedans"] = bool(item["dedans"]) if item["dedans"] is not None else None
            resultats.append(item)
        return resultats

    # ------------------------------------------------------------ géorepérage
    def appliquer_georeperage(
        self,
        device_id: str,
        ts_iso: str,
        lat: float,
        lon: float,
        dedans_actuel: bool,
        zone_nom: str,
    ) -> tuple[bool, str | None]:
        with self._connexion() as conn:
            row = conn.execute(
                "SELECT etat_confirme, etat_candidat, compteur_candidat FROM geofence_state WHERE device_id = ?",
                (device_id,),
            ).fetchone()

            if row is None:
                conn.execute(
                    """
                    INSERT INTO geofence_state (device_id, etat_confirme, etat_candidat, compteur_candidat, updated_at)
                    VALUES (?, ?, NULL, 0, ?)
                    """,
                    (device_id, int(dedans_actuel), ts_iso),
                )
                return dedans_actuel, None

            etat = EtatTerminal(
                etat_confirme=bool(row["etat_confirme"]),
                etat_candidat=bool(row["etat_candidat"]) if row["etat_candidat"] is not None else None,
                compteur_candidat=int(row["compteur_candidat"]),
            )
            evenement = etat.mettre_a_jour(dedans_actuel)

            conn.execute(
                """
                UPDATE geofence_state
                SET etat_confirme = ?, etat_candidat = ?, compteur_candidat = ?, updated_at = ?
                WHERE device_id = ?
                """,
                (
                    int(etat.etat_confirme),
                    int(etat.etat_candidat) if etat.etat_candidat is not None else None,
                    etat.compteur_candidat,
                    ts_iso,
                    device_id,
                ),
            )

            if evenement is not None:
                conn.execute(
                    """
                    INSERT INTO geofence_event (device_id, ts, evenement, zone_nom, lat, lon)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (device_id, ts_iso, evenement, zone_nom, lat, lon),
                )

            return etat.etat_confirme, evenement

    def lister_evenements(self, limite: int = 30) -> list[dict]:
        with self._connexion() as conn:
            rows = conn.execute(
                """
                SELECT id, device_id, ts, evenement, zone_nom, lat, lon
                FROM geofence_event ORDER BY id DESC LIMIT ?
                """,
                (limite,),
            ).fetchall()
        return [dict(r) for r in rows]

    def obtenir_zone(self) -> dict:
        with self._connexion() as conn:
            row = conn.execute(
                "SELECT nom, centre, polygone, type, rayon_m, updated_at FROM geofence_config WHERE id = 1"
            ).fetchone()
        return {
            "nom": row["nom"],
            "type": row["type"] or "polygone",
            "centre": json.loads(row["centre"]),
            "polygone": json.loads(row["polygone"]),
            "rayon_m": row["rayon_m"],
            "updated_at": row["updated_at"],
        }

    def definir_zone(
        self,
        nom: str,
        type_zone: str,
        centre: list[float],
        polygone: list[list[float]],
        rayon_m: float | None,
    ) -> dict:
        ts = maintenant_iso()
        with self._connexion() as conn:
            conn.execute(
                """
                UPDATE geofence_config
                SET nom = ?, centre = ?, polygone = ?, type = ?, rayon_m = ?, updated_at = ?
                WHERE id = 1
                """,
                (nom, json.dumps(centre), json.dumps(polygone), type_zone, rayon_m, ts),
            )
            # Les états précédents n'ont plus de sens avec une nouvelle zone
            conn.execute("DELETE FROM geofence_state")
        return self.obtenir_zone()

    # ------------------------------------------------------------------ résumé
    def resume_du_jour(self) -> dict:
        jour = aujourd_hui()
        with self._connexion() as conn:
            nb_terminaux = conn.execute(
                "SELECT COUNT(DISTINCT device_id) FROM position WHERE substr(ts, 1, 10) = ?", (jour,)
            ).fetchone()[0]
            nb_positions = conn.execute(
                "SELECT COUNT(*) FROM position WHERE substr(ts, 1, 10) = ?", (jour,)
            ).fetchone()[0]
            nb_alertes = conn.execute(
                "SELECT COUNT(*) FROM geofence_event WHERE substr(ts, 1, 10) = ?", (jour,)
            ).fetchone()[0]
        return {
            "date": jour,
            "terminaux": nb_terminaux,
            "positions": nb_positions,
            "alertes": nb_alertes,
        }

    # ----------------------------------------------------------------- journal
    def ajouter_journal(
        self,
        niveau: str,
        categorie: str,
        message: str,
        device_id: str | None = None,
    ) -> dict:
        entree = {
            "ts": maintenant_iso(),
            "niveau": niveau,
            "categorie": categorie,
            "message": message,
            "device_id": device_id,
        }
        with self._connexion() as conn:
            cur = conn.execute(
                "INSERT INTO journal (ts, niveau, categorie, message, device_id) VALUES (?, ?, ?, ?, ?)",
                (entree["ts"], niveau, categorie, message, device_id),
            )
            entree["id"] = int(cur.lastrowid)
            # Rotation : on conserve les 5 000 dernières lignes
            conn.execute(
                "DELETE FROM journal WHERE id <= (SELECT MAX(id) FROM journal) - 5000"
            )
        return entree

    def lister_journal(self, limite: int = 200, apres_id: int = 0) -> list[dict]:
        with self._connexion() as conn:
            rows = conn.execute(
                """
                SELECT id, ts, niveau, categorie, message, device_id
                FROM journal WHERE id > ? ORDER BY id DESC LIMIT ?
                """,
                (apres_id, limite),
            ).fetchall()
        return [dict(r) for r in rows]

    def vider_journal(self) -> None:
        with self._connexion() as conn:
            conn.execute("DELETE FROM journal")

    def vider_donnees(self) -> None:
        """Vide positions, états de géorepérage, alertes et journal (conserve la zone)."""
        with self._connexion() as conn:
            conn.executescript(
                """
                DELETE FROM position;
                DELETE FROM geofence_state;
                DELETE FROM geofence_event;
                DELETE FROM journal;
                """
            )
