export type ReportKind = "smoke" | "flame" | "smell" | "other";
export type ReportStatus = "pending" | "probable" | "confirmed" | "rejected";
export type VerdictLevel = "calm" | "watch" | "alert" | "evac";
export type Lang = "fr" | "ar";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface FeatureContribution {
  key: string;
  labelFr: string;
  labelAr: string;
  /** normalised input value, 0..1 */
  value: number;
  /** learned weight */
  weight: number;
  /** value * weight, what actually moved the score */
  contribution: number;
}

export interface RegionHit {
  code: string;
  name: string;
  nameAr: string;
  /** km from the wilaya centroid — approximate, not a boundary test */
  distanceKm: number;
}

export interface MediaProof {
  hasVideo: boolean;
  videoHash?: string;
  durationS?: number;
  /** small jpeg frame, <= 40 kB, proof of what was filmed */
  frameDataUrl?: string;
  reused?: boolean;
}

export interface ReportInput {
  anonId: string;
  lat: number;
  lng: number;
  accuracyM?: number;
  deviceLat?: number;
  deviceLng?: number;
  kind: ReportKind;
  text?: string;
  media?: MediaProof;
}

export interface WeatherSnapshot {
  tempC: number;
  rh: number;
  windSpeedKmh: number;
  windFromDeg: number;
  rain24hMm: number;
  /** 0..100, simplified fire weather index — NOT the official Canadian FWI */
  fwi: number;
  source: string;
  fetchedAt: string;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  /** scrypt$salt$hash — never leaves the server */
  passwordHash: string;
  createdAt: string;
  wilayaCode?: string;
  reportsTotal: number;
  reportsConfirmed: number;
  reportsRejected: number;
  /** 0..1, grows with account age + confirmed reports, shrinks with rejections */
  trust: number;
}

/** what the client is allowed to see */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  wilayaCode?: string;
  reportsTotal: number;
  reportsConfirmed: number;
  reportsRejected: number;
  trust: number;
}

export interface Report extends ReportInput {
  id: string;
  /** set when the report was submitted from a signed-in account */
  userId?: string;
  createdAt: string;
  status: ReportStatus;
  score: number;
  features: FeatureContribution[];
  region: RegionHit | null;
  clusterId?: string;
  deviceDistanceM?: number | null;
  weather?: WeatherSnapshot | null;
  notes?: string[];
}

export interface Ignition {
  id: string;
  lat: number;
  lng: number;
  support: number;
  /** estimated 1-sigma radius of the fix, metres */
  precisionM: number;
  createdAt: string;
  reportIds: string[];
}

export interface FirmsDetection {
  lat: number;
  lng: number;
  confidence: string;
  frp: number;
  acquiredAt: string;
  satellite: string;
}

export interface AlertHit {
  id: string;
  lat: number;
  lng: number;
  level: VerdictLevel;
  distanceKm: number;
  createdAt: string;
  regionName?: string;
}

export interface NodeReading {
  nodeId: string;
  smoke: number;
  tempC: number;
  rh: number;
  lux: number;
  battery?: number;
}

export interface NodeVerdict {
  level: VerdictLevel;
  titleFr: string;
  titleAr: string;
  messageFr: string;
  messageAr: string;
  updatedAt: string;
}
