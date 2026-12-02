"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { setCustomApiUrl, useApiUrl } from "@/lib/api";

export default function Navbar() {
  const pathname = usePathname();
  const apiUrl = useApiUrl();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const navItems = [
    { href: "/", label: "Accueil" },
    { href: "/emetteur", label: "Émetteur mobile" },
    { href: "/suivi", label: "Supervision temps réel" },
  ];

  function openEditor() {
    setDraft(apiUrl);
    setEditing(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setCustomApiUrl(draft);
    setEditing(false);
  }

  function handleReset() {
    setCustomApiUrl("");
    setEditing(false);
  }

  return (
    <header className="border-b border-slate-800 bg-slate-950 text-slate-100">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/" className="text-base font-semibold tracking-tight text-white">
            TP 2 · Suivi GPS &amp; Géorepérage
          </Link>
          <nav className="flex items-center gap-1.5">
            {navItems.map((item) => {
              const actif = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    actif
                      ? "bg-blue-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {!editing ? (
            <>
              <span
                suppressHydrationWarning
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-slate-300"
              >
                API Python : {apiUrl}
              </span>
              <button
                type="button"
                onClick={openEditor}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700"
              >
                Configurer
              </button>
            </>
          ) : (
            <form onSubmit={handleSave} className="flex flex-wrap items-center gap-1.5">
              <input
                type="url"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="https://mon-tunnel.trycloudflare.com"
                className="w-64 rounded-md border border-slate-600 bg-slate-900 px-2.5 py-1 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-500"
              >
                Appliquer
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="rounded-md border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
              >
                Défaut
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-md px-2 py-1 text-slate-400 hover:text-white"
              >
                Annuler
              </button>
            </form>
          )}
        </div>
      </div>
    </header>
  );
}
