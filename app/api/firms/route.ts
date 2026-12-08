import { NextResponse } from "next/server";
import type { FirmsDetection } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as typeof globalThis & {
  __tafatFirms?: Map<string, { at: number; value: FirmsDetection[] }>;
};
const cache: Map<string, { at: number; value: FirmsDetection[] }> = (g.__tafatFirms ??= new Map());

const TTL = 5 * 60 * 1000;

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
    const iso = date
      ? `${date}T${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:00Z`
      : new Date().toISOString();
    out.push({
      lat,
      lng,
      confidence: (c[iConf] ?? "").trim() || "n/a",
      frp: Number(c[iFrp] ?? 0) || 0,
      acquiredAt: iso,
      satellite: (c[iSat] ?? "").trim() || "VIIRS",
    });
  }
  return out;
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
    return NextResponse.json({ configured: true, detections: hit.value, cached: true });
  }

  const bbox = `${w},${s},${e},${n}`;
  const api = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/VIIRS_SNPP_NRT/${bbox}/${days}`;

  try {
    const res = await fetch(api, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`firms ${res.status}`);
    const detections = parseCsv(await res.text());
    cache.set(cacheKey, { at: Date.now(), value: detections });
    return NextResponse.json({
      configured: true,
      detections,
      note: "VIIRS 375 m, near-real-time (typically < 3 h after overpass).",
    });
  } catch (err) {
    console.warn("[tafat] FIRMS fetch failed:", err);
    return NextResponse.json(
      { configured: true, detections: [], error: "FIRMS unavailable" },
      { status: 200 },
    );
  }
}
