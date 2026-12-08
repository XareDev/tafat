import type { GeoPoint, WeatherSnapshot } from "./types";

/**
 * Open-Meteo: free, no API key, non-commercial tier.
 * - forecast: https://open-meteo.com/en/pricing
 * - archive:  https://archive-api.open-meteo.com/v1/archive
 */
const FORECAST = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE = "https://archive-api.open-meteo.com/v1/archive";

type CacheEntry = { at: number; value: WeatherSnapshot | null };
const g = globalThis as typeof globalThis & { __tafatWx?: Map<string, CacheEntry> };
const cache: Map<string, CacheEntry> = (g.__tafatWx ??= new Map());

const TTL_MS = 10 * 60 * 1000;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * Simplified fire-weather index, 0..100.
 * Dry + hot + windy = high. Rain in the last 24h knocks it down.
 * NOT the official Canadian FWI — always label it "FWI-lite".
 */
export function fwiLite(tempC: number, rh: number, windKmh: number, rain24h: number): number {
  const dry = clamp01((55 - rh) / 45) * 0.45;
  const heat = clamp01((tempC - 14) / 26) * 0.35;
  const wind = clamp01(windKmh / 45) * 0.2;
  let score = (dry + heat + wind) * 100;
  if (rain24h > 5) score *= 0.35;
  else if (rain24h > 1) score *= 0.65;
  else if (rain24h > 0.2) score *= 0.85;
  return Math.round(score);
}

interface HourlyPack {
  time?: string[];
  precipitation?: number[];
  temperature_2m?: number[];
  relative_humidity_2m?: number[];
  wind_speed_10m?: number[];
  wind_direction_10m?: number[];
}

function build(
  tempC: number,
  rh: number,
  windSpeedKmh: number,
  windFromDeg: number,
  rain24h: number,
  source: string,
): WeatherSnapshot {
  return {
    tempC: Math.round(tempC * 10) / 10,
    rh: Math.round(rh),
    windSpeedKmh: Math.round(windSpeedKmh),
    windFromDeg: Math.round(windFromDeg),
    rain24hMm: Math.round(rain24h * 10) / 10,
    fwi: fwiLite(tempC, rh, windSpeedKmh, rain24h),
    source,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * @param atDate optional YYYY-MM-DD — reads the historical archive instead of
 * the live forecast. Used by the replay demo so a December hackathon can show
 * real July conditions instead of pretending it is 40 °C outside.
 */
export async function getWeather(p: GeoPoint, atDate?: string): Promise<WeatherSnapshot | null> {
  const key = `${p.lat.toFixed(2)},${p.lng.toFixed(2)}|${atDate ?? "now"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const common = `latitude=${p.lat}&longitude=${p.lng}`;

  try {
    if (atDate && /^\d{4}-\d{2}-\d{2}$/.test(atDate)) {
      const url =
        `${ARCHIVE}?${common}&start_date=${atDate}&end_date=${atDate}` +
        `&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation&timezone=UTC`;
      const json = (await requestJson(url)) as { hourly?: HourlyPack };
      const h = json.hourly;
      if (!h?.time?.length) throw new Error("archive empty");
      const i = Math.min(h.time.length - 1, 14);
      const rain = (h.precipitation ?? []).reduce((s, v) => s + (v ?? 0), 0);
      const value = build(
        h.temperature_2m?.[i] ?? 30,
        h.relative_humidity_2m?.[i] ?? 30,
        h.wind_speed_10m?.[i] ?? 10,
        h.wind_direction_10m?.[i] ?? 270,
        rain,
        `open-meteo-archive:${atDate}`,
      );
      cache.set(key, { at: Date.now(), value });
      return value;
    }

    const url =
      `${FORECAST}?${common}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m` +
      `&hourly=precipitation&past_days=1&forecast_days=1&timezone=UTC`;
    const json = (await requestJson(url)) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        wind_direction_10m?: number;
      };
      hourly?: { time?: string[]; precipitation?: number[] };
    };

    let rain24h = 0;
    const times = json.hourly?.time ?? [];
    const prec = json.hourly?.precipitation ?? [];
    const now = Date.now();
    for (let i = 0; i < times.length; i++) {
      const t = Date.parse(`${times[i]}Z`);
      if (Number.isFinite(t) && t <= now && now - t <= 24 * 3600 * 1000) rain24h += prec[i] ?? 0;
    }

    const value = build(
      json.current?.temperature_2m ?? 25,
      json.current?.relative_humidity_2m ?? 40,
      json.current?.wind_speed_10m ?? 10,
      json.current?.wind_direction_10m ?? 270,
      rain24h,
      "open-meteo",
    );
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    cache.set(key, { at: Date.now(), value: null });
    return null;
  }
}

async function requestJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`open-meteo ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
