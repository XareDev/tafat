import { bearingDeg, haversineM } from "./geo";
import type { GeoPoint, Ignition } from "./types";

/**
 * Bearing resection ("triangulation").
 *
 * A witness stands at O and says the fire is at T. That is one bearing line.
 * Two or more non-collinear witnesses give an over-determined system; we solve
 * it by least squares and report how well the geometry actually constrains the
 * answer. Three witnesses spread around the fire give tens of metres; three
 * witnesses in a row give hundreds — and the UI says so.
 *
 * Why not "wind rays"? Because rays that share one wind vector are parallel and
 * never intersect. Wind is used for what it really predicts: where the front
 * goes next, not where it started.
 */

const EARTH = 6371000;
const MIN_BASELINE_M = 40; // observer and target closer than this => bearing is noise

export interface WitnessSample {
  reportId: string;
  observer: GeoPoint;
  target: GeoPoint;
}

export interface Fix {
  lat: number;
  lng: number;
  support: number;
  /** 1-sigma-ish radius in metres, from residuals + geometry */
  precisionM: number;
  residualM: number;
  spreadDeg: number;
  reportIds: string[];
}

type XY = { x: number; y: number };

function project(p: GeoPoint, ref: GeoPoint): XY {
  const latRad = (ref.lat * Math.PI) / 180;
  return {
    x: (((p.lng - ref.lng) * Math.PI) / 180) * EARTH * Math.cos(latRad),
    y: (((p.lat - ref.lat) * Math.PI) / 180) * EARTH,
  };
}

function unproject(p: XY, ref: GeoPoint): GeoPoint {
  const latRad = (ref.lat * Math.PI) / 180;
  return {
    lat: ref.lat + (p.y / EARTH) * (180 / Math.PI),
    lng: ref.lng + (p.x / (EARTH * Math.cos(latRad))) * (180 / Math.PI),
  };
}

function unit(a: XY, b: XY): XY | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.hypot(dx, dy);
  if (n < 1e-6) return null;
  return { x: dx / n, y: dy / n };
}

function solve(samples: Array<{ o: XY; d: XY }>): XY | null {
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;
  for (const s of samples) {
    // projector I - d dᵀ
    const p11 = 1 - s.d.x * s.d.x;
    const p12 = -s.d.x * s.d.y;
    const p22 = 1 - s.d.y * s.d.y;
    a11 += p11;
    a12 += p12;
    a22 += p22;
    b1 += p11 * s.o.x + p12 * s.o.y;
    b2 += p12 * s.o.x + p22 * s.o.y;
  }
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (b1 * a22 - b2 * a12) / det,
    y: (a11 * b2 - a12 * b1) / det,
  };
}

function perpendicular(x: XY, o: XY, d: XY): number {
  return Math.abs((x.x - o.x) * d.y - (x.y - o.y) * d.x);
}

/** how much the witnesses surround the fix, in degrees (0 = all on one side) */
function angularSpread(fix: XY, observers: XY[]): number {
  if (observers.length < 2) return 0;
  const coll = (p: XY) => (Math.atan2(p.y - fix.y, p.x - fix.x) * 180) / Math.PI;
  const angs = observers
    .filter((o) => Math.hypot(o.x - fix.x, o.y - fix.y) > 1)
    .map(coll)
    .sort((a, b) => a - b);
  if (angs.length < 2) return 0;

  let maxGap = 0;
  for (let i = 0; i < angs.length; i++) {
    const next = angs[(i + 1) % angs.length] + (i === angs.length - 1 ? 360 : 0);
    maxGap = Math.max(maxGap, next - angs[i]);
  }
  return 360 - maxGap; // the covered arc
}

export function triangulate(samples: WitnessSample[]): Fix | null {
  const usable = samples.filter(
    (s) =>
      Number.isFinite(s.observer.lat) &&
      Number.isFinite(s.observer.lng) &&
      haversineM(s.observer, s.target) >= MIN_BASELINE_M &&
      haversineM(s.observer, { lat: samples[0].target.lat, lng: samples[0].target.lng }) < 25_000,
  );
  if (usable.length < 2) return null;

  const ref = { lat: usable[0].target.lat, lng: usable[0].target.lng };
  const lines = usable
    .map((s) => {
      const o = project(s.observer, ref);
      const t = project(s.target, ref);
      const d = unit(o, t);
      return d ? { id: s.reportId, o, d } : null;
    })
    .filter((x): x is { id: string; o: XY; d: XY } => x !== null);

  if (lines.length < 2) return null;

  let fix = solve(lines);
  if (!fix) return null;

  // one robustification pass: drop gross outliers, resolve again
  const residuals = lines.map((l) => ({ id: l.id, r: perpendicular(fix!, l.o, l.d) }));
  const median = [...residuals.map((x) => x.r)].sort((a, b) => a - b)[Math.floor(residuals.length / 2)];
  const cutoff = Math.max(250, median * 3);
  const kept = lines.filter((l) => perpendicular(fix!, l.o, l.d) <= cutoff);
  if (kept.length >= 2 && kept.length < lines.length) {
    const refit = solve(kept);
    if (refit) fix = refit;
  }

  const used = kept.length >= 2 ? kept : lines;
  const res = used.map((l) => perpendicular(fix!, l.o, l.d));
  const rms = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / res.length);
  const spread = angularSpread(fix!, used.map((l) => l.o));

  const geometryPenalty = 45 / Math.max(0.24, Math.sin((Math.min(spread, 180) * Math.PI) / 360));
  const precisionM = Math.round(Math.max(20, Math.min(4000, rms * 1.5 + geometryPenalty)));

  const geo = unproject(fix, ref);
  return {
    lat: Math.round(geo.lat * 1e5) / 1e5,
    lng: Math.round(geo.lng * 1e5) / 1e5,
    support: used.length,
    precisionM,
    residualM: Math.round(rms),
    spreadDeg: Math.round(spread),
    reportIds: used.map((l) => l.id),
  };
}

export function toIgnition(fix: Fix): Ignition {
  return {
    id: `ign_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    lat: fix.lat,
    lng: fix.lng,
    support: fix.support,
    precisionM: fix.precisionM,
    createdAt: new Date().toISOString(),
    reportIds: fix.reportIds,
  };
}

/**
 * Where the front plausibly reaches in `hours`, given wind.
 * Pure advection at 60% of the 10 m wind speed — a planning hint, not a
 * fire-spread model (no slope, fuel or humidity structure).
 */
export function spreadCone(
  origin: GeoPoint,
  windFromDeg: number,
  windSpeedKmh: number,
  hours: number,
): { tip: GeoPoint; distanceKm: number } {
  const downwind = (windFromDeg + 180) % 360;
  const distanceKm = Math.max(0, windSpeedKmh * 0.6 * hours);
  const tip = {
    lat: origin.lat + (distanceKm * 1000 * Math.cos((downwind * Math.PI) / 180)) / EARTH / (Math.PI / 180),
    lng:
      origin.lng +
      (distanceKm * 1000 * Math.sin((downwind * Math.PI) / 180)) /
        (EARTH * Math.cos((origin.lat * Math.PI) / 180)) /
        (Math.PI / 180),
  };
  return { tip, distanceKm: Math.round(distanceKm * 10) / 10 };
}

export { bearingDeg };
