"use client";

import {
  Activity,
  Bell,
  ChevronRight,
  Map as MapIcon,
  Navigation,
  Pentagon,
  Radio,
  Settings,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formaterSurface, type ResumeJour, useApiUrl } from "@/lib/api";

export default function HomePage() {
  const apiUrl = useApiUrl();
  const [resume, setResume] = useState<ResumeJour | null>(null);
  const [enLigne, setEnLigne] = useState<boolean | null>(null);

  useEffect(() => {
    let annule = false;
    fetch(`${apiUrl}/api/resume`)
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((data: ResumeJour) => {
        if (!annule) {
          setResume(data);
          setEnLigne(true);
        }
      })
      .catch(() => {
        if (!annule) {
          setResume(null);
          setEnLigne(false);
        }
      });
    return () => {
      annule = true;
    };
  }, [apiUrl]);

  const actions = [
    {
      href: "/emetteur",
      titre: "Émetteur GPS",
      desc: "Partager la position de cet appareil",
      icon: Radio,
      couleur: "bg-orange-50 text-orange-600",
    },
    {
      href: "/suivi",
      titre: "Carte en direct",
      desc: "Suivre les déplacements et alertes",
      icon: MapIcon,
      couleur: "bg-blue-50 text-blue-600",
    },
    {
      href: "/zone",
      titre: "Modifier la zone",
      desc: "Dessiner ou ajuster le périmètre",
      icon: Pentagon,
      couleur: "bg-emerald-50 text-emerald-600",
    },
    {
      href: "/parametres",
      titre: "Connexion",
      desc: "Serveur et QR code mobile",
      icon: Settings,
      couleur: "bg-indigo-50 text-indigo-600",
    },
  ];

  return (
    <div className="mx-auto max-w-5xl lg:px-6 lg:py-8">
      {/* En-tête bleu royal style application mobile */}
      <section className="relative overflow-hidden bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-5 pt-8 pb-16 text-white rounded-b-[32px] lg:rounded-3xl lg:px-8 lg:py-10 shadow-lg shadow-blue-900/10">
        <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 left-10 h-44 w-44 rounded-full bg-indigo-400/20 blur-2xl" />

        <div className="relative flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 lg:hidden">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25">
              <Navigation className="h-5 w-5 text-white" />
            </span>
            <div>
              <div className="text-lg font-bold tracking-tight">GeoTrack</div>
              <div className="text-xs text-blue-100">Suivi &amp; Périmètre</div>
            </div>
          </div>

          <div className="hidden lg:block">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-blue-50 backdrop-blur-sm">
              Tableau de bord
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">
              Suivi de position en temps réel
            </h1>
            <p className="mt-1.5 text-sm text-blue-100 max-w-xl">
              Surveillez vos terminaux sur la carte, gérez votre périmètre librement et recevez
              les alertes d&apos;entrée ou de sortie instantanément.
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold backdrop-blur-sm border ${
              enLigne === true
                ? "bg-emerald-500/20 border-emerald-300/40 text-emerald-50"
                : enLigne === false
                ? "bg-amber-500/25 border-amber-300/40 text-amber-50"
                : "bg-white/15 border-white/20 text-blue-50"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                enLigne === true
                  ? "bg-emerald-300 animate-pulse"
                  : enLigne === false
                  ? "bg-amber-300"
                  : "bg-blue-200"
              }`}
            />
            {enLigne === true ? "Connecté" : enLigne === false ? "Hors ligne" : "Connexion..."}
          </span>
        </div>

        <div className="relative mt-6 lg:mt-7 flex flex-wrap gap-3">
          <Link
            href="/emetteur"
            className="inline-flex items-center gap-2 rounded-2xl bg-orange-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-orange-600/30 hover:bg-orange-400 transition"
          >
            <Radio className="h-4 w-4" />
            Démarrer le suivi
          </Link>
          <Link
            href="/suivi"
            className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-5 py-3 text-sm font-semibold text-white backdrop-blur-sm border border-white/25 hover:bg-white/25 transition"
          >
            <MapIcon className="h-4 w-4" />
            Ouvrir la carte
          </Link>
        </div>
      </section>

      {/* Cartes statistiques flottantes */}
      <div className="px-4 lg:px-0 -mt-9 lg:mt-6 relative z-10 space-y-6">
        <section className="grid grid-cols-3 gap-3 lg:gap-5">
          <div className="rounded-3xl bg-white p-4 lg:p-5 shadow-sm border border-slate-200/70">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Smartphone className="h-4 w-4 text-blue-600" />
              <span>Terminaux</span>
            </div>
            <div className="mt-2 text-2xl lg:text-3xl font-bold text-slate-900">
              {resume ? resume.terminaux : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Actifs aujourd&apos;hui</div>
          </div>

          <div className="rounded-3xl bg-white p-4 lg:p-5 shadow-sm border border-slate-200/70">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Activity className="h-4 w-4 text-emerald-600" />
              <span>Positions</span>
            </div>
            <div className="mt-2 text-2xl lg:text-3xl font-bold text-slate-900">
              {resume ? resume.positions : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Reçues ce jour</div>
          </div>

          <div className="rounded-3xl bg-white p-4 lg:p-5 shadow-sm border border-slate-200/70">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Bell className="h-4 w-4 text-orange-500" />
              <span>Alertes</span>
            </div>
            <div className="mt-2 text-2xl lg:text-3xl font-bold text-slate-900">
              {resume ? resume.alertes : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Entrées / sorties</div>
          </div>
        </section>

        {/* Zone active */}
        <section className="rounded-3xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <Pentagon className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Périmètre actif
              </div>
              <div className="text-base font-bold text-slate-900">
                {resume?.zone?.nom || "Zone surveillée"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {resume?.zone
                  ? resume.zone.type === "cercle"
                    ? `Cercle · rayon ${Math.round(resume.zone.rayon_m || 0)} m · ${formaterSurface(resume.zone.surface_m2)}`
                    : `Polygone · ${resume.zone.polygone.length} sommets · ${formaterSurface(resume.zone.surface_m2)}`
                  : "Connectez le serveur pour consulter le périmètre actif"}
              </div>
            </div>
          </div>
          <Link
            href="/zone"
            className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
          >
            Modifier la zone
            <ChevronRight className="h-4 w-4" />
          </Link>
        </section>

        {/* Grille d'actions rapides */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-500 px-1">Accès rapide</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {actions.map(({ href, titre, desc, icon: Icon, couleur }) => (
              <Link
                key={href}
                href={href}
                className="group rounded-3xl bg-white p-4 lg:p-5 shadow-sm border border-slate-200/70 hover:border-blue-300 hover:shadow-md transition flex flex-col justify-between"
              >
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-2xl ${couleur} transition group-hover:scale-105`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="mt-4">
                  <div className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition">
                    {titre}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 leading-snug">{desc}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
