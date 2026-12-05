"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

interface EditeurZoneProps {
  mode: "polygone" | "cercle";
  points: [number, number][];
  centre: [number, number];
  rayonM: number;
  fondSatellite: boolean;
  flyToTarget: { lat: number; lon: number; zoom?: number; tick: number } | null;
  onChangePoints: (pts: [number, number][]) => void;
  onChangeCentre: (c: [number, number]) => void;
}

function creerIconeSommet(index: number): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:#2563eb;color:#fff;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;cursor:grab">${index + 1}</div>`,
  });
}

function creerIconeMilieu(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    html: `<div style="width:16px;height:16px;border-radius:9999px;background:rgba(255,255,255,.92);color:#2563eb;border:2px solid #2563eb;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;line-height:1;cursor:pointer">+</div>`,
  });
}

function creerIconeCentre(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:#f97316;color:#fff;border:3px solid #fff;box-shadow:0 2px 10px rgba(15,23,42,.4);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;cursor:grab">●</div>`,
  });
}

export default function EditeurZone({
  mode,
  points,
  centre,
  rayonM,
  fondSatellite,
  flyToTarget,
  onChangePoints,
  onChangeCentre,
}: EditeurZoneProps) {
  const conteneurRef = useRef<HTMLDivElement | null>(null);
  const carteRef = useRef<L.Map | null>(null);
  const tuilesRef = useRef<L.TileLayer | null>(null);
  const coucheEditionRef = useRef<L.LayerGroup | null>(null);

  const propsRef = useRef({ mode, points, centre, onChangePoints, onChangeCentre });
  useEffect(() => {
    propsRef.current = { mode, points, centre, onChangePoints, onChangeCentre };
  }, [mode, points, centre, onChangePoints, onChangeCentre]);

  // Initialisation carte
  useEffect(() => {
    if (!conteneurRef.current || carteRef.current) return;

    const carte = L.map(conteneurRef.current).setView(centre, 16);
    tuilesRef.current = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      attribution: "&copy; OpenStreetMap",
    }).addTo(carte);

    coucheEditionRef.current = L.layerGroup().addTo(carte);
    carteRef.current = carte;

    carte.on("click", (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lon = Number(e.latlng.lng.toFixed(6));
      const { mode: m, points: pts, onChangePoints: setPts, onChangeCentre: setC } = propsRef.current;
      if (m === "polygone") {
        setPts([...pts, [lat, lon]]);
      } else {
        setC([lat, lon]);
      }
    });

    const t = window.setTimeout(() => carte.invalidateSize(), 60);

    return () => {
      window.clearTimeout(t);
      carte.remove();
      carteRef.current = null;
      tuilesRef.current = null;
      coucheEditionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bascule Plan / Satellite
  useEffect(() => {
    const carte = carteRef.current;
    if (!carte) return;
    if (tuilesRef.current) {
      tuilesRef.current.remove();
    }
    tuilesRef.current = fondSatellite
      ? L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          { maxZoom: 19, attribution: "&copy; Esri" }
        ).addTo(carte)
      : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 20,
          attribution: "&copy; OpenStreetMap",
        }).addTo(carte);
  }, [fondSatellite]);

  // Recentrage demandé (recherche d'adresse, GPS, chargement initial)
  useEffect(() => {
    if (!flyToTarget || !carteRef.current) return;
    carteRef.current.setView([flyToTarget.lat, flyToTarget.lon], flyToTarget.zoom ?? 16, {
      animate: true,
    });
  }, [flyToTarget]);

  // Rendu des poignées et formes
  useEffect(() => {
    const groupe = coucheEditionRef.current;
    if (!groupe) return;
    groupe.clearLayers();

    if (mode === "cercle") {
      L.circle(centre, {
        radius: rayonM,
        color: "#059669",
        weight: 3,
        fillColor: "#10b981",
        fillOpacity: 0.22,
        dashArray: "8, 5",
      }).addTo(groupe);

      const mCentre = L.marker(centre, {
        draggable: true,
        icon: creerIconeCentre(),
      }).addTo(groupe);

      mCentre.on("dragend", () => {
        const pos = mCentre.getLatLng();
        propsRef.current.onChangeCentre([
          Number(pos.lat.toFixed(6)),
          Number(pos.lng.toFixed(6)),
        ]);
      });
      return;
    }

    // Mode polygone
    if (points.length >= 3) {
      L.polygon(points, {
        color: "#059669",
        weight: 3,
        fillColor: "#10b981",
        fillOpacity: 0.22,
        dashArray: "8, 5",
      }).addTo(groupe);
    } else if (points.length === 2) {
      L.polyline(points, {
        color: "#059669",
        weight: 3,
        dashArray: "6, 4",
      }).addTo(groupe);
    }

    // Sommets déplaçables + clic droit pour supprimer
    points.forEach((pt, idx) => {
      const m = L.marker(pt, {
        draggable: true,
        icon: creerIconeSommet(idx),
      }).addTo(groupe);

      m.on("dragend", () => {
        const pos = m.getLatLng();
        const next = propsRef.current.points.map((p, i) =>
          i === idx
            ? ([Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))] as [number, number])
            : p
        );
        propsRef.current.onChangePoints(next);
      });

      m.on("contextmenu", () => {
        const next = propsRef.current.points.filter((_, i) => i !== idx);
        propsRef.current.onChangePoints(next);
      });
    });

    // Points médians pour insérer un sommet avec précision entre deux arêtes
    if (points.length >= 3) {
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const mid: [number, number] = [
          Number(((a[0] + b[0]) / 2).toFixed(6)),
          Number(((a[1] + b[1]) / 2).toFixed(6)),
        ];
        const mMid = L.marker(mid, { icon: creerIconeMilieu() }).addTo(groupe);
        mMid.on("click", (ev) => {
          L.DomEvent.stopPropagation(ev);
          const next = [...propsRef.current.points];
          next.splice(i + 1, 0, mid);
          propsRef.current.onChangePoints(next);
        });
      }
    }
  }, [mode, points, centre, rayonM]);

  return (
    <div
      ref={conteneurRef}
      className="h-[460px] lg:h-[580px] w-full rounded-3xl overflow-hidden border border-slate-200/80 shadow-sm z-0 cursor-crosshair"
    />
  );
}
