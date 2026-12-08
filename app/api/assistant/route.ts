import { NextResponse } from "next/server";
import { explain } from "@/lib/i18n";
import { getStore } from "@/lib/store";
import type { Lang } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Bilingual verdict explanation. Deterministic and offline-safe by design;
 * an LLM can be layered on top later without changing this contract.
 */
export async function POST(req: Request) {
  let body: { reportId?: string; lang?: Lang };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  const store = await getStore();
  const report = body.reportId ? await store.getReport(body.reportId) : null;
  if (!report) return NextResponse.json({ error: "report not found" }, { status: 404 });

  const lang: Lang = body.lang === "ar" ? "ar" : "fr";
  const actions =
    report.status === "confirmed"
      ? lang === "ar"
        ? ["أبلغوا الحماية المدنية على 14 أو 1021", "أخلوا المنازل القريبة", "لا تعودوا إلى المنطقة"]
        : ["Appeler la Protection civile (14 / 1021)", "Évacuer les habitations proches", "Ne pas revenir sur zone"]
      : lang === "ar"
        ? ["انتظروا التحقق", "لا تنشروا إشاعات", "أرسلوا صورة أو فيديو إن أمكن"]
        : ["Attendre la vérification", "Ne pas relayer de rumeur", "Envoyer une photo ou vidéo si possible"];

  return NextResponse.json({
    lang,
    text: explain(report, lang),
    actions,
    score: report.score,
    status: report.status,
  });
}
