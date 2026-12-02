"use client";

import { useEffect, useRef, useState } from "react";
import { useApiUrl } from "@/lib/api";

interface DernierePosition {
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
  ts: string;
  dedans?: boolean;
  evenement?: string | null;
}

const MESSAGES_ERREUR_GEO: Record<number, string> = {
  1: "Code 1 – Autorisation refusée par l'utilisateur (autorisez la localisation et utilisez HTTPS).",
  2: "Code 2 – Position indisponible (signal GNSS/Wi-Fi indisponible).",
  3: "Code 3 – Délai dépassé lors de la recherche de position.",
};

export default function EmetteurPage() {
  const apiUrl = useApiUrl();
  const [deviceId, setDeviceId] = useState("SMARTPHONE-01");
  const [actif, setActif] = useState(false);
  const [nbEnvoyees, setNbEnvoyees] = useState(0);
  const [nbRejetees, setNbRejetees] = useState(0);
  const [dernierePos, setDernierePos] = useState<DernierePosition | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  async function transmettrePosition(
    lat: number,
    lon: number,
    accuracy: number,
    speedMs: number | null
  ) {
    const idPropre = deviceId.trim() || "SMARTPHONE-01";
    const speedKmh = speedMs !== null && !Number.isNaN(speedMs) ? Number((speedMs * 3.6).toFixed(2)) : null;
    const ts = new Date().toISOString();

    try {
      const resp = await fetch(`${apiUrl}/api/positions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: idPropre,
          ts,
          lat,
          lon,
          accuracy,
          speed: speedKmh,
        }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setNbRejetees((n) => n + 1);
        setErreur(
          data.detail
            ? `Serveur (${resp.status}) : ${data.detail}`
            : `Rejet serveur HTTP ${resp.status}`
        );
        return;
      }

      setErreur(null);
      setNbEnvoyees((n) => n + 1);
      setDernierePos({
        lat,
        lon,
        accuracy,
        speed: speedKmh,
        ts,
        dedans: data.dedans,
        evenement: data.evenement ?? null,
      });

      if (data.evenement) {
        setInfo(`Alerte géorepérage déclenchée : ${data.evenement}`);
      }
    } catch {
      setErreur(`Impossible de joindre l'API Python (${apiUrl}).`);
    }
  }

  function demarrer() {
    setErreur(null);
    setInfo(null);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErreur("L'API Geolocation n'est pas prise en charge par ce navigateur.");
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    const idSuivi = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed } = pos.coords;
        void transmettrePosition(latitude, longitude, accuracy, speed);
      },
      (err) => {
        const msg = MESSAGES_ERREUR_GEO[err.code] || `Erreur Geolocation (${err.code}) : ${err.message}`;
        setErreur(msg);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    watchIdRef.current = idSuivi;
    setActif(true);
    setInfo("Suivi GPS actif (watchPosition avec enableHighAccuracy: true).");
  }

  function arreter() {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setActif(false);
    setInfo("Émission arrêtée.");
  }

  async function centrerZoneSurMoi() {
    if (!dernierePos) {
      setErreur("Acquérez d'abord une position GPS avant de centrer la zone.");
      return;
    }
    const { lat, lon } = dernierePos;
    const dLat = 0.0025;
    const dLon = 0.0025;
    try {
      const resp = await fetch(`${apiUrl}/api/geofence`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: "Zone personnalisée (autour du terminal)",
          centre: [lat, lon],
          polygone: [
            [lat - dLat, lon - dLon],
            [lat - dLat, lon + dLon],
            [lat + dLat, lon + dLon],
            [lat + dLat, lon - dLon],
          ],
        }),
      });
      if (resp.ok) {
        setErreur(null);
        setInfo("Enceinte de géorepérage centrée autour de votre position actuelle (±275 m).");
      }
    } catch {
      setErreur("Impossible de mettre à jour la zone sur le serveur.");
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Émetteur GPS mobile</h1>
          <p className="text-sm text-slate-600 mt-1">
            Collecte continue via <code>watchPosition</code> et envoi HTTP POST vers{" "}
            <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">{apiUrl}/api/positions</code>.
            Les positions dont la précision dépasse 50 m sont rejetées par le serveur Python.
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="device-id" className="block text-sm font-medium text-slate-700">
            Identifiant du terminal
          </label>
          <input
            id="device-id"
            type="text"
            value={deviceId}
            disabled={actif}
            onChange={(e) => setDeviceId(e.target.value)}
            placeholder="Ex. SMARTPHONE-01"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={demarrer}
            disabled={actif}
            className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Démarrer
          </button>
          <button
            type="button"
            onClick={arreter}
            disabled={!actif}
            className="rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            Arrêter
          </button>
          {dernierePos && (
            <button
              type="button"
              onClick={centrerZoneSurMoi}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Centrer la zone sur ma position
            </button>
          )}
        </div>

        {info && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
            {info}
          </div>
        )}

        {erreur && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {erreur}
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 pt-2 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Positions transmises</div>
            <div className="text-2xl font-bold text-slate-900">{nbEnvoyees}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Rejetées (&gt; 50 m / err.)</div>
            <div className="text-2xl font-bold text-amber-600">{nbRejetees}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 col-span-2 sm:col-span-1">
            <div className="text-xs text-slate-500">Précision actuelle</div>
            <div className="text-2xl font-bold text-slate-900">
              {dernierePos ? `${dernierePos.accuracy.toFixed(1)} m` : "—"}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm space-y-1.5">
          <div className="font-semibold text-slate-800">Dernière position acceptée</div>
          {dernierePos ? (
            <div className="grid gap-1 font-mono text-xs text-slate-700">
              <div>Latitude : {dernierePos.lat.toFixed(6)}°</div>
              <div>Longitude : {dernierePos.lon.toFixed(6)}°</div>
              <div>
                Vitesse : {dernierePos.speed !== null ? `${dernierePos.speed.toFixed(1)} km/h` : "Non fournie"}
              </div>
              <div>Horodatage UTC : {dernierePos.ts}</div>
              <div>
                État zone :{" "}
                <span
                  className={
                    dernierePos.dedans
                      ? "font-semibold text-emerald-700"
                      : "font-semibold text-rose-700"
                  }
                >
                  {dernierePos.dedans ? "Dans l'enceinte" : "Hors enceinte"}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Aucune position envoyée pour le moment.</p>
          )}
        </div>
      </div>
    </div>
  );
}
