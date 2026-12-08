import type { Lang, Report, ReportStatus, VerdictLevel } from "./types";

const KIND = {
  smoke: { fr: "fumée", ar: "دخان" },
  flame: { fr: "flammes", ar: "لهب" },
  smell: { fr: "odeur de brûlé", ar: "رائحة احتراق" },
  other: { fr: "incident", ar: "حادث" },
} as const;

export function levelForStatus(status: ReportStatus): VerdictLevel {
  if (status === "confirmed") return "alert";
  if (status === "probable") return "watch";
  return "calm";
}

export function topFactors(report: Report, n = 3): string[] {
  return [...report.features]
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, n)
    .map((f) => `${f.labelFr} (${f.contribution >= 0 ? "+" : ""}${f.contribution.toFixed(2)})`);
}

export function topFactorsAr(report: Report, n = 3): string[] {
  return [...report.features]
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, n)
    .map((f) => `${f.labelAr} (${f.contribution >= 0 ? "+" : ""}${f.contribution.toFixed(2)})`);
}

/**
 * Deterministic bilingual explanation. No external LLM required, so it works
 * offline and in front of a jury with no API key. Swap in an LLM later.
 */
export function explain(report: Report, lang: Lang): string {
  const pct = Math.round(report.score * 100);
  const where = report.region
    ? lang === "ar"
      ? `ولاية ${report.region.nameAr}`
      : `wilaya de ${report.region.name}`
    : lang === "ar"
      ? "موقع غير محدد"
      : "zone non identifiée";

  if (lang === "ar") {
    const factors = topFactorsAr(report, 2).join("، ");
    if (report.status === "confirmed") {
      return `حريق محتمل مؤكد: ${KIND[report.kind].ar} في ${where}، بثقة ${pct}%. العوامل: ${factors}. تم إشعار الحماية المدنية. ابتعدوا عن المنطقة واتركوا الطرق سالكة.`;
    }
    if (report.status === "probable") {
      return `بلاغ قيد التحقق: ${KIND[report.kind].ar} في ${where}، بثقة ${pct}%. العوامل: ${factors}. لم يتم التأكيد بعد، يرجى عدم نشر إشاعات.`;
    }
    return `بلاغ ضعيف: ${KIND[report.kind].ar} في ${where}، بثقة ${pct}%. العوامل: ${factors}. يُرجّح أنه إنذار كاذب.`;
  }

  const factors = topFactors(report, 2).join(", ");
  if (report.status === "confirmed") {
    return `Départ de feu confirmé : ${KIND[report.kind].fr} en ${where}, confiance ${pct}%. Facteurs : ${factors}. Protection civile notifiée. Éloignez-vous et laissez les routes libres.`;
  }
  if (report.status === "probable") {
    return `Signalement en cours de vérification : ${KIND[report.kind].fr} en ${where}, confiance ${pct}%. Facteurs : ${factors}. Non confirmé — ne relayez pas de rumeur.`;
  }
  return `Signalement faible : ${KIND[report.kind].fr} en ${where}, confiance ${pct}%. Facteurs : ${factors}. Probable fausse alerte.`;
}
