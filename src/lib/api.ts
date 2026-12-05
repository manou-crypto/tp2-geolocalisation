import { useSyncExternalStore } from "react";

export interface PositionPayload {
  device_id: string;
  ts: string;
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
}

export interface ZoneGeofence {
  nom: string;
  type: "polygone" | "cercle";
  centre: [number, number];
  polygone: [number, number][];
  rayon_m?: number | null;
  surface_m2?: number;
  updated_at?: string | null;
}

export interface DeviceSummary {
  device_id: string;
  ts: string;
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
  dedans: boolean | null;
}

export interface GeoJSONFeatureLineString {
  type: "Feature";
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  properties: {
    device_id: string;
    date: string;
    count: number;
    derniere_position: DeviceSummary | null;
  };
}

export interface AlerteEvent {
  id?: number;
  device_id: string;
  ts: string;
  evenement: "ENTREE" | "SORTIE";
  zone_nom: string;
  lat: number;
  lon: number;
}

export interface JournalEntry {
  id: number;
  ts: string;
  niveau: "info" | "warn" | "alerte" | string;
  categorie: string;
  message: string;
  device_id: string | null;
}

export interface ResumeJour {
  date: string;
  terminaux: number;
  positions: number;
  alertes: number;
  clients_ws: number;
  zone: ZoneGeofence;
}

export interface WsMessagePosition {
  type: "position";
  id: number;
  device_id: string;
  ts: string;
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
  dedans: boolean;
  dedans_brut: boolean;
}

export interface WsMessageAlerte {
  type: "alerte";
  evenement: "ENTREE" | "SORTIE";
  device_id: string;
  zone_nom: string;
  ts: string;
  lat: number;
  lon: number;
}

export interface WsMessageGeofence {
  type: "geofence";
  zone: ZoneGeofence;
}

export interface WsMessageJournal extends JournalEntry {
  type: "journal";
}

export interface WsMessageReset {
  type: "reset";
}

export type WsMessage =
  | WsMessagePosition
  | WsMessageAlerte
  | WsMessageGeofence
  | WsMessageJournal
  | WsMessageReset;

const STORAGE_KEY_API = "geotrack_api_url";
const LEGACY_STORAGE_KEY_API = "tp2_api_url";
const API_EVENT = "geotrack-api-changed";

export function getDefaultApiUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
}

export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    const custom =
      window.localStorage.getItem(STORAGE_KEY_API) ||
      window.localStorage.getItem(LEGACY_STORAGE_KEY_API);
    if (custom && custom.trim()) {
      return custom.trim().replace(/\/+$/, "");
    }
  }
  return getDefaultApiUrl();
}

export function setCustomApiUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    if (cleaned) {
      window.localStorage.setItem(STORAGE_KEY_API, cleaned);
    } else {
      window.localStorage.removeItem(STORAGE_KEY_API);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY_API);
    }
    window.dispatchEvent(new Event(API_EVENT));
  }
  return cleaned || getDefaultApiUrl();
}

function subscribeApiUrl(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener(API_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(API_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useApiUrl(): string {
  return useSyncExternalStore(subscribeApiUrl, getApiUrl, getDefaultApiUrl);
}

export function getWsUrl(apiUrl?: string): string {
  const explicitWs = process.env.NEXT_PUBLIC_WS_URL;
  if (explicitWs && (!apiUrl || apiUrl === getDefaultApiUrl())) {
    return `${explicitWs.replace(/\/+$/, "")}/ws/suivi`;
  }
  const base = (apiUrl || getApiUrl()).replace(/\/+$/, "");
  const wsBase = base.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
  return `${wsBase}/ws/suivi`;
}

export function formaterSurface(m2?: number): string {
  if (!m2 || m2 <= 0) return "—";
  if (m2 >= 10_000) {
    return `${(m2 / 10_000).toFixed(2)} ha`;
  }
  return `${Math.round(m2).toLocaleString("fr-FR")} m²`;
}
