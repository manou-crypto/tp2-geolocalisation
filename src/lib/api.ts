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
  centre: [number, number];
  polygone: [number, number][];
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

export interface WsMessageGeofence extends ZoneGeofence {
  type: "geofence";
}

export type WsMessage = WsMessagePosition | WsMessageAlerte | WsMessageGeofence;

const STORAGE_KEY_API = "tp2_api_url";
const API_EVENT = "tp2-api-changed";

export function getDefaultApiUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
}

export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    const custom = window.localStorage.getItem(STORAGE_KEY_API);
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
