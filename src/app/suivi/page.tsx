"use client";

import {
  Bell,
  Crosshair,
  Pentagon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AlerteEvent,
  type DeviceSummary,
  formaterSurface,
  type GeoJSONFeatureLineString,
  getWsUrl,
  useApiUrl,
  type WsMessage,
  type ZoneGeofence,
} from "@/lib/api";

const CarteSuivi = dynamic(() => import("@/components/CarteSuivi"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] lg:h-[580px] w-full items-center justify-center rounded-3xl border border-slate-200 bg-white text-sm text-slate-400">
      Chargement de la carte...
    </div>
  ),
});

const ZONE_INITIALE: ZoneGeofence = {
  nom: "Périmètre principal",
  type: "polygone",
  centre: [6.87919, -5.23036],
  polygone: [
    [6.876, -5.234],
    [6.876, -5.2265],
    [6.8825, -5.2265],
    [6.8825, -5.234],
  ],
};

export default function SuiviPage() {
  const apiUrl = useApiUrl();
  const [zone, setZone] = useState<ZoneGeofence>(ZONE_INITIALE);
  const [traces, setTraces] = useState<Record<string, [number, number][]>>({});
  const [terminaux, setTerminaux] = useState<Record<string, DeviceSummary>>({});
  const [selectedDevice, setSelectedDevice] = useState<string>("TOUS");
  const [alertes, setAlertes] = useState<AlerteEvent[]>([]);
  const [alerteMasqueeCle, setAlerteMasqueeCle] = useState<string | null>(null);
  const [wsStatut, setWsStatut] = useState<"connexion" | "connecte" | "deconnecte">("connexion");
  const [erreurApi, setErreurApi] = useState<string | null>(null);
  const [recenterTick, setRecenterTick] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);

  const chargerTraceTerminal = useCallback(
    async (deviceId: string) => {
      try {
        const resp = await fetch(`${apiUrl}/api/positions/${encodeURIComponent(deviceId)}`);
        if (!resp.ok) return;
        const gj = (await resp.json()) as GeoJSONFeatureLineString;
        const latlngs: [number, number][] = gj.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
        setTraces((prev) => ({ ...prev, [deviceId]: latlngs }));
      } catch {
        // Ignoré si hors ligne
      }
    },
    [apiUrl]
  );

  const chargerEtatInitial = useCallback(async () => {
    try {
      const [rZone, rDev, rEvt] = await Promise.all([
        fetch(`${apiUrl}/api/geofence`),
        fetch(`${apiUrl}/api/devices`),
        fetch(`${apiUrl}/api/evenements?limite=25`),
      ]);
      if (!rZone.ok || !rDev.ok || !rEvt.ok) throw new Error();

      const z = (await rZone.json()) as ZoneGeofence;
      const d = (await rDev.json()) as { devices: DeviceSummary[] };
      const e = (await rEvt.json()) as { evenements: AlerteEvent[] };

      setZone(z);
      const mapTerm: Record<string, DeviceSummary> = {};
      d.devices.forEach((dev) => {
        mapTerm[dev.device_id] = dev;
      });
      setTerminaux(mapTerm);
      setAlertes(e.evenements);
      setErreurApi(null);

      // Nettoie les traces des terminaux qui ne sont plus en base
      const idsActifs = new Set(d.devices.map((dev) => dev.device_id));
      setTraces((prev) => {
        const next: Record<string, [number, number][]> = {};
        Object.keys(prev).forEach((k) => {
          if (idsActifs.has(k)) next[k] = prev[k];
        });
        return next;
      });
      setSelectedDevice((cur) => (cur !== "TOUS" && !idsActifs.has(cur) ? "TOUS" : cur));

      await Promise.all(d.devices.map((dev) => chargerTraceTerminal(dev.device_id)));
    } catch {
      setErreurApi("Serveur de suivi inaccessible. Vérifiez la connexion dans l'onglet Serveur.");
    }
  }, [apiUrl, chargerTraceTerminal]);

  useEffect(() => {
    const timerInit = window.setTimeout(() => {
      void chargerEtatInitial();
    }, 0);

    let timerReconnexion: number | null = null;
    let ferme = false;

    function connecterWs() {
      if (ferme) return;
      setWsStatut("connexion");
      try {
        const ws = new WebSocket(getWsUrl(apiUrl));
        wsRef.current = ws;

        ws.onopen = () => {
          setWsStatut("connecte");
          setErreurApi(null);
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data) as WsMessage;
            if (msg.type === "position") {
              setTerminaux((prev) => ({
                ...prev,
                [msg.device_id]: {
                  device_id: msg.device_id,
                  ts: msg.ts,
                  lat: msg.lat,
                  lon: msg.lon,
                  accuracy: msg.accuracy,
                  speed: msg.speed,
                  dedans: msg.dedans,
                },
              }));
              setTraces((prev) => ({
                ...prev,
                [msg.device_id]: [...(prev[msg.device_id] || []), [msg.lat, msg.lon]],
              }));
            } else if (msg.type === "alerte") {
              const alerte: AlerteEvent = {
                device_id: msg.device_id,
                ts: msg.ts,
                evenement: msg.evenement,
                zone_nom: msg.zone_nom,
                lat: msg.lat,
                lon: msg.lon,
              };
              setAlertes((prev) => [alerte, ...prev].slice(0, 50));
            } else if (msg.type === "geofence") {
              setZone(msg.zone);
            } else if (msg.type === "reset") {
              setTraces({});
              setTerminaux({});
              setAlertes([]);
              setAlerteMasqueeCle(null);
              setSelectedDevice("TOUS");
            }
          } catch {
            // Ignore trame invalide
          }
        };

        ws.onerror = () => setWsStatut("deconnecte");
        ws.onclose = () => {
          setWsStatut("deconnecte");
          if (!ferme) {
            timerReconnexion = window.setTimeout(connecterWs, 4000);
          }
        };
      } catch {
        setWsStatut("deconnecte");
      }
    }

    connecterWs();

    return () => {
      window.clearTimeout(timerInit);
      ferme = true;
      if (timerReconnexion !== null) window.clearTimeout(timerReconnexion);
      if (wsRef.current) wsRef.current.close();
    };
  }, [apiUrl, chargerEtatInitial]);

  useEffect(() => {
    if (wsStatut === "connecte") return;
    const interval = window.setInterval(() => {
      void chargerEtatInitial();
    }, 2500);
    return () => window.clearInterval(interval);
  }, [wsStatut, chargerEtatInitial]);

  const listeIds = Object.keys(terminaux);
  const enLigne = wsStatut === "connecte" || erreurApi === null;

  // Les alertes ne concernent strictement que le terminal sélectionné
  const alertesSelectionnees =
    selectedDevice === "TOUS"
      ? []
      : alertes.filter((a) => a.device_id === selectedDevice);
  const derniereAlerteSelection = alertesSelectionnees[0] ?? null;
  const cleAlerte = derniereAlerteSelection
    ? `${derniereAlerteSelection.device_id}|${derniereAlerteSelection.ts}|${derniereAlerteSelection.evenement}`
    : null;
  const bandeauAlerte =
    derniereAlerteSelection && cleAlerte !== alerteMasqueeCle
      ? derniereAlerteSelection
      : null;

  return (
    <div className="mx-auto max-w-7xl lg:px-6 lg:py-6 space-y-4">
      {/* En-tête */}
      <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-5 pt-6 pb-8 text-white rounded-b-[28px] lg:rounded-3xl shadow-md shadow-blue-900/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight">Carte en direct</h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                  enLigne
                    ? "bg-emerald-500/20 border-emerald-300/40 text-emerald-50"
                    : "bg-rose-500/25 border-rose-300/40 text-rose-50"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    enLigne ? "bg-emerald-300 animate-pulse" : "bg-rose-300"
                  }`}
                />
                {wsStatut === "connecte" ? "En direct" : enLigne ? "Actif" : "Hors ligne"}
              </span>
            </div>
            <p className="text-xs text-blue-100 mt-1">
              {zone.nom}
              {zone.surface_m2 ? ` · ${formaterSurface(zone.surface_m2)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrer par terminal"
              value={selectedDevice}
              onChange={(e) => setSelectedDevice(e.target.value)}
              className="rounded-xl bg-white/15 backdrop-blur-sm border border-white/25 px-3 py-2 text-xs font-medium text-white focus:outline-none [&>option]:text-slate-900"
            >
              <option value="TOUS">Tous ({listeIds.length})</option>
              {listeIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setRecenterTick((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 border border-white/25 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 transition"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Recentrer
            </button>

            <button
              type="button"
              onClick={() => void chargerEtatInitial()}
              aria-label="Actualiser"
              className="inline-flex items-center justify-center rounded-xl bg-white/15 border border-white/25 p-2 text-white hover:bg-white/25 transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <Link
              href="/zone"
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-orange-600/25 hover:bg-orange-400 transition"
            >
              <Pentagon className="h-3.5 w-3.5" />
              Modifier la zone
            </Link>
          </div>
        </div>
      </div>

      <div className="px-4 lg:px-0 space-y-4">
        {/* Bandeau d'alerte (uniquement pour le terminal sélectionné) */}
        {bandeauAlerte && (
          <div
            role="alert"
            className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-white shadow-md ${
              bandeauAlerte.evenement === "SORTIE" ? "bg-rose-600" : "bg-emerald-600"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 shrink-0" />
              <span>
                <strong>{bandeauAlerte.evenement}</strong> — {bandeauAlerte.device_id} (
                {bandeauAlerte.zone_nom}) ·{" "}
                {new Date(bandeauAlerte.ts).toLocaleTimeString("fr-FR")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAlerteMasqueeCle(cleAlerte)}
              aria-label="Fermer l'alerte"
              className="rounded-lg p-1 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {erreurApi && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {erreurApi}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <CarteSuivi
              zone={zone}
              traces={traces}
              terminaux={terminaux}
              selectedDevice={selectedDevice}
              recenterTick={recenterTick}
            />
          </div>

          <aside className="space-y-4">
            <div className="rounded-3xl bg-white p-5 shadow-sm border border-slate-200/70">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                <Smartphone className="h-4 w-4 text-blue-600" />
                Terminaux actifs ({listeIds.length})
              </h2>
              {listeIds.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aucun terminal actif pour le moment.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {listeIds.map((id) => {
                    const dev = terminaux[id];
                    const horsZone = dev.dedans === false;
                    return (
                      <li
                        key={id}
                        onClick={() => setSelectedDevice(selectedDevice === id ? "TOUS" : id)}
                        className={`cursor-pointer rounded-2xl border p-3 text-xs transition ${
                          selectedDevice === id
                            ? "border-blue-500 bg-blue-50/50"
                            : "border-slate-100 bg-slate-50 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{id}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              horsZone
                                ? "bg-rose-100 text-rose-700"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {horsZone ? (
                              <>
                                <ShieldAlert className="h-3 w-3" /> Hors zone
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="h-3 w-3" /> Dans zone
                              </>
                            )}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                          <span>
                            {dev.speed !== null ? `${dev.speed.toFixed(1)} km/h` : "0 km/h"} · ±
                            {Math.round(dev.accuracy)} m
                          </span>
                          <span>{new Date(dev.ts).toLocaleTimeString("fr-FR")}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-3xl bg-white p-5 shadow-sm border border-slate-200/70">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                <Bell className="h-4 w-4 text-orange-500" />
                {selectedDevice === "TOUS"
                  ? "Alertes récentes"
                  : `Alertes · ${selectedDevice}`}
              </h2>
              {selectedDevice === "TOUS" ? (
                <p className="text-xs text-slate-400">
                  Sélectionnez un terminal pour afficher uniquement ses alertes.
                </p>
              ) : alertesSelectionnees.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aucun franchissement enregistré pour {selectedDevice}.
                </p>
              ) : (
                <ul className="max-h-60 overflow-y-auto space-y-2 pr-1">
                  {alertesSelectionnees.map((a, i) => (
                    <li
                      key={`${a.device_id}-${a.ts}-${i}`}
                      className="rounded-2xl bg-slate-50 border border-slate-100 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-bold ${
                            a.evenement === "SORTIE" ? "text-rose-600" : "text-emerald-600"
                          }`}
                        >
                          {a.evenement}
                        </span>
                        <span className="text-slate-400">
                          {new Date(a.ts).toLocaleTimeString("fr-FR")}
                        </span>
                      </div>
                      <div className="mt-0.5 text-slate-700 font-medium">{a.device_id}</div>
                      <div className="text-[11px] text-slate-400">{a.zone_nom}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
