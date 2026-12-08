import { MongoClient, type Db } from "mongodb";

const g = globalThis as typeof globalThis & {
  __tafatMongo?: { client: MongoClient; connect: Promise<MongoClient> };
};

/**
 * Returns null when no MONGODB_URI is configured — the app then runs on the
 * in-memory store so you can demo on a laptop with zero setup.
 */
export async function getDb(): Promise<Db | null> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) return null;

  if (!g.__tafatMongo) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 4000,
    });
    g.__tafatMongo = { client, connect: client.connect() };
  }

  try {
    await g.__tafatMongo.connect;
  } catch (err) {
    g.__tafatMongo = undefined;
    throw err;
  }

  return g.__tafatMongo.client.db(process.env.MONGODB_DB || "tafat");
}
