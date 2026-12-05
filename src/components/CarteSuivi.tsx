"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { DeviceSummary, ZoneGeofence } from "@/lib/api";

interface CarteSuiviProps {
  zone: ZoneGeofence;
  traces: Record<string, [number, number][]>;
  terminaux: Record<string, DeviceSummary>;
  selectedDevice: string;
  recenterTick?: number;
}

function formaterHeure(tsIso: string): string {
  const d = new Date(tsIso);
  if (Number.isNaN(d.getTime())) return tsIso;
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function CarteSuivi({
  zone,
  traces,
  terminaux,
  selectedDevice,
  recenterTick = 0,
}: CarteSuiviProps) {
  const conteneurRef = useRef<HTMLDivElement | null>(null);
  const carteRef = useRef<L.Map | null>(null);
  const formeZoneRef = useRef<L.Polygon | L.Circle | null>(null);
  const calquesTerminauxRef = useRef<L.LayerGroup | null>(null);
  const cleZonePrecedenteRef = useRef<string>("");

  useEffect(() => {
    if (!conteneurRef.current || carteRef.current) return;

    const carte = L.map(conteneurRef.current).setView(zone.centre, 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(carte);

    calquesTerminauxRef.current = L.layerGroup().addTo(carte);
    carteRef.current = carte;

    const timerTaille = window.setTimeout(() => carte.invalidateSize(), 60);

    return () => {
      window.clearTimeout(timerTaille);
      carte.remove();
      carteRef.current = null;
      formeZoneRef.current = null;
      calquesTerminauxRef.current = null;
      cleZonePrecedenteRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const carte = carteRef.current;
    if (!carte) return;

    if (formeZoneRef.current) {
      formeZoneRef.current.remove();
    }

    const styleZone = {
      color: "#059669",
      weight: 3,
      fillColor: "#10b981",
      fillOpacity: 0.18,
      dashArray: "8, 5",
    };

    if (zone.type === "cercle" && zone.rayon_m) {
      formeZoneRef.current = L.circle(zone.centre, {
        ...styleZone,
        radius: zone.rayon_m,
      })
        .addTo(carte)
        .bindTooltip(zone.nom, { sticky: true });
    } else {
      formeZoneRef.current = L.polygon(zone.polygone, styleZone)
        .addTo(carte)
        .bindTooltip(zone.nom, { sticky: true });
    }

    const cle = `${zone.type}|${zone.centre[0]},${zone.centre[1]}|${zone.rayon_m ?? ""}|${zone.polygone.length}`;
    if (cleZonePrecedenteRef.current !== cle) {
      cleZonePrecedenteRef.current = cle;
      carte.fitBounds(formeZoneRef.current.getBounds(), { padding: [36, 36] });
    }
  }, [zone]);

  useEffect(() => {
    if (recenterTick <= 0) return;
    const carte = carteRef.current;
    const forme = formeZoneRef.current;
    if (carte && forme) {
      carte.fitBounds(forme.getBounds(), { padding: [36, 36] });
    }
  }, [recenterTick]);

  useEffect(() => {
    const carte = carteRef.current;
    const groupe = calquesTerminauxRef.current;
    if (!carte || !groupe) return;

    groupe.clearLayers();

    const ids = new Set([...Object.keys(traces), ...Object.keys(terminaux)]);
    ids.forEach((id) => {
      if (selectedDevice !== "TOUS" && id !== selectedDevice) return;

      const pts = traces[id] || [];
      if (pts.length > 0) {
        L.polyline(pts, {
          color: "#2563eb",
          weight: 4,
          opacity: 0.85,
        }).addTo(groupe);
      }

      const dernier = terminaux[id];
      const coord: [number, number] | undefined = dernier
        ? [dernier.lat, dernier.lon]
        : pts[pts.length - 1];

      if (coord) {
        const dedans = dernier?.dedans !== false;
        const marqueur = L.circleMarker(coord, {
          radius: 9,
          color: "#ffffff",
          weight: 3,
          fillColor: dedans ? "#2563eb" : "#e11d48",
          fillOpacity: 1,
        }).addTo(groupe);

        const vitesseTxt =
          dernier?.speed !== null && dernier?.speed !== undefined
            ? `${dernier.speed.toFixed(1)} km/h`
            : "0 km/h";
        const heureTxt = dernier ? formaterHeure(dernier.ts) : "—";
        const etatTxt =
          dernier?.dedans === false
            ? '<span style="color:#e11d48;font-weight:600">Hors périmètre</span>'
            : '<span style="color:#059669;font-weight:600">Dans le périmètre</span>';

        marqueur.bindPopup(
          `<div style="min-width:170px;font-size:13px;line-height:1.5">` +
            `<strong style="font-size:14px">${id}</strong><br>` +
            `Heure : ${heureTxt}<br>` +
            `Vitesse : ${vitesseTxt}<br>` +
            `Précision : ${dernier ? `±${Math.round(dernier.accuracy)} m` : "—"}<br>` +
            `${etatTxt}` +
            `</div>`
        );
        marqueur.bindTooltip(`${id} · ${vitesseTxt}`, { direction: "top" });
      }
    });
  }, [traces, terminaux, selectedDevice]);

  return (
    <div
      ref={conteneurRef}
      className="h-[460px] lg:h-[580px] w-full rounded-3xl overflow-hidden border border-slate-200/80 shadow-sm z-0"
    />
  );
}
