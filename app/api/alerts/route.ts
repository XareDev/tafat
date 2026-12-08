import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { haversineM } from "@/lib/geo";
import type { AlertHit } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const radius = Math.min(80_000, Math.max(1000, Number(url.searchParams.get("r") ?? 25_000)));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "bad coordinates" }, { status: 400 });
  }

  const store = await getStore();
  const rows = await store.reportsNear(lat, lng, radius, 12 * 60 * 60 * 1000);
  const alerts: AlertHit[] = rows
    .filter((r) => r.status === "confirmed")
    .map((r) => ({
      id: r.id,
      lat: r.lat,
      lng: r.lng,
      level: "alert" as const,
      distanceKm: Math.round((haversineM({ lat, lng }, { lat: r.lat, lng: r.lng }) / 1000) * 10) / 10,
      createdAt: r.createdAt,
      regionName: r.region?.name,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return NextResponse.json({
    alerts,
    radiusKm: Math.round(radius / 100) / 10,
    checkedAt: new Date().toISOString(),
  });
}
