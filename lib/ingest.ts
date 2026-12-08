import { haversineM, isInsideAlgeria, nearestWilaya } from "./geo";
import { explain } from "./i18n";
import { publish } from "./bus";
import { toIgnition, triangulate, type WitnessSample } from "./plume";
import { scoreReport } from "./scoring";
import { getStore } from "./store";
import { recordReportFiled } from "./users";
import { getWeather } from "./weather";
import type { Ignition, Report, ReportInput, WeatherSnapshot } from "./types";

export class IngestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function clean(input: unknown): ReportInput {
  if (!input || typeof input !== "object") throw new IngestError("Corps JSON invalide");
  const i = input as Record<string, unknown>;

  const anonId = String(i.anonId ?? "").trim();
  if (anonId.length < 6 || anonId.length > 80) throw new IngestError("anonId invalide");

  const lat = Number(i.lat);
  const lng = Number(i.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new IngestError("Coordonnées invalides");
  if (!isInsideAlgeria({ lat, lng })) throw new IngestError("Point hors du territoire couvert", 422);

  const kind = ["smoke", "flame", "smell", "other"].includes(String(i.kind))
    ? (i.kind as ReportInput["kind"])
    : "other";

  const media = i.media as ReportInput["media"] | undefined;
  if (media?.frameDataUrl && String(media.frameDataUrl).length > 90_000) {
    throw new IngestError("Preuve visuelle trop volumineuse", 413);
  }

  return {
    anonId,
    lat,
    lng,
    kind,
    accuracyM: Number.isFinite(Number(i.accuracyM)) ? Number(i.accuracyM) : 500,
    deviceLat: Number.isFinite(Number(i.deviceLat)) ? Number(i.deviceLat) : undefined,
    deviceLng: Number.isFinite(Number(i.deviceLng)) ? Number(i.deviceLng) : undefined,
    text: String(i.text ?? "").slice(0, 500),
    media: media
      ? {
          hasVideo: Boolean(media.hasVideo),
          videoHash: media.videoHash ? String(media.videoHash).slice(0, 128) : undefined,
          durationS: Number.isFinite(Number(media.durationS)) ? Number(media.durationS) : undefined,
          frameDataUrl: media.frameDataUrl ? String(media.frameDataUrl) : undefined,
        }
      : undefined,
  };
}

export interface IngestResult {
  report: Report;
  explanationFr: string;
  explanationAr: string;
}

export async function ingestReport(
  raw: unknown,
  opts?: { weather?: WeatherSnapshot; actor?: { userId: string; trust: number } },
): Promise<IngestResult> {
  const input = clean(raw);
  // the session wins over whatever the client claims as its identity
  if (opts?.actor) input.anonId = opts.actor.userId;
  const store = await getStore();
  const point = { lat: input.lat, lng: input.lng };
  const region = nearestWilaya(point);
  const weather = opts?.weather ?? (await getWeather(point));

  const nearby = await store.reportsNear(input.lat, input.lng, 1000, 15 * 60 * 1000);
  const others = nearby.filter((r) => r.anonId !== input.anonId);
  const hashes = new Set<string>();
  for (const r of others) if (r.media?.videoHash) hashes.add(r.media.videoHash);
  if (input.media?.videoHash) hashes.add(input.media.videoHash);

  const textKey = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const myText = textKey(input.text ?? "");
  const sameTextOthers = myText
    ? others.filter((r) => textKey(r.text ?? "") === myText).length
    : 0;
  // corroboration must be *diverse*: a bot farm posting one sentence counts once
  const distinctTexts = new Set(
    others.map((r) => textKey(r.text ?? "")).filter((t) => t.length > 0),
  ).size;

  const hashReused = input.media?.videoHash
    ? (await store.findByVideoHash(input.media.videoHash)) !== null
    : false;

  const reportsLastHour = await store.countByAnon(input.anonId, 60 * 60 * 1000);

  const deviceDistanceM =
    input.deviceLat != null && input.deviceLng != null
      ? Math.round(
          haversineM(
            { lat: input.deviceLat, lng: input.deviceLng },
            { lat: input.lat, lng: input.lng },
          ),
        )
      : null;

  const scored = scoreReport({
    weather,
    nearbyOthers: distinctTexts,
    distinctHashes: hashes.size,
    hashReused,
    sameTextOthers,
    reportsLastHour,
    regionKnown: region !== null,
    deviceDistanceM,
    accuracyM: input.accuracyM ?? 500,
    localHour: new Date().getHours(),
    hasVideo: Boolean(input.media?.hasVideo),
    text: input.text ?? "",
    kind: input.kind,
    accountTrust: opts?.actor?.trust ?? 0,
  });

  const report: Report = {
    ...input,
    userId: opts?.actor?.userId,
    id: `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    status: scored.status,
    score: scored.score,
    features: scored.features,
    region,
    deviceDistanceM,
    weather,
    notes: scored.notes,
    media: input.media ? { ...input.media, reused: hashReused } : undefined,
  };

  await store.addReport(report);
  publish({ type: "report", data: report });

  if (opts?.actor) {
    await recordReportFiled(opts.actor.userId).catch(() => undefined);
  }

  // --- recompute the probable fix from independent bearings ---
  if ((report.kind === "smoke" || report.kind === "flame") && report.status !== "rejected") {
    try {
      const plumeReports = await store.reportsNear(input.lat, input.lng, 20_000, 3 * 60 * 60 * 1000);
      const samples: WitnessSample[] = plumeReports
        .filter((r) => (r.kind === "smoke" || r.kind === "flame") && r.status !== "rejected")
        .filter((r) => r.deviceLat != null && r.deviceLng != null)
        .map((r) => ({
          reportId: r.id,
          observer: { lat: r.deviceLat as number, lng: r.deviceLng as number },
          target: { lat: r.lat, lng: r.lng },
        }));
      const fix = triangulate(samples);
      if (fix) {
        const existing = await store.listIgnitions(30);
        const near = existing.find(
          (e) =>
            haversineM({ lat: e.lat, lng: e.lng }, { lat: fix.lat, lng: fix.lng }) <
              Math.max(700, fix.precisionM) &&
            Date.now() - Date.parse(e.createdAt) < 60 * 60 * 1000,
        );

        if (near) {
          if (fix.support >= near.support) {
            const updated = await store.updateIgnition(near.id, {
              lat: fix.lat,
              lng: fix.lng,
              support: fix.support,
              precisionM: fix.precisionM,
              reportIds: fix.reportIds,
            });
            if (updated) publish({ type: "ignition", data: updated });
          }
        } else {
          const ign: Ignition = toIgnition(fix);
          await store.addIgnition(ign);
          publish({ type: "ignition", data: ign });
        }
      }
    } catch (err) {
      console.warn("[tafat] triangulation skipped:", err);
    }
  }

  return {
    report,
    explanationFr: explain(report, "fr"),
    explanationAr: explain(report, "ar"),
  };
}
