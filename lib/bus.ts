export type BusEvent =
  | { type: "hello"; data: { ts: number } }
  | { type: "report"; data: unknown }
  | { type: "ignition"; data: unknown }
  | { type: "status"; data: unknown };

type Handler = (e: BusEvent) => void;

const g = globalThis as typeof globalThis & { __tafatBus?: Set<Handler> };
const handlers: Set<Handler> = (g.__tafatBus ??= new Set());

export function publish(e: BusEvent): void {
  for (const h of handlers) {
    try {
      h(e);
    } catch {
      // a broken client must never break ingestion
    }
  }
}

export function subscribe(h: Handler): () => void {
  handlers.add(h);
  return () => handlers.delete(h);
}

export function subscriberCount(): number {
  return handlers.size;
}
