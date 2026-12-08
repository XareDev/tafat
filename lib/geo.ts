import type { GeoPoint, RegionHit } from "./types";

const R = 6371000;
const D2R = Math.PI / 180;

export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const dLat = (b.lat - a.lat) * D2R;
  const dLng = (b.lng - a.lng) * D2R;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** bearing from a -> b, degrees clockwise from north */
export function bearingDeg(a: GeoPoint, b: GeoPoint): number {
  const y = Math.sin((b.lng - a.lng) * D2R) * Math.cos(b.lat * D2R);
  const x =
    Math.cos(a.lat * D2R) * Math.sin(b.lat * D2R) -
    Math.sin(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.cos((b.lng - a.lng) * D2R);
  return (Math.atan2(y, x) / D2R + 360) % 360;
}

export function destination(p: GeoPoint, bearing: number, distM: number): GeoPoint {
  const d = distM / R;
  const b = bearing * D2R;
  const lat1 = p.lat * D2R;
  const lng1 = p.lng * D2R;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: lat2 / D2R, lng: ((lng2 / D2R + 540) % 360) - 180 };
}

/** coarse bounding box — enough to reject obvious garbage, not a legal border */
export const ALGERIA_BBOX = { south: 18.9, north: 37.2, west: -8.8, east: 12.1 };

export function isInsideAlgeria(p: GeoPoint): boolean {
  return (
    p.lat >= ALGERIA_BBOX.south &&
    p.lat <= ALGERIA_BBOX.north &&
    p.lng >= ALGERIA_BBOX.west &&
    p.lng <= ALGERIA_BBOX.east
  );
}

/**
 * Approximate wilaya centroids (58 wilayas).
 * NOTE: centroids, not official boundaries — replace with the official
 * ADM1 GeoJSON before you claim administrative precision.
 */
export const WILAYAS: Array<{ code: string; name: string; nameAr: string; lat: number; lng: number }> = [
  { code: "01", name: "Adrar", nameAr: "أدرار", lat: 27.874, lng: -0.294 },
  { code: "02", name: "Chlef", nameAr: "الشلف", lat: 36.165, lng: 1.332 },
  { code: "03", name: "Laghouat", nameAr: "الأغواط", lat: 33.8, lng: 2.865 },
  { code: "04", name: "Oum El Bouaghi", nameAr: "أم البواقي", lat: 35.875, lng: 7.114 },
  { code: "05", name: "Batna", nameAr: "باتنة", lat: 35.556, lng: 6.174 },
  { code: "06", name: "Béjaïa", nameAr: "بجاية", lat: 36.751, lng: 5.057 },
  { code: "07", name: "Biskra", nameAr: "بسكرة", lat: 34.85, lng: 5.733 },
  { code: "08", name: "Béchar", nameAr: "بشار", lat: 31.617, lng: -2.217 },
  { code: "09", name: "Blida", nameAr: "البليدة", lat: 36.47, lng: 2.828 },
  { code: "10", name: "Bouira", nameAr: "البويرة", lat: 36.374, lng: 3.902 },
  { code: "11", name: "Tamanrasset", nameAr: "تمنراست", lat: 22.785, lng: 5.523 },
  { code: "12", name: "Tébessa", nameAr: "تبسة", lat: 35.404, lng: 8.124 },
  { code: "13", name: "Tlemcen", nameAr: "تلمسان", lat: 34.883, lng: -1.317 },
  { code: "14", name: "Tiaret", nameAr: "تيارت", lat: 35.371, lng: 1.317 },
  { code: "15", name: "Tizi Ouzou", nameAr: "تيزي وزو", lat: 36.717, lng: 4.05 },
  { code: "16", name: "Alger", nameAr: "الجزائر", lat: 36.754, lng: 3.059 },
  { code: "17", name: "Djelfa", nameAr: "الجلفة", lat: 34.67, lng: 3.263 },
  { code: "18", name: "Jijel", nameAr: "جيجل", lat: 36.821, lng: 5.767 },
  { code: "19", name: "Sétif", nameAr: "سطيف", lat: 36.191, lng: 5.414 },
  { code: "20", name: "Saïda", nameAr: "سعيدة", lat: 34.83, lng: 0.152 },
  { code: "21", name: "Skikda", nameAr: "سكيكدة", lat: 36.876, lng: 6.909 },
  { code: "22", name: "Sidi Bel Abbès", nameAr: "سيدي بلعباس", lat: 35.19, lng: -0.631 },
  { code: "23", name: "Annaba", nameAr: "عنابة", lat: 36.9, lng: 7.767 },
  { code: "24", name: "Guelma", nameAr: "قالمة", lat: 36.462, lng: 7.426 },
  { code: "25", name: "Constantine", nameAr: "قسنطينة", lat: 36.365, lng: 6.615 },
  { code: "26", name: "Médéa", nameAr: "المدية", lat: 36.268, lng: 2.75 },
  { code: "27", name: "Mostaganem", nameAr: "مستغانم", lat: 35.932, lng: 0.089 },
  { code: "28", name: "M'Sila", nameAr: "المسيلة", lat: 35.706, lng: 4.542 },
  { code: "29", name: "Mascara", nameAr: "معسكر", lat: 35.398, lng: 0.14 },
  { code: "30", name: "Ouargla", nameAr: "ورقلة", lat: 31.95, lng: 5.317 },
  { code: "31", name: "Oran", nameAr: "وهران", lat: 35.697, lng: -0.633 },
  { code: "32", name: "El Bayadh", nameAr: "البيض", lat: 33.68, lng: 1.02 },
  { code: "33", name: "Illizi", nameAr: "إليزي", lat: 26.483, lng: 8.467 },
  { code: "34", name: "Bordj Bou Arreridj", nameAr: "برج بوعريريج", lat: 36.073, lng: 4.761 },
  { code: "35", name: "Boumerdès", nameAr: "بومرداس", lat: 36.767, lng: 3.467 },
  { code: "36", name: "El Tarf", nameAr: "الطارف", lat: 36.767, lng: 8.314 },
  { code: "37", name: "Tindouf", nameAr: "تندوف", lat: 27.674, lng: -8.148 },
  { code: "38", name: "Tissemsilt", nameAr: "تيسمسيلت", lat: 35.607, lng: 1.812 },
  { code: "39", name: "El Oued", nameAr: "الوادي", lat: 33.368, lng: 6.867 },
  { code: "40", name: "Khenchela", nameAr: "خنشلة", lat: 35.436, lng: 7.144 },
  { code: "41", name: "Souk Ahras", nameAr: "سوق أهراس", lat: 36.286, lng: 7.951 },
  { code: "42", name: "Tipaza", nameAr: "تيبازة", lat: 36.589, lng: 2.448 },
  { code: "43", name: "Mila", nameAr: "ميلة", lat: 36.45, lng: 6.264 },
  { code: "44", name: "Aïn Defla", nameAr: "عين الدفلى", lat: 36.264, lng: 1.968 },
  { code: "45", name: "Naâma", nameAr: "النعامة", lat: 33.267, lng: -0.317 },
  { code: "46", name: "Aïn Témouchent", nameAr: "عين تموشنت", lat: 35.299, lng: -1.14 },
  { code: "47", name: "Ghardaïa", nameAr: "غرداية", lat: 32.49, lng: 3.67 },
  { code: "48", name: "Relizane", nameAr: "غليزان", lat: 35.737, lng: 0.556 },
  { code: "49", name: "Timimoun", nameAr: "تيميمون", lat: 29.264, lng: 0.231 },
  { code: "50", name: "Bordj Badji Mokhtar", nameAr: "برج باجي مختار", lat: 21.329, lng: 0.954 },
  { code: "51", name: "Ouled Djellal", nameAr: "أولاد جلال", lat: 34.417, lng: 5.067 },
  { code: "52", name: "Béni Abbès", nameAr: "بني عباس", lat: 30.133, lng: -2.167 },
  { code: "53", name: "In Salah", nameAr: "عين صالح", lat: 27.195, lng: 2.483 },
  { code: "54", name: "In Guezzam", nameAr: "عين قزام", lat: 19.569, lng: 5.772 },
  { code: "55", name: "Touggourt", nameAr: "تقرت", lat: 33.1, lng: 6.067 },
  { code: "56", name: "Djanet", nameAr: "جانت", lat: 24.554, lng: 9.484 },
  { code: "57", name: "El M'Ghair", nameAr: "المغير", lat: 33.95, lng: 5.917 },
  { code: "58", name: "El Meniaa", nameAr: "المنيعة", lat: 30.583, lng: 2.883 },
];

export function nearestWilaya(p: GeoPoint): RegionHit | null {
  if (!isInsideAlgeria(p)) return null;
  let best = WILAYAS[0];
  let bestD = Number.POSITIVE_INFINITY;
  for (const w of WILAYAS) {
    const d = haversineM(p, { lat: w.lat, lng: w.lng });
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return {
    code: best.code,
    name: best.name,
    nameAr: best.nameAr,
    distanceKm: Math.round(bestD / 100) / 10,
  };
}

export function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
