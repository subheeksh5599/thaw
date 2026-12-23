/** Sliding-window limiter kept in memory. Each server instance has its own, so the hard cap is the sponsor wallet's size. */
export class Limiter {
  private hits = new Map<string, number[]>();
  private max: number;
  private windowMs: number;
  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    const ok = recent.length < this.max;
    if (ok) recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (now - (v.at(-1) ?? 0) >= this.windowMs) this.hits.delete(k);
    return ok;
  }
}
