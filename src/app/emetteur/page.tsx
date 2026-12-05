"use client";

import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Gauge,
  MapPin,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Square,
} from "lucide-react";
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

const MESSAGES_ERREUR_GPS: Record<number, string> = {
  1: "Autorisation de localisation refusée. Activez le GPS dans les paramètres du navigateur.",
  2: "Signal GPS indisponible. Placez-vous à l'extérieur ou près d'une fenêtre.",
  3: "Délai d'acquisition dépassé. Nouvelle tentative en cours.",
};

export default function EmetteurPage() {
  const apiUrl = useApiUrl();
  const [deviceId, setDeviceId] = useState("Mon-Appareil");
  const [actif, setActif] = useState(false);
  const [nbEnvoyees, setNbEnvoyees] = useState(0);
  const [nbIgnorees, setNbIgnorees] = useState(0);
  const [dernierePrecision, setDernierePrecision] = useState<number | null>(null);
  const [dernierePos, setDernierePos] = useState<DernierePosition | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [alerteZone, setAlerteZone] = useState<string | null>(null);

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
    setDernierePrecision(accuracy);
    const idPropre = deviceId.trim() || "Mon-Appareil";
    const speedKmh =
      speedMs !== null && !Number.isNaN(speedMs) ? Number((speedMs * 3.6).toFixed(1)) : null;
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
        setNbIgnorees((n) => n + 1);
        setErreur(
          accuracy > 50
            ? `Signal GPS trop imprécis (±${Math.round(accuracy)} m). En attente d'un meilleur signal.`
            : data.detail || "La position n'a pas pu être enregistrée."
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
        setAlerteZone(
          data.evenement === "SORTIE"
            ? "Sortie du périmètre détectée"
            : "Entrée dans le périmètre détectée"
        );
      }
    } catch {
      setErreur("Serveur de suivi inaccessible. Vérifiez l'adresse dans Connexion.");
    }
  }

  function demarrer() {
    setErreur(null);
    setAlerteZone(null);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErreur("La géolocalisation n'est pas prise en charge sur cet appareil.");
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed } = pos.coords;
        void transmettrePosition(latitude, longitude, accuracy, speed);
      },
      (err) => {
        setErreur(MESSAGES_ERREUR_GPS[err.code] || "Impossible d'obtenir votre position.");
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    setActif(true);
  }

  function arreter() {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setActif(false);
  }

  return (
    <div className="mx-auto max-w-xl lg:py-8 lg:px-4">
      {/* Bandeau bleu */}
      <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-5 pt-7 pb-14 text-white rounded-b-[32px] lg:rounded-3xl shadow-lg shadow-blue-900/10">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Émetteur GPS</h1>
            <p className="text-xs text-blue-100 mt-1">
              Partagez votre position en continu avec la carte de supervision.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold border ${
              actif
                ? "bg-emerald-500/25 border-emerald-300/40 text-emerald-50"
                : "bg-white/15 border-white/20 text-blue-50"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                actif ? "bg-emerald-300 animate-pulse" : "bg-blue-200"
              }`}
            />
            {actif ? "Actif" : "En veille"}
          </span>
        </div>
      </div>

      {/* Carte principale */}
      <div className="px-4 lg:px-0 -mt-8 space-y-4">
        <div className="rounded-3xl bg-white p-5 sm:p-6 shadow-sm border border-slate-200/70 space-y-5">
          <div>
            <label
              htmlFor="device-id"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
            >
              Nom du terminal
            </label>
            <input
              id="device-id"
              type="text"
              value={deviceId}
              disabled={actif}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="Ex. Véhicule 01 ou Prénom"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none disabled:opacity-60 transition"
            />
          </div>

          {!actif ? (
            <button
              type="button"
              onClick={demarrer}
              className="w-full flex items-center justify-center gap-2.5 rounded-2xl bg-orange-500 py-3.5 text-sm font-bold text-white shadow-lg shadow-orange-500/25 hover:bg-orange-400 active:scale-[0.99] transition"
            >
              <Radio className="h-5 w-5" />
              Démarrer le partage
            </button>
          ) : (
            <button
              type="button"
              onClick={arreter}
              className="w-full flex items-center justify-center gap-2.5 rounded-2xl bg-rose-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-rose-600/25 hover:bg-rose-500 active:scale-[0.99] transition"
            >
              <Square className="h-4 w-4 fill-current" />
              Arrêter le partage
            </button>
          )}

          {alerteZone && (
            <div className="flex items-center gap-2.5 rounded-2xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm font-medium text-blue-800">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-blue-600" />
              <span>{alerteZone}</span>
            </div>
          )}

          {erreur && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
              <span>{erreur}</span>
            </div>
          )}
        </div>

        {/* Compteurs */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-3xl bg-white p-4 shadow-sm border border-slate-200/70 text-center">
            <div className="text-[11px] font-medium text-slate-400">Envoyées</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{nbEnvoyees}</div>
          </div>
          <div className="rounded-3xl bg-white p-4 shadow-sm border border-slate-200/70 text-center">
            <div className="text-[11px] font-medium text-slate-400">Ignorées</div>
            <div className="mt-1 text-2xl font-bold text-amber-600">{nbIgnorees}</div>
          </div>
          <div className="rounded-3xl bg-white p-4 shadow-sm border border-slate-200/70 text-center">
            <div className="text-[11px] font-medium text-slate-400">Précision</div>
            <div className="mt-1 text-2xl font-bold text-blue-600">
              {dernierePrecision !== null ? `±${Math.round(dernierePrecision)}m` : "—"}
            </div>
          </div>
        </div>

        {/* Position courante */}
        <div className="rounded-3xl bg-white p-5 shadow-sm border border-slate-200/70 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-blue-600" />
              Position actuelle
            </h2>
            {dernierePos && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                  dernierePos.dedans === false
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {dernierePos.dedans === false ? (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" /> Hors zone
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" /> Dans la zone
                  </>
                )}
              </span>
            )}
          </div>

          {dernierePos ? (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Compass className="h-3.5 w-3.5" /> Coordonnées
                </div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-800">
                  {dernierePos.lat.toFixed(5)}, {dernierePos.lon.toFixed(5)}
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Gauge className="h-3.5 w-3.5" /> Vitesse
                </div>
                <div className="mt-1 text-sm font-bold text-slate-800">
                  {dernierePos.speed !== null ? `${dernierePos.speed.toFixed(1)} km/h` : "0 km/h"}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Appuyez sur « Démarrer le partage » pour transmettre votre position.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
