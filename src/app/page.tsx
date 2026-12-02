"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApiUrl } from "@/lib/api";

interface HealthInfo {
  ok: boolean;
  clientsWs?: number;
  message?: string;
}

export default function HomePage() {
  const apiUrl = useApiUrl();
  const [health, setHealth] = useState<HealthInfo | null>(null);

  useEffect(() => {
    let annule = false;
    fetch(`${apiUrl}/api/health`)
      .then((r) => r.json())
      .then((data) => {
        if (!annule) {
          setHealth({ ok: true, clientsWs: data.clients_ws ?? 0 });
        }
      })
      .catch(() => {
        if (!annule) {
          setHealth({
            ok: false,
            message:
              "Backend Python hors ligne ou inaccessible depuis ce navigateur.",
          });
        }
      });
    return () => {
      annule = true;
    };
  }, [apiUrl]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 border border-blue-200">
              Annexe B · TP 2 (Next.js + Python FastAPI)
            </span>
            <h1 className="text-2xl font-bold text-slate-900">
              Application web de suivi GPS en temps réel avec géorepérage
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              L&apos;interface utilisateur (émetteur mobile et carte de supervision Leaflet) est
              développée avec <strong>Next.js</strong> pour un déploiement HTTPS sur Vercel, tandis
              que la réception API, la validation Pydantic, le stockage SQLite, le géorepérage par
              lancer de rayon et la diffusion WebSocket restent en <strong>Python FastAPI</strong>.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs min-w-[240px]">
            <div className="font-semibold text-slate-700 mb-1">État du backend Python</div>
            {health === null ? (
              <span className="text-slate-500">Vérification en cours...</span>
            ) : health.ok ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-medium text-emerald-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Connecté ({health.clientsWs} client(s) WS)
                </div>
                <a
                  href={`${apiUrl}/docs`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-blue-600 hover:underline font-medium"
                >
                  Ouvrir Swagger /docs →
                </a>
              </div>
            ) : (
              <div className="space-y-1 text-amber-700">
                <div className="flex items-center gap-2 font-medium">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  Non joignable
                </div>
                <p className="text-[11px] text-slate-600">{health.message}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col justify-between">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">
              1. Émetteur mobile (<code className="text-sm text-blue-700">/emetteur</code>)
            </h2>
            <p className="text-sm text-slate-600">
              Remplace <code>emetteur.html</code> : lit la position du smartphone via{" "}
              <code>navigator.geolocation.watchPosition</code> (<code>enableHighAccuracy: true</code>)
              et l&apos;envoie en POST JSON vers <code>/api/positions</code> avec gestion des 3 codes
              d&apos;erreur Geolocation.
            </p>
          </div>
          <div className="mt-5">
            <Link
              href="/emetteur"
              className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              Ouvrir l&apos;émetteur →
            </Link>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col justify-between">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">
              2. Supervision temps réel (<code className="text-sm text-blue-700">/suivi</code>)
            </h2>
            <p className="text-sm text-slate-600">
              Remplace <code>suivi.html</code> : carte Leaflet centrée sur l&apos;INP-HB, trace du
              jour chargée en GeoJSON (<code>LineString</code>), mise à jour en direct par{" "}
              <code>WebSocket /ws/suivi</code>, affichage du polygone et bandeau d&apos;alerte{" "}
              <code>ENTREE</code> / <code>SORTIE</code>.
            </p>
          </div>
          <div className="mt-5">
            <Link
              href="/suivi"
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              Ouvrir la supervision →
            </Link>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3 text-sm text-slate-700">
        <h2 className="text-base font-semibold text-slate-900">
          Démarrage rapide (Backend Python + Frontend Next.js)
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-slate-900 p-4 font-mono text-xs text-slate-100 space-y-1">
            <div className="text-slate-400"># 1. Lancer l&apos;API Python FastAPI (dossier backend/)</div>
            <div>uvicorn main:app --host 0.0.0.0 --port 8000 --reload</div>
          </div>
          <div className="rounded-xl bg-slate-900 p-4 font-mono text-xs text-slate-100 space-y-1">
            <div className="text-slate-400"># 2. Exposer en HTTPS pour smartphone (tunnel)</div>
            <div>cloudflared tunnel --url http://localhost:8000</div>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Sur Vercel, définissez la variable d&apos;environnement <code>NEXT_PUBLIC_API_URL</code>{" "}
          avec l&apos;URL HTTPS de votre backend Python, ou renseignez-la directement via le bouton{" "}
          <strong>Configurer</strong> dans la barre de navigation.
        </p>
      </section>
    </div>
  );
}
