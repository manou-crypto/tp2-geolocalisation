import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GeoTrack — Suivi GPS & Périmètre",
    short_name: "GeoTrack",
    description: "Application de suivi de position en temps réel et contrôle de périmètre.",
    start_url: "/",
    display: "standalone",
    background_color: "#F1F5F9",
    theme_color: "#2563EB",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
