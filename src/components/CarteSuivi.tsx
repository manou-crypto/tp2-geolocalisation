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
  const polygoneRef = useRef<L.Polygon | null>(null);
  const calquesTerminauxRef = useRef<L.LayerGroup | null>(null);
  const marqueursRef = useRef<Record<string, L.CircleMarker>>({});
  const polylinesRef = useRef<Record<string, L.Polyline>>({});
  const centrePrecedentRef = useRef<string>("");

  // Initialisation unique de la carte Leaflet
  useEffect(() => {
    if (!conteneurRef.current || carteRef.current) return;

    const carte = L.map(conteneurRef.current).setView(zone.centre, 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; contributeurs OpenStreetMap",
    }).addTo(carte);

    calquesTerminauxRef.current = L.layerGroup().addTo(carte);
    carteRef.current = carte;

    const timerTaille = window.setTimeout(() => {
      carte.invalidateSize();
    }, 50);

    return () => {
      window.clearTimeout(timerTaille);
      carte.remove();
      carteRef.current = null;
      polygoneRef.current = null;
      calquesTerminauxRef.current = null;
      marqueursRef.current = {};
      polylinesRef.current = {};
      centrePrecedentRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mise à jour du polygone d'enceinte
  useEffect(() => {
    const carte = carteRef.current;
    if (!carte) return;

    if (polygoneRef.current) {
      polygoneRef.current.remove();
    }

    polygoneRef.current = L.polygon(zone.polygone, {
      color: "#047857",
      weight: 3,
      fillColor: "#10b981",
      fillOpacity: 0.2,
      dashArray: "8, 5",
    })
      .addTo(carte)
      .bindTooltip(`Enceinte : ${zone.nom}`, { sticky: true });

    const cleCentre = `${zone.centre[0]},${zone.centre[1]}|${zone.polygone.length}`;
    if (centrePrecedentRef.current !== cleCentre) {
      centrePrecedentRef.current = cleCentre;
      carte.fitBounds(polygoneRef.current.getBounds(), { padding: [35, 35] });
    }
  }, [zone]);

  // Recentrage manuel à la demande
  useEffect(() => {
    if (recenterTick <= 0) return;
    const carte = carteRef.current;
    const polygone = polygoneRef.current;
    if (carte && polygone) {
      carte.fitBounds(polygone.getBounds(), { padding: [35, 35] });
    }
  }, [recenterTick]);

  // Mise à jour des traces et marqueurs en temps réel
  useEffect(() => {
    const carte = carteRef.current;
    const groupe = calquesTerminauxRef.current;
    if (!carte || !groupe) return;

    groupe.clearLayers();
    marqueursRef.current = {};
    polylinesRef.current = {};

    const ids = new Set([...Object.keys(traces), ...Object.keys(terminaux)]);
    ids.forEach((id) => {
      if (selectedDevice !== "TOUS" && id !== selectedDevice) return;

      const pts = traces[id] || [];
      if (pts.length > 0) {
        const ligne = L.polyline(pts, {
          color: "#2563eb",
          weight: 4,
          opacity: 0.85,
        }).addTo(groupe);
        polylinesRef.current[id] = ligne;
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
          weight: 2.5,
          fillColor: dedans ? "#2563eb" : "#dc2626",
          fillOpacity: 1,
        }).addTo(groupe);

        const vitesseTxt =
          dernier?.speed !== null && dernier?.speed !== undefined
            ? `${dernier.speed.toFixed(1)} km/h`
            : "0,0 km/h";
        const heureTxt = dernier ? formaterHeure(dernier.ts) : "—";
        const etatTxt =
          dernier?.dedans === false
            ? '<span style="color:#dc2626;font-weight:600">Hors enceinte</span>'
            : '<span style="color:#059669;font-weight:600">Dans l\'enceinte</span>';

        marqueur.bindPopup(
          `<div style="min-width:165px;font-size:13px">` +
            `<strong>${id}</strong><br>` +
            `Heure : ${heureTxt}<br>` +
            `Vitesse : ${vitesseTxt}<br>` +
            `Précision : ${dernier ? `${dernier.accuracy.toFixed(1)} m` : "—"}<br>` +
            `Zone : ${etatTxt}` +
            `</div>`
        );
        marqueur.bindTooltip(`${id} · ${vitesseTxt}`, { direction: "top" });
        marqueursRef.current[id] = marqueur;
      }
    });
  }, [traces, terminaux, selectedDevice]);

  return <div ref={conteneurRef} className="h-[540px] w-full rounded-xl border border-slate-200 z-0" />;
}
