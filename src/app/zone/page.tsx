"use client";

import {
  CheckCircle2,
  Circle,
  Crosshair,
  Layers,
  Pentagon,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { formaterSurface, useApiUrl, type ZoneGeofence } from "@/lib/api";

const EditeurZone = dynamic(() => import("@/components/EditeurZone"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] lg:h-[580px] w-full items-center justify-center rounded-3xl border border-slate-200 bg-white text-sm text-slate-400">
      Chargement de l&apos;éditeur de carte...
    </div>
  ),
});

function estimerSurfaceM2(
  mode: "polygone" | "cercle",
  points: [number, number][],
  rayonM: number
): number {
  if (mode === "cercle") return Math.PI * rayonM * rayonM;
  if (points.length < 3) return 0;
  const R = 6_371_000;
  const lat0 = (points.reduce((s, p) => s + p[0], 0) / points.length) * (Math.PI / 180);
  const xy = points.map(([lat, lon]) => [
    (lon * Math.PI) / 180 * R * Math.cos(lat0),
    (lat * Math.PI) / 180 * R,
  ]);
  let s = 0;
  for (let i = 0; i < xy.length; i++) {
    const [x1, y1] = xy[i];
    const [x2, y2] = xy[(i + 1) % xy.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export default function ZonePage() {
  const apiUrl = useApiUrl();
  const [nom, setNom] = useState("Ma zone");
  const [mode, setMode] = useState<"polygone" | "cercle">("polygone");
  const [points, setPoints] = useState<[number, number][]>([
    [6.876, -5.234],
    [6.876, -5.2265],
    [6.8825, -5.2265],
    [6.8825, -5.234],
  ]);
  const [centre, setCentre] = useState<[number, number]>([6.87919, -5.23036]);
  const [rayonM, setRayonM] = useState<number>(250);
  const [fondSatellite, setFondSatellite] = useState(false);
  const [flyToTarget, setFlyToTarget] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    tick: number;
  } | null>(null);

  const [recherche, setRecherche] = useState("");
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const [messageOk, setMessageOk] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [afficherCoords, setAfficherCoords] = useState(false);

  useEffect(() => {
    let annule = false;
    fetch(`${apiUrl}/api/geofence`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((z: ZoneGeofence) => {
        if (annule) return;
        setNom(z.nom);
        setMode(z.type === "cercle" ? "cercle" : "polygone");
        setCentre(z.centre);
        if (z.type === "cercle" && z.rayon_m) {
          setRayonM(Math.round(z.rayon_m));
        }
        if (z.polygone && z.polygone.length >= 3) {
          setPoints(z.polygone);
        }
        setFlyToTarget({ lat: z.centre[0], lon: z.centre[1], zoom: 16, tick: Date.now() });
      })
      .catch(() => {
        // Garde les valeurs locales si serveur injoignable
      });
    return () => {
      annule = true;
    };
  }, [apiUrl]);

  const surfaceEstimee = useMemo(
    () => estimerSurfaceM2(mode, points, rayonM),
    [mode, points, rayonM]
  );

  async function rechercherLieu(e: React.FormEvent) {
    e.preventDefault();
    if (!recherche.trim()) return;
    setRechercheEnCours(true);
    setErreur(null);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
        recherche.trim()
      )}`;
      const resp = await fetch(url, { headers: { "Accept-Language": "fr" } });
      const res = (await resp.json()) as { lat: string; lon: string }[];
      if (res.length === 0) {
        setErreur("Lieu introuvable. Essayez un nom plus précis.");
      } else {
        const lat = Number(parseFloat(res[0].lat).toFixed(6));
        const lon = Number(parseFloat(res[0].lon).toFixed(6));
        setFlyToTarget({ lat, lon, zoom: 16, tick: Date.now() });
        if (mode === "cercle") setCentre([lat, lon]);
      }
    } catch {
      setErreur("Impossible de rechercher ce lieu pour le moment.");
    } finally {
      setRechercheEnCours(false);
    }
  }

  function centrerSurMaPosition() {
    setErreur(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErreur("Géolocalisation indisponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setFlyToTarget({ lat, lon, zoom: 17, tick: Date.now() });
        if (mode === "cercle") {
          setCentre([lat, lon]);
        }
      },
      () => setErreur("Impossible d'obtenir votre position GPS."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function basculerMode(nouveauMode: "polygone" | "cercle") {
    setMode(nouveauMode);
    if (nouveauMode === "cercle" && points.length >= 3) {
      const cLat = Number((points.reduce((s, p) => s + p[0], 0) / points.length).toFixed(6));
      const cLon = Number((points.reduce((s, p) => s + p[1], 0) / points.length).toFixed(6));
      setCentre([cLat, cLon]);
    } else if (nouveauMode === "polygone" && points.length < 3) {
      const [cLat, cLon] = centre;
      const d = 0.002;
      setPoints([
        [Number((cLat - d).toFixed(6)), Number((cLon - d).toFixed(6))],
        [Number((cLat - d).toFixed(6)), Number((cLon + d).toFixed(6))],
        [Number((cLat + d).toFixed(6)), Number((cLon + d).toFixed(6))],
        [Number((cLat + d).toFixed(6)), Number((cLon - d).toFixed(6))],
      ]);
    }
  }

  async function enregistrerZone() {
    setErreur(null);
    setMessageOk(null);

    if (!nom.trim()) {
      setErreur("Donnez un nom à votre zone.");
      return;
    }
    if (mode === "polygone" && points.length < 3) {
      setErreur("Placez au moins 3 points sur la carte pour former un polygone.");
      return;
    }

    setEnregistrement(true);
    try {
      const corps =
        mode === "cercle"
          ? { nom: nom.trim(), type: "cercle", centre, rayon_m: rayonM }
          : { nom: nom.trim(), type: "polygone", polygone: points };

      const resp = await fetch(`${apiUrl}/api/geofence`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });

      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        setErreur(d.detail || "Impossible d'enregistrer la zone.");
        return;
      }

      setMessageOk("Périmètre enregistré et appliqué en direct.");
      window.setTimeout(() => setMessageOk(null), 4000);
    } catch {
      setErreur("Serveur de suivi inaccessible. Vérifiez la connexion.");
    } finally {
      setEnregistrement(false);
    }
  }

  function modifierSommet(idx: number, axe: 0 | 1, valeur: string) {
    const num = parseFloat(valeur);
    if (Number.isNaN(num)) return;
    setPoints((prev) =>
      prev.map((p, i) =>
        i === idx ? (axe === 0 ? [num, p[1]] : [p[0], num]) : p
      )
    );
  }

  return (
    <div className="mx-auto max-w-7xl lg:px-6 lg:py-6 space-y-4">
      {/* En-tête */}
      <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-5 pt-6 pb-8 text-white rounded-b-[28px] lg:rounded-3xl shadow-md shadow-blue-900/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Modifier la zone</h1>
            <p className="text-xs text-blue-100 mt-1">
              {mode === "polygone"
                ? "Touchez la carte pour poser des points, déplacez les sommets ou cliquez sur « + » pour affiner le contour."
                : "Touchez la carte ou déplacez le centre orange, puis ajustez le rayon au mètre près."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFondSatellite((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold border transition ${
                fondSatellite
                  ? "bg-white text-blue-700 border-white"
                  : "bg-white/15 text-white border-white/25 hover:bg-white/25"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              {fondSatellite ? "Vue Satellite" : "Vue Plan"}
            </button>

            <button
              type="button"
              onClick={centrerSurMaPosition}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 border border-white/25 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 transition"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Ma position
            </button>

            <button
              type="button"
              disabled={enregistrement}
              onClick={() => void enregistrerZone()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-orange-600/25 hover:bg-orange-400 disabled:opacity-50 transition"
            >
              <Save className="h-4 w-4" />
              {enregistrement ? "Enregistrement..." : "Enregistrer la zone"}
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 lg:px-0 space-y-4">
        {messageOk && (
          <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{messageOk}</span>
          </div>
        )}

        {erreur && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
            {erreur}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Carte d'édition */}
          <div className="lg:col-span-2 space-y-3">
            {/* Recherche de lieu */}
            <form onSubmit={rechercherLieu} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  placeholder="Rechercher un quartier, une rue, une ville..."
                  className="w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={rechercheEnCours}
                className="rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition"
              >
                {rechercheEnCours ? "..." : "Aller"}
              </button>
            </form>

            <EditeurZone
              mode={mode}
              points={points}
              centre={centre}
              rayonM={rayonM}
              fondSatellite={fondSatellite}
              flyToTarget={flyToTarget}
              onChangePoints={setPoints}
              onChangeCentre={setCentre}
            />
          </div>

          {/* Panneau de réglage minutieux */}
          <aside className="space-y-4">
            <div className="rounded-3xl bg-white p-5 shadow-sm border border-slate-200/70 space-y-4">
              <div>
                <label
                  htmlFor="nom-zone"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Nom du périmètre
                </label>
                <input
                  id="nom-zone"
                  type="text"
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="Ex. Campus, Entrepôt, Quartier..."
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Forme de la zone
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => basculerMode("polygone")}
                    className={`flex items-center justify-center gap-2 rounded-2xl py-2.5 text-xs font-semibold border transition ${
                      mode === "polygone"
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <Pentagon className="h-4 w-4" />
                    Polygone libre
                  </button>
                  <button
                    type="button"
                    onClick={() => basculerMode("cercle")}
                    className={`flex items-center justify-center gap-2 rounded-2xl py-2.5 text-xs font-semibold border transition ${
                      mode === "cercle"
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <Circle className="h-4 w-4" />
                    Cercle
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50 p-3.5 flex items-center justify-between text-xs">
                <span className="text-slate-500">Surface couverte</span>
                <span className="font-bold text-slate-900">{formaterSurface(surfaceEstimee)}</span>
              </div>

              {mode === "cercle" ? (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600">Rayon</span>
                    <span className="font-bold text-blue-600">{rayonM} m</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={3000}
                    step={5}
                    value={Math.min(3000, rayonM)}
                    onChange={(e) => setRayonM(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={10}
                      max={50000}
                      step={5}
                      value={rayonM}
                      onChange={(e) => setRayonM(Math.max(10, Number(e.target.value) || 10))}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono"
                    />
                    <span className="text-xs text-slate-400">mètres</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Latitude centre</label>
                      <input
                        type="number"
                        step="0.00001"
                        value={centre[0]}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) setCentre([v, centre[1]]);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Longitude centre</label>
                      <input
                        type="number"
                        step="0.00001"
                        value={centre[1]}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) setCentre([centre[0], v]);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600">
                      Sommets placés ({points.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={points.length === 0}
                        onClick={() => setPoints((p) => p.slice(0, -1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Undo2 className="h-3 w-3" /> Annuler
                      </button>
                      <button
                        type="button"
                        disabled={points.length === 0}
                        onClick={() => setPoints([])}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3 w-3" /> Vider
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setAfficherCoords((v) => !v)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 transition"
                  >
                    {afficherCoords
                      ? "Masquer l'ajustement fin des coordonnées"
                      : "Ajustement fin des coordonnées"}
                  </button>

                  {afficherCoords && (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {points.map((pt, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="w-5 text-center text-[11px] font-bold text-blue-600">
                            {idx + 1}
                          </span>
                          <input
                            type="number"
                            step="0.00001"
                            value={pt[0]}
                            onChange={(e) => modifierSommet(idx, 0, e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-mono"
                          />
                          <input
                            type="number"
                            step="0.00001"
                            value={pt[1]}
                            onChange={(e) => modifierSommet(idx, 1, e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setPoints((p) => p.filter((_, i) => i !== idx))}
                            aria-label="Supprimer le sommet"
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setPoints((p) => [...p, centre])}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 py-1.5 text-[11px] font-medium text-slate-500 hover:border-blue-400 hover:text-blue-600"
                      >
                        <Plus className="h-3.5 w-3.5" /> Ajouter un sommet
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
