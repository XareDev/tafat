import { NextResponse } from "next/server";
import type { FirmsDetection } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as typeof globalThis & {
  __tafatFirms?: Map<string, { at: number; value: FirmsDetection[]; source: string; total: number }>;
};
const cache: Map<string, { at: number; value: FirmsDetection[]; source: string; total: number }> =
  (g.__tafatFirms ??= new Map());

const TTL = 5 * 60 * 1000;
const MAX_POINTS = 1200;

/**
 * The SNPP feed can go quiet without warning (it did during testing: valid key,
 * zero rows globally, while NOAA-20 returned 18k). Query the three VIIRS
 * platforms and keep whichever actually has data. Falling back silently beats
 * showing "no fire" because NASA's first satellite is late.
 */
const SOURCES = ["VIIRS_SNPP_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"] as const;

function parseCsv(csv: string): FirmsDetection[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);

  const iLat = idx("latitude");
  const iLng = idx("longitude");
  const iConf = idx("confidence");
  const iFrp = idx("frp");
  const iDate = idx("acq_date");
  const iTime = idx("acq_time");
  const iSat = idx("satellite");
  if (iLat < 0 || iLng < 0) return [];

  const out: FirmsDetection[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(",");
    const lat = Number(c[iLat]);
    const lng = Number(c[iLng]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const date = (c[iDate] ?? "").trim();
    const rawTime = (c[iTime] ?? "").trim().padStart(4, "0");
    out.push({
      lat,
      lng,
      confidence: (c[iConf] ?? "").trim() || "n/a",
      frp: Number(c[iFrp] ?? 0) || 0,
      acquiredAt: date ? `${date}T${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:00Z` : new Date().toISOString(),
      satellite: (c[iSat] ?? "").trim() || "VIIRS",
    });
  }
  return out;
}

async function query(source: string, key: string, bbox: string, days: number) {
  const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/${source}/${bbox}/${days}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${source} ${res.status}`);
  return parseCsv(await res.text());
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const w = Number(url.searchParams.get("w") ?? 3.5);
  const s = Number(url.searchParams.get("s") ?? 36.4);
  const e = Number(url.searchParams.get("e") ?? 4.6);
  const n = Number(url.searchParams.get("n") ?? 36.9);
  const days = Math.min(5, Math.max(1, Number(url.searchParams.get("days") ?? 1)));

  const key = process.env.FIRMS_MAP_KEY;
  if (!key) {
    return NextResponse.json({
      configured: false,
      detections: [],
      note: "FIRMS_MAP_KEY missing. Satellite confirmation is disabled, not simulated.",
    });
  }

  const cacheKey = `${w},${s},${e},${n},${days}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json({
      configured: true,
      source: hit.source,
      total: hit.total,
      detections: hit.value,
      cached: true,
    });
  }

  const bbox = `${w},${s},${e},${n}`;
  const settled = await Promise.allSettled(SOURCES.map((src) => query(src, key, bbox, days)));

  let best: { source: string; rows: FirmsDetection[] } | null = null;
  for (let i = 0; i < settled.length; i++) {
    const r = settled[i];
    if (r.status === "fulfilled" && r.value.length > (best?.rows.length ?? 0)) {
      best = { source: SOURCES[i], rows: r.value };
    }
  }

  if (!best) {
    const reason = settled.map((r) => (r.status === "rejected" ? String(r.reason) : "0 rows")).join("; ");
    return NextResponse.json({ configured: true, source: null, total: 0, detections: [], note: reason });
  }

  const trimmed = best.rows
    .sort((a, b) => Date.parse(b.acquiredAt) - Date.parse(a.acquiredAt))
    .slice(0, MAX_POINTS);

  cache.set(cacheKey, { at: Date.now(), value: trimmed, source: best.source, total: best.rows.length });

  return NextResponse.json({
    configured: true,
    source: best.source,
    total: best.rows.length,
    detections: trimmed,
    note: "VIIRS 375 m, near-real-time — typically < 3 h after overpass. A late witness, not an early alarm.",
  });
}
