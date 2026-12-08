import type { Db } from "mongodb";
import { getDb } from "./db";
import { haversineM } from "./geo";
import type { Ignition, Report, ReportStatus } from "./types";

export interface Store {
  readonly kind: "memory" | "mongodb";
  addReport(r: Report): Promise<Report>;
  listReports(opts?: { limit?: number; status?: ReportStatus[] }): Promise<Report[]>;
  getReport(id: string): Promise<Report | null>;
  updateReport(id: string, patch: Partial<Report>): Promise<Report | null>;
  reportsNear(lat: number, lng: number, radiusM: number, sinceMs: number): Promise<Report[]>;
  countByAnon(anonId: string, sinceMs: number): Promise<number>;
  findByVideoHash(hash: string): Promise<Report | null>;
  addIgnition(i: Ignition): Promise<Ignition>;
  updateIgnition(id: string, patch: Partial<Ignition>): Promise<Ignition | null>;
  listIgnitions(limit?: number): Promise<Ignition[]>;
}

class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private mem: { reports: Report[]; ignitions: Ignition[] };

  constructor() {
    const g = globalThis as typeof globalThis & {
      __tafatMem?: { reports: Report[]; ignitions: Ignition[] };
    };
    this.mem = (g.__tafatMem ??= { reports: [], ignitions: [] });
  }

  async addReport(r: Report) {
    this.mem.reports.unshift(r);
    if (this.mem.reports.length > 2000) this.mem.reports.length = 2000;
    return r;
  }
  async listReports(opts?: { limit?: number; status?: ReportStatus[] }) {
    let rows = this.mem.reports;
    if (opts?.status?.length) rows = rows.filter((r) => opts.status!.includes(r.status));
    return rows.slice(0, opts?.limit ?? 200);
  }
  async getReport(id: string) {
    return this.mem.reports.find((r) => r.id === id) ?? null;
  }
  async updateReport(id: string, patch: Partial<Report>) {
    const i = this.mem.reports.findIndex((r) => r.id === id);
    if (i < 0) return null;
    this.mem.reports[i] = { ...this.mem.reports[i], ...patch };
    return this.mem.reports[i];
  }
  async reportsNear(lat: number, lng: number, radiusM: number, sinceMs: number) {
    const since = Date.now() - sinceMs;
    return this.mem.reports.filter(
      (r) =>
        Date.parse(r.createdAt) >= since &&
        haversineM({ lat, lng }, { lat: r.lat, lng: r.lng }) <= radiusM,
    );
  }
  async countByAnon(anonId: string, sinceMs: number) {
    const since = Date.now() - sinceMs;
    return this.mem.reports.filter(
      (r) => r.anonId === anonId && Date.parse(r.createdAt) >= since,
    ).length;
  }
  async findByVideoHash(hash: string) {
    return this.mem.reports.find((r) => r.media?.videoHash === hash) ?? null;
  }
  async addIgnition(i: Ignition) {
    this.mem.ignitions.unshift(i);
    if (this.mem.ignitions.length > 200) this.mem.ignitions.length = 200;
    return i;
  }
  async updateIgnition(id: string, patch: Partial<Ignition>) {
    const i = this.mem.ignitions.findIndex((x) => x.id === id);
    if (i < 0) return null;
    this.mem.ignitions[i] = { ...this.mem.ignitions[i], ...patch };
    return this.mem.ignitions[i];
  }
  async listIgnitions(limit = 20) {
    return this.mem.ignitions.slice(0, limit);
  }
}

type WithMongo = Report & { _id?: unknown };

class MongoStore implements Store {
  readonly kind = "mongodb" as const;
  private ready: Promise<void>;

  constructor(private db: Db) {
    const reports = db.collection<Report>("reports");
    const ignitions = db.collection<Ignition>("ignitions");
    this.ready = (async () => {
      try {
        await reports.createIndexes([
          { key: { createdAt: -1 } },
          { key: { anonId: 1, createdAt: -1 } },
          { key: { "media.videoHash": 1 } },
          { key: { lat: 1, lng: 1 } },
        ]);
        await ignitions.createIndexes([{ key: { createdAt: -1 } }]);
      } catch {
        // indexes are an optimisation; never block ingestion on them
      }
    })();
  }

  private get reports() {
    return this.db.collection<Report>("reports");
  }
  private get ignitions() {
    return this.db.collection<Ignition>("ignitions");
  }

  private static strip(doc: WithMongo | null): Report | null {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    void _id;
    return rest as Report;
  }

  async addReport(r: Report) {
    await this.ready;
    await this.reports.insertOne(r);
    return r;
  }

  async listReports(opts?: { limit?: number; status?: ReportStatus[] }) {
    await this.ready;
    const filter = opts?.status?.length ? { status: { $in: opts.status } } : {};
    const docs = await this.reports
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(opts?.limit ?? 200)
      .toArray();
    return docs.map((d) => MongoStore.strip(d as WithMongo)!).filter(Boolean);
  }

  async getReport(id: string) {
    await this.ready;
    return MongoStore.strip(await this.reports.findOne({ id }));
  }

  async updateReport(id: string, patch: Partial<Report>) {
    await this.ready;
    const doc = await this.reports.findOneAndUpdate(
      { id },
      { $set: patch },
      { returnDocument: "after" },
    );
    return MongoStore.strip(doc as WithMongo | null);
  }

  async reportsNear(lat: number, lng: number, radiusM: number, sinceMs: number) {
    await this.ready;
    const dLat = radiusM / 111320;
    const dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180) || 1);
    const since = new Date(Date.now() - sinceMs).toISOString();
    const docs = await this.reports
      .find({
        createdAt: { $gte: since },
        lat: { $gte: lat - dLat, $lte: lat + dLat },
        lng: { $gte: lng - dLng, $lte: lng + dLng },
      })
      .limit(300)
      .toArray();
    return docs
      .map((d) => MongoStore.strip(d as WithMongo)!)
      .filter((r) => r && haversineM({ lat, lng }, { lat: r.lat, lng: r.lng }) <= radiusM);
  }

  async countByAnon(anonId: string, sinceMs: number) {
    await this.ready;
    return this.reports.countDocuments({
      anonId,
      createdAt: { $gte: new Date(Date.now() - sinceMs).toISOString() },
    });
  }

  async findByVideoHash(hash: string) {
    await this.ready;
    return MongoStore.strip(await this.reports.findOne({ "media.videoHash": hash }));
  }

  async addIgnition(i: Ignition) {
    await this.ready;
    await this.ignitions.insertOne(i);
    return i;
  }

  async updateIgnition(id: string, patch: Partial<Ignition>) {
    await this.ready;
    const doc = await this.ignitions.findOneAndUpdate(
      { id },
      { $set: patch },
      { returnDocument: "after" },
    );
    if (!doc) return null;
    const { _id, ...rest } = doc as Ignition & { _id?: unknown };
    void _id;
    return rest as Ignition;
  }

  async listIgnitions(limit = 20) {
    await this.ready;
    const docs = await this.ignitions.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
    return docs.map((d) => {
      const { _id, ...rest } = d as Ignition & { _id?: unknown };
      void _id;
      return rest as Ignition;
    });
  }
}

const g = globalThis as typeof globalThis & { __tafatStore?: Store };

export async function getStore(): Promise<Store> {
  if (g.__tafatStore) return g.__tafatStore;
  try {
    const db = await getDb();
    g.__tafatStore = db ? new MongoStore(db) : new MemoryStore();
  } catch (err) {
    console.warn("[tafat] MongoDB unreachable, falling back to memory store:", err);
    g.__tafatStore = new MemoryStore();
  }
  return g.__tafatStore;
}
