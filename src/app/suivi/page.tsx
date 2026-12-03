"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AlerteEvent,
  type DeviceSummary,
  type GeoJSONFeatureLineString,
  getWsUrl,
  useApiUrl,
  type WsMessage,
  type ZoneGeofence,
} from "@/lib/api";

const CarteSuivi = dynamic(() => import("@/components/CarteSuivi"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[540px] w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-500">
      Chargement de la carte Leaflet...
    </div>
  ),
});

const SITES_INPHB: Record<string, ZoneGeofence> = {
  centre: {
    nom: "INP-HB Site Centre (Yamoussoukro)",
    centre: [6.87919, -5.23036],
    polygone: [
      [6.876, -5.234],
      [6.876, -5.2265],
      [6.8825, -5.2265],
      [6.8825, -5.234],
    ],
  },
  nord: {
    nom: "INP-HB Site Nord / ESA (Yamoussoukro)",
    centre: [6.88845, -5.22427],
    polygone: [
      [6.8855, -5.228],
      [6.8855, -5.2205],
      [6.8915, -5.2205],
      [6.8915, -5.228],
    ],
  },
  sud: {
    nom: "INP-HB Site Sud / ENSTP (Yamoussoukro)",
    centre: [6.8665, -5.237],
    polygone: [
      [6.8635, -5.2405],
      [6.8635, -5.2335],
      [6.8695, -5.2335],
      [6.8695, -5.2405],
    ],
  },
};

export default function SuiviPage() {
  const apiUrl = useApiUrl();
  const [zone, setZone] = useState<ZoneGeofence>(SITES_INPHB.centre);
  const [traces, setTraces] = useState<Record<string, [number, number][]>>({});
  const [terminaux, setTerminaux] = useState<Record<string, DeviceSummary>>({});
  const [selectedDevice, setSelectedDevice] = useState<string>("TOUS");
  const [alertes, setAlertes] = useState<AlerteEvent[]>([]);
  const [derniereAlerte, setDerniereAlerte] = useState<AlerteEvent | null>(null);
  const [wsStatut, setWsStatut] = useState<"connexion" | "connecte" | "deconnecte">("connexion");
  const [erreurApi, setErreurApi] = useState<string | null>(null);
  const [simulationEnCours, setSimulationEnCours] = useState(false);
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
        // Ignoré si le serveur est hors ligne
      }
    },
    [apiUrl]
  );

  const chargerEtatInitial = useCallback(async () => {
    try {
      const [rZone, rDev, rEvt] = await Promise.all([
        fetch(`${apiUrl}/api/geofence`),
        fetch(`${apiUrl}/api/devices`),
        fetch(`${apiUrl}/api/evenements?limite=20`),
      ]);

      if (!rZone.ok || !rDev.ok || !rEvt.ok) {
        throw new Error(`HTTP ${rZone.status}/${rDev.status}/${rEvt.status}`);
      }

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
      setDerniereAlerte(e.evenements[0] ?? null);
      setErreurApi(null);

      await Promise.all(d.devices.map((dev) => chargerTraceTerminal(dev.device_id)));
    } catch {
      const isHttpsVercelVersLocal =
        typeof window !== "undefined" &&
        window.location.protocol === "https:" &&
        apiUrl.startsWith("http://127.0.0.1");

      setErreurApi(
        isHttpsVercelVersLocal
          ? `Impossible de joindre ${apiUrl} depuis cette page HTTPS. Vérifiez que uvicorn est bien démarré (et relancé après la mise à jour CORS), acceptez la demande « Accès au réseau local » dans votre navigateur si elle s'affiche, ou utilisez un tunnel HTTPS (cloudflared) / http://localhost:3000.`
          : `Impossible de charger les données depuis ${apiUrl}. Vérifiez que le backend FastAPI est démarré.`
      );
    }
  }, [apiUrl, chargerTraceTerminal]);

  useEffect(() => {
    const timerInit = window.setTimeout(() => {
      void chargerEtatInitial();
    }, 0);

    let timerReconnexion: number | null = null;
    let fermeVolontairement = false;

    function connecterWs() {
      if (fermeVolontairement) return;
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
              setDerniereAlerte(alerte);
              setAlertes((prev) => [alerte, ...prev].slice(0, 30));
            } else if (msg.type === "geofence") {
              setZone({ nom: msg.nom, centre: msg.centre, polygone: msg.polygone });
            }
          } catch {
            // Ignore trame invalide
          }
        };

        ws.onerror = () => {
          setWsStatut("deconnecte");
        };

        ws.onclose = () => {
          setWsStatut("deconnecte");
          if (!fermeVolontairement) {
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
      fermeVolontairement = true;
      if (timerReconnexion !== null) window.clearTimeout(timerReconnexion);
      if (wsRef.current) wsRef.current.close();
    };
  }, [apiUrl, chargerEtatInitial]);

  // Repli HTTP automatique si le WebSocket est bloqué (ex. https:// -> ws:// local)
  useEffect(() => {
    if (wsStatut === "connecte") return;
    const interval = window.setInterval(() => {
      void chargerEtatInitial();
    }, 2000);
    return () => {
      window.clearInterval(interval);
    };
  }, [wsStatut, chargerEtatInitial]);

  async function lancerSimulation() {
    setSimulationEnCours(true);
    setErreurApi(null);
    const cible = selectedDevice !== "TOUS" ? selectedDevice : "SIM-INP-01";
    try {
      const resp = await fetch(`${apiUrl}/api/simuler/${encodeURIComponent(cible)}?delai_s=0.35`, {
        method: "POST",
      });
      if (!resp.ok) {
        setErreurApi(`Échec lors du lancement de la simulation (HTTP ${resp.status}).`);
      } else {
        await chargerEtatInitial();
      }
    } catch {
      setErreurApi(`API Python injoignable (${apiUrl}).`);
    } finally {
      setSimulationEnCours(false);
    }
  }

  async function changerSiteZone(siteCle: string) {
    const cible = SITES_INPHB[siteCle];
    if (!cible) return;
    setZone(cible);
    try {
      const resp = await fetch(`${apiUrl}/api/geofence`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cible),
      });
      if (resp.ok) {
        await chargerEtatInitial();
      }
    } catch {
      // Garde le changement visuel local si l'API est hors ligne
    }
  }

  const listeIds = Object.keys(terminaux);
  const apiConnecteeViaHttp = wsStatut !== "connecte" && erreurApi === null;
  const siteActif = zone.nom.includes("Site Nord")
    ? "nord"
    : zone.nom.includes("Site Sud")
    ? "sud"
    : zone.nom.includes("Site Centre")
    ? "centre"
    : "custom";

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-4">
      {derniereAlerte && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-sm ${
            derniereAlerte.evenement === "SORTIE"
              ? "border-rose-300 bg-rose-50 text-rose-900"
              : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-bold text-white ${
                derniereAlerte.evenement === "SORTIE" ? "bg-rose-600" : "bg-emerald-600"
              }`}
            >
              {derniereAlerte.evenement}
            </span>
            <span>
              Terminal <strong>{derniereAlerte.device_id}</strong> · {derniereAlerte.zone_nom} (
              {new Date(derniereAlerte.ts).toLocaleTimeString("fr-FR")})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDerniereAlerte(null)}
            className="text-xs opacity-75 hover:opacity-100"
          >
            Masquer
          </button>
        </div>
      )}

      {erreurApi && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {erreurApi}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-bold text-slate-900">Supervision en temps réel</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              wsStatut === "connecte"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : apiConnecteeViaHttp
                ? "bg-sky-50 text-sky-700 border border-sky-200"
                : wsStatut === "connexion"
                ? "bg-amber-50 text-amber-700 border border-amber-200"
                : "bg-rose-50 text-rose-700 border border-rose-200"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatut === "connecte"
                  ? "bg-emerald-500"
                  : apiConnecteeViaHttp
                  ? "bg-sky-500"
                  : wsStatut === "connexion"
                  ? "bg-amber-500"
                  : "bg-rose-500"
              }`}
            />
            {wsStatut === "connecte"
              ? "WebSocket connecté"
              : apiConnecteeViaHttp
              ? "API connectée (synchro HTTP 2s)"
              : wsStatut === "connexion"
              ? "Connexion..."
              : "API / WS hors ligne"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Choisir le site INP-HB"
            value={siteActif}
            onChange={(e) => void changerSiteZone(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="centre">Zone : INP-HB Site Centre</option>
            <option value="nord">Zone : INP-HB Site Nord (ESA)</option>
            <option value="sud">Zone : INP-HB Site Sud (ENSTP)</option>
            {siteActif === "custom" && <option value="custom">Zone personnalisée</option>}
          </select>

          <select
            aria-label="Filtrer par terminal"
            value={selectedDevice}
            onChange={(e) => setSelectedDevice(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="TOUS">Tous les terminaux ({listeIds.length})</option>
            {listeIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setRecenterTick((n) => n + 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Recentrer
          </button>

          <button
            type="button"
            onClick={() => void chargerEtatInitial()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Recharger trace
          </button>

          <button
            type="button"
            disabled={simulationEnCours}
            onClick={() => void lancerSimulation()}
            className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {simulationEnCours ? "Simulation..." : "Simuler sortie / entrée"}
          </button>
        </div>
      </div>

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
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Zone surveillée</h2>
            <p className="text-xs text-slate-600">{zone.nom}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">
              Terminaux actifs ({listeIds.length})
            </h2>
            {listeIds.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucun terminal reçu aujourd&apos;hui. Ouvrez <code>/emetteur</code> sur votre
                smartphone ou cliquez sur <strong>Simuler sortie / entrée</strong>.
              </p>
            ) : (
              <ul className="space-y-2">
                {listeIds.map((id) => {
                  const dev = terminaux[id];
                  return (
                    <li
                      key={id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{id}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            dev.dedans === false
                              ? "bg-rose-100 text-rose-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {dev.dedans === false ? "HORS ZONE" : "DANS ZONE"}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600">
                        ({dev.lat.toFixed(5)}, {dev.lon.toFixed(5)}) ·{" "}
                        {dev.speed !== null ? `${dev.speed.toFixed(1)} km/h` : "0 km/h"} · ±
                        {dev.accuracy.toFixed(1)} m
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">
              Journal des alertes (hystérésis 2 pts)
            </h2>
            {alertes.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun franchissement d&apos;enceinte détecté.</p>
            ) : (
              <ul className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {alertes.map((a, i) => (
                  <li
                    key={`${a.device_id}-${a.ts}-${i}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-bold ${
                          a.evenement === "SORTIE" ? "text-rose-700" : "text-emerald-700"
                        }`}
                      >
                        {a.evenement}
                      </span>
                      <span className="text-slate-500">
                        {new Date(a.ts).toLocaleTimeString("fr-FR")}
                      </span>
                    </div>
                    <div className="text-slate-700 mt-0.5">
                      {a.device_id} · {a.zone_nom}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
