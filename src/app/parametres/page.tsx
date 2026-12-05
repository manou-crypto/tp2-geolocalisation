"use client";

import { CheckCircle2, Copy, QrCode, RotateCcw, Server, Wifi, WifiOff } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { setCustomApiUrl, useApiUrl } from "@/lib/api";

export default function ParametresPage() {
  const apiUrl = useApiUrl();
  const [draft, setDraft] = useState(apiUrl);
  const [testStatut, setTestStatut] = useState<"idle" | "ok" | "err">("idle");
  const [enregistre, setEnregistre] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [lienPartage, setLienPartage] = useState<string>("");
  const [copie, setCopie] = useState(false);

  useEffect(() => {
    const origine = window.location.origin;
    const urlMobile = `${origine}/emetteur?serveur=${encodeURIComponent(apiUrl)}`;
    let annule = false;
    QRCode.toDataURL(urlMobile, { width: 220, margin: 1 })
      .then((dataUrl) => {
        if (!annule) {
          setLienPartage(urlMobile);
          setQrDataUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!annule) setQrDataUrl("");
      });
    return () => {
      annule = true;
    };
  }, [apiUrl]);

  async function testerConnexion(urlCible: string) {
    try {
      const resp = await fetch(`${urlCible.replace(/\/+$/, "")}/api/health`);
      setTestStatut(resp.ok ? "ok" : "err");
    } catch {
      setTestStatut("err");
    }
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const saved = setCustomApiUrl(draft);
    setDraft(saved);
    setEnregistre(true);
    void testerConnexion(saved);
    window.setTimeout(() => setEnregistre(false), 2500);
  }

  function handleReset() {
    const reset = setCustomApiUrl("");
    setDraft(reset);
    setTestStatut("idle");
  }

  async function copierLien() {
    if (!lienPartage) return;
    try {
      await navigator.clipboard.writeText(lienPartage);
      setCopie(true);
      window.setTimeout(() => setCopie(false), 2000);
    } catch {
      // Ignore si presse-papiers non autorisé
    }
  }

  return (
    <div className="mx-auto max-w-2xl lg:py-8 lg:px-4 space-y-5">
      <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-5 pt-7 pb-14 text-white rounded-b-[32px] lg:rounded-3xl shadow-lg shadow-blue-900/10">
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2.5">
          <Server className="h-5 w-5" />
          Connexion &amp; Mobile
        </h1>
        <p className="text-xs text-blue-100 mt-1">
          Configurez l&apos;adresse du serveur de suivi et connectez rapidement votre smartphone.
        </p>
      </div>

      <div className="px-4 lg:px-0 -mt-8 space-y-5">
        <form
          onSubmit={handleSave}
          className="rounded-3xl bg-white p-6 shadow-sm border border-slate-200/70 space-y-4"
        >
          <div>
            <label
              htmlFor="server-url"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2"
            >
              Adresse du serveur
            </label>
            <input
              id="server-url"
              type="url"
              required
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="https://votre-serveur.exemple.com"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              className="rounded-2xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 hover:bg-blue-500 transition"
            >
              Enregistrer
            </button>
            <button
              type="button"
              onClick={() => void testerConnexion(draft)}
              className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              Tester la connexion
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Réinitialiser
            </button>
          </div>

          {(enregistre || testStatut !== "idle") && (
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              {enregistre && (
                <span className="inline-flex items-center gap-1 text-blue-600 font-semibold">
                  <CheckCircle2 className="h-4 w-4" /> Adresse enregistrée
                </span>
              )}
              {testStatut === "ok" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700">
                  <Wifi className="h-3.5 w-3.5" /> Serveur joignable
                </span>
              )}
              {testStatut === "err" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 font-semibold text-rose-700">
                  <WifiOff className="h-3.5 w-3.5" /> Serveur injoignable
                </span>
              )}
            </div>
          )}
        </form>

        {/* QR Code pour ouvrir l'émetteur directement sur téléphone */}
        <div className="rounded-3xl bg-white p-6 shadow-sm border border-slate-200/70">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            {qrDataUrl && (
              <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-inner">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="QR code mobile" className="h-44 w-44" />
              </div>
            )}
            <div className="space-y-3 text-center sm:text-left">
              <div className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                <QrCode className="h-4 w-4 text-blue-600" />
                Connecter un smartphone
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Scannez ce QR code avec l&apos;appareil photo de votre téléphone pour ouvrir
                directement l&apos;émetteur GPS déjà relié au serveur actif.
              </p>
              <button
                type="button"
                onClick={() => void copierLien()}
                className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
              >
                <Copy className="h-3.5 w-3.5" />
                {copie ? "Lien copié !" : "Copier le lien d'accès"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
