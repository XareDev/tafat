import { NextResponse } from "next/server";
import { ingestReport } from "@/lib/ingest";
import { destination } from "@/lib/geo";
import { getStore } from "@/lib/store";
import { getWeather } from "@/lib/weather";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Real summer conditions, so a December demo is not "fire in the rain". */
const REPLAY_DATE = "2025-07-24";

const rnd = () => Math.random().toString(36).slice(2, 10);

async function runBotAttack(lat: number, lng: number) {
  const text = "FEU FORET VITE PARTAGEZ🔥🔥";
  const ids: string[] = [];
  // 16 accounts, one sentence, no proof, phone parked 4 km away
  for (let i = 0; i < 16; i++) {
    const p = destination({ lat, lng }, Math.random() * 360, 300 + Math.random() * 1200);
    const res = await ingestReport({
      anonId: `bot_${rnd()}`,
      lat: p.lat,
      lng: p.lng,
      accuracyM: 1800,
      deviceLat: lat + 0.04,
      deviceLng: lng + 0.04,
      kind: "smoke",
      text,
      media: { hasVideo: false },
    });
    ids.push(res.report.id);
  }
  return ids;
}

/**
 * Three witnesses placed AROUND the fire (bearings 40°/155°/275°), each with a
 * slightly different estimate of the fire point. Bearings are non-collinear, so
 * the resection is well conditioned and the precision radius comes out small —
 * honestly, from the residuals, not hard-coded.
 */
async function runReplay(lat: number, lng: number) {
  const fire = { lat, lng };
  const weather = (await getWeather(fire, REPLAY_DATE)) ?? undefined;

  const setup = [
    { bearing: 40, dist: 1100, pinOffset: -40, text: "Épaisse fumée grise au-dessus de la crête, ça monte vite vers le village." },
    { bearing: 155, dist: 1400, pinOffset: 55, text: "Je vois de la fumée derrière la forêt, côté nord du col, elle grossit." },
    { bearing: 275, dist: 900, pinOffset: 0, text: "Fumée dense visible depuis la route, le vent la pousse vers l'est." },
  ];

  const ids: string[] = [];
  for (let i = 0; i < setup.length; i++) {
    const s = setup[i];
    const observer = destination(fire, s.bearing, s.dist);
    const pin = destination(fire, (s.bearing + 90) % 360, s.pinOffset);
    const res = await ingestReport(
      {
        anonId: `witness_${i}_${rnd()}`,
        lat: pin.lat,
        lng: pin.lng,
        accuracyM: 8,
        deviceLat: observer.lat,
        deviceLng: observer.lng,
        kind: "smoke",
        text: s.text,
        media: { hasVideo: true, videoHash: `demo_${i}_${Date.now()}`, durationS: 6 },
      },
      { weather },
    );
    ids.push(res.report.id);
  }

  // contrast: an unrelated weak report that should be rejected
  const weak = destination(fire, 200, 9000);
  const weakRes = await ingestReport(
    {
      anonId: `weak_${rnd()}`,
      lat: weak.lat,
      lng: weak.lng,
      accuracyM: 2400,
      deviceLat: fire.lat + 0.09,
      deviceLng: fire.lng + 0.09,
      kind: "smell",
      text: "ça sent peut-être le brûlé",
      media: { hasVideo: false },
    },
    { weather },
  );
  ids.push(weakRes.report.id);

  return { ids, weather };
}

export async function POST(req: Request) {
  let body: { mode?: string; lat?: number; lng?: number };
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const lat = Number(body.lat ?? 36.68);
  const lng = Number(body.lng ?? 4.12);
  const mode = body.mode === "bot" ? "bot" : "replay";

  const store = await getStore();
  const before = (await store.listIgnitions(5)).length;

  const result =
    mode === "bot" ? await runBotAttack(lat, lng) : await runReplay(lat, lng);

  const after = await store.listIgnitions(5);

  return NextResponse.json({
    mode,
    created: Array.isArray(result) ? result.length : result.ids.length,
    ids: Array.isArray(result) ? result : result.ids,
    ignitions: after.length,
    newIgnition: after.length > before ? after[0] : after[0] ?? null,
    replayDate: Array.isArray(result) ? null : REPLAY_DATE,
    weather: Array.isArray(result) ? null : result.weather,
  });
}
