"use client";

import {
  Home,
  Map as MapIcon,
  Navigation,
  Pentagon,
  Radio,
  Settings,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { setCustomApiUrl } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/", label: "Accueil", shortLabel: "Accueil", icon: Home },
  { href: "/emetteur", label: "Émetteur GPS", shortLabel: "Émetteur", icon: Radio },
  { href: "/suivi", label: "Carte en direct", shortLabel: "Carte", icon: MapIcon },
  { href: "/zone", label: "Modifier la zone", shortLabel: "Zone", icon: Pentagon },
  { href: "/parametres", label: "Connexion", shortLabel: "Serveur", icon: Settings },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // Permet la configuration automatique via QR code (?serveur=https://...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const serveur = params.get("serveur");
    if (serveur && /^https?:\/\//i.test(serveur.trim())) {
      setCustomApiUrl(serveur.trim());
      params.delete("serveur");
      const query = params.toString();
      const nouvelleUrl = `${window.location.pathname}${query ? `?${query}` : ""}`;
      window.history.replaceState({}, "", nouvelleUrl);
    }
  }, []);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-100 text-slate-900">
      {/* Barre latérale PC */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/80 shadow-sm z-30">
        <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 px-6 py-7 text-white">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 shadow-inner">
              <Navigation className="h-5 w-5 text-white" />
            </span>
            <div>
              <div className="text-lg font-bold tracking-tight leading-none">GeoTrack</div>
              <div className="text-xs text-blue-100 mt-1">Suivi &amp; Périmètre</div>
            </div>
          </Link>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const actif = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition ${
                  actif
                    ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-5 w-5 ${actif ? "text-white" : "text-slate-400"}`} />
                {label}
              </Link>
            );
          })}
        </nav>

        {/* Accès discret au journal d'activité */}
        <div className="border-t border-slate-100 px-5 py-3 flex items-center justify-between text-[11px] text-slate-400">
          <span>GeoTrack v2.0</span>
          <Link
            href="/journal"
            title="Journal d'activité"
            aria-label="Ouvrir le journal d'activité"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600 transition"
          >
            <Terminal className="h-3.5 w-3.5" />
          </Link>
        </div>
      </aside>

      {/* Contenu principal */}
      <div className="flex-1 flex flex-col lg:pl-64 min-h-screen">
        <main className="flex-1 pb-24 lg:pb-8">{children}</main>

        {/* Pied discret mobile avec accès caché aux logs */}
        <footer className="lg:hidden pb-20 pt-2 flex justify-center">
          <Link
            href="/journal"
            title="Journal d'activité"
            aria-label="Ouvrir le journal d'activité"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] text-slate-300 hover:text-slate-500 transition"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
            <span>v2.0</span>
          </Link>
        </footer>
      </div>

      {/* Barre de navigation inférieure Mobile */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200/80 bg-white/95 backdrop-blur-md px-2 py-1.5 shadow-[0_-6px_24px_rgba(15,23,42,0.06)]">
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {NAV_ITEMS.map(({ href, shortLabel, icon: Icon }) => {
            const actif = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-medium transition ${
                  actif ? "text-blue-600" : "text-slate-400 hover:text-slate-700"
                }`}
              >
                <span
                  className={`flex h-8 w-10 items-center justify-center rounded-xl transition ${
                    actif ? "bg-blue-50 text-blue-600" : ""
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span>{shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
