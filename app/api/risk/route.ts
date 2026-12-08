import { NextResponse } from "next/server";
import { getWeather } from "@/lib/weather";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat") ?? 36.7169);
  const lng = Number(url.searchParams.get("lng") ?? 4.0497);
  const date = url.searchParams.get("date") ?? undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "bad coordinates" }, { status: 400 });
  }

  const weather = await getWeather({ lat, lng }, date ?? undefined);
  if (!weather) {
    return NextResponse.json({ error: "weather unavailable" }, { status: 503 });
  }

  const store = await getStore();
  const recent = await store.reportsNear(lat, lng, 15_000, 6 * 60 * 60 * 1000);
  const confirmed = recent.filter((r) => r.status === "confirmed").length;

  const level =
    weather.fwi >= 80 ? "extreme" : weather.fwi >= 60 ? "high" : weather.fwi >= 40 ? "moderate" : "low";

  return NextResponse.json({
    weather,
    level,
    openIncidents: confirmed,
    note: "FWI-lite — simplified index, not the official Canadian FWI.",
  });
}
