"use client";

import { RefreshCw, Search, Terminal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getWsUrl, type JournalEntry, useApiUrl, type WsMessage } from "@/lib/api";

export default function JournalPage() {
  const apiUrl = useApiUrl();
  const [entrees, setEntrees] = useState<JournalEntry[]>([]);
  const [filtreNiveau, setFiltreNiveau] = useState<string>("TOUT");
  const [recherche, setRecherche] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const chargerJournal = useCallback(async () => {
    try {
      const resp = await fetch(`${apiUrl}/api/journal?limite=250`);
      if (!resp.ok) throw new Error();
      const data = (await resp.json()) as { entrees: JournalEntry[] };
      setEntrees(data.entrees);
      setErreur(null);
    } catch {
      setErreur("Impossible de charger le journal depuis le serveur.");
    }
  }, [apiUrl]);

  useEffect(() => {
    const t = window.setTimeout(() => void chargerJournal(), 0);
    let ferme = false;
    try {
      const ws = new WebSocket(getWsUrl(apiUrl));
      wsRef.current = ws;
      ws.onmessage = (evt) => {
        if (ferme) return;
        try {
          const msg = JSON.parse(evt.data) as WsMessage;
          if (msg.type === "journal") {
            setEntrees((prev) => {
              if (prev.some((e) => e.id === msg.id)) return prev;
              return [
                {
                  id: msg.id,
                  ts: msg.ts,
                  niveau: msg.niveau,
                  categorie: msg.categorie,
                  message: msg.message,
                  device_id: msg.device_id,
                },
                ...prev,
              ].slice(0, 300);
            });
          } else if (msg.type === "reset") {
            setEntrees([]);
          }
        } catch {
          // Ignore trame invalide
        }
      };
    } catch {
      // Repli silencieux si WS bloqué
    }

    return () => {
      window.clearTimeout(t);
      ferme = true;
      if (wsRef.current) wsRef.current.close();
    };
  }, [apiUrl, chargerJournal]);

  async function effacerJournal() {
    try {
      const resp = await fetch(`${apiUrl}/api/journal`, { method: "DELETE" });
      if (resp.ok) setEntrees([]);
    } catch {
      setErreur("Impossible d'effacer le journal.");
    }
  }

  async function toutReinitialiser() {
    if (
      !window.confirm(
        "Effacer toutes les traces, alertes et entrées du journal ? (La zone délimitée sera conservée.)"
      )
    ) {
      return;
    }
    try {
      const resp = await fetch(`${apiUrl}/api/donnees`, { method: "DELETE" });
      if (resp.ok) setEntrees([]);
    } catch {
      setErreur("Impossible de réinitialiser les données.");
    }
  }

  const filtrees = entrees.filter((e) => {
    if (filtreNiveau !== "TOUT" && e.niveau !== filtreNiveau) return false;
    if (recherche.trim()) {
      const q = recherche.trim().toLowerCase();
      return (
        e.message.toLowerCase().includes(q) ||
        e.categorie.toLowerCase().includes(q) ||
        (e.device_id && e.device_id.toLowerCase().includes(q))
      );
    }
    return true;
  });

  function badgeNiveau(niveau: string) {
    if (niveau === "alerte") return "bg-rose-500/20 text-rose-300 border-rose-500/30";
    if (niveau === "warn") return "bg-amber-500/20 text-amber-300 border-amber-500/30";
    return "bg-sky-500/20 text-sky-300 border-sky-500/30";
  }

  return (
    <div className="mx-auto max-w-5xl lg:px-6 lg:py-6 space-y-4">
      <div className="bg-slate-900 px-5 pt-7 pb-8 text-white rounded-b-[28px] lg:rounded-3xl shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold flex items-center gap-2">
              <Terminal className="h-5 w-5 text-sky-400" />
              Journal d&apos;activité
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Flux en direct des événements du système ({filtrees.length} ligne(s)).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void chargerJournal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualiser
            </button>
            <button
              type="button"
              onClick={() => void effacerJournal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Vider le journal
            </button>
            <button
              type="button"
              onClick={() => void toutReinitialiser()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-950/60 border border-rose-800/60 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/60 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Tout réinitialiser
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 lg:px-0 space-y-4">
        {erreur && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
            {erreur}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {(["TOUT", "info", "warn", "alerte"] as const).map((niv) => (
            <button
              key={niv}
              type="button"
              onClick={() => setFiltreNiveau(niv)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                filtreNiveau === niv
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              {niv === "TOUT"
                ? "Tout"
                : niv === "info"
                ? "Infos"
                : niv === "warn"
                ? "Avertissements"
                : "Alertes"}
            </button>
          ))}

          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Filtrer par terminal ou message..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="rounded-3xl bg-slate-950 border border-slate-800 p-4 shadow-sm overflow-hidden">
          {filtrees.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 font-mono">
              Aucune entrée enregistrée.
            </p>
          ) : (
            <ul className="max-h-[540px] overflow-y-auto divide-y divide-slate-800/80 font-mono text-xs">
              {filtrees.map((e) => (
                <li
                  key={e.id}
                  className="py-2.5 flex flex-wrap sm:flex-nowrap items-start gap-2.5 text-slate-200"
                >
                  <span className="shrink-0 text-slate-500">
                    {new Date(e.ts).toLocaleTimeString("fr-FR")}
                  </span>
                  <span
                    className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${badgeNiveau(
                      e.niveau
                    )}`}
                  >
                    {e.niveau}
                  </span>
                  <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {e.categorie}
                  </span>
                  {e.device_id && (
                    <span className="shrink-0 font-semibold text-blue-300">{e.device_id}</span>
                  )}
                  <span className="text-slate-200 break-words">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
