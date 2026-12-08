import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { getWeather } from "@/lib/weather";
import type { NodeVerdict, VerdictLevel } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LEVELS: VerdictLevel[] = ["calm", "watch", "alert", "evac"];
const bump = (l: VerdictLevel, n = 1): VerdictLevel =>
  LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(l) + n)];

/**
 * ESP32 ingress. The node has no GPS in the kit, so the site coordinates are
 * configured per deployment (query param, default = Tizi Ouzou demo slope).
 */
export async function POST(req: Request) {
  const secret = process.env.NODE_SHARED_SECRET;
  if (secret && req.headers.get("x-node-secret") !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { nodeId?: string; smoke?: number; tempC?: number; rh?: number; lux?: number; lat?: number; lng?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  const lat = Number(body.lat ?? 36.7169);
  const lng = Number(body.lng ?? 4.0497);
  const smoke = Number(body.smoke ?? 0);
  const store = await getStore();
  const weather = await getWeather({ lat, lng });

  const confirmed = (await store.reportsNear(lat, lng, 8000, 90 * 60 * 1000)).filter(
    (r) => r.status === "confirmed",
  );

  let level: VerdictLevel = "calm";
  if (smoke > 400) level = "watch";
  if (smoke > 650) level = "alert";
  if (smoke > 850) level = "evac";
  if (confirmed.length > 0) level = bump(level, 1);
  if (weather && weather.fwi > 75 && smoke > 300) level = bump(level, 1);

  const verdict: NodeVerdict = {
    level,
    titleFr: level === "calm" ? "Veille" : level === "watch" ? "Fumée détectée" : level === "alert" ? "Départ de feu probable" : "Évacuation",
    titleAr: level === "calm" ? "مراقبة" : level === "watch" ? "دخان مكتشف" : level === "alert" ? "حريق محتمل" : "إخلاء",
    messageFr:
      level === "calm"
        ? "Aucune anomalie. Le nœud continue de veiller."
        : level === "watch"
          ? "Fumée détectée. Vérification en cours, ne déclenchez pas la sirène."
          : level === "alert"
            ? "Départ de feu probable. Sirène locale activée, Protection civile notifiée."
            : "Évacuation immédiate. Vent fort, propagation rapide.",
    messageAr:
      level === "calm"
        ? "لا يوجد أي خلل. العقدة تواصل المراقبة."
        : level === "watch"
          ? "تم اكتشاف دخان. التحقق جار، لا تشغّلوا صفارة الإنذار."
          : level === "alert"
            ? "حريق محتمل. تم تشغيل الصفارة وإشعار الحماية المدنية."
            : "إخلاء فوري. رياح قوية وانتشار سريع.",
    updatedAt: new Date().toISOString(),
  };

  return NextResponse.json({
    ...verdict,
    inputs: { smoke, tempC: body.tempC ?? null, rh: body.rh ?? null, lux: body.lux ?? null },
    context: {
      fwi: weather?.fwi ?? null,
      windFromDeg: weather?.windFromDeg ?? null,
      windSpeedKmh: weather?.windSpeedKmh ?? null,
      confirmedNearby: confirmed.length,
    },
  });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    hint: "POST {nodeId, smoke, tempC, rh, lux} with x-node-secret header",
  });
}
