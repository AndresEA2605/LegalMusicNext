export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
};

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, now?: number): Promise<RateLimitDecision>;
}

const MAX_MEMORY_ENTRIES = 5_000;

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  async consume(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitDecision> {
    if (this.buckets.size >= MAX_MEMORY_ENTRIES) {
      for (const [entryKey, entry] of this.buckets) {
        if (entry.resetAt <= now) {
          this.buckets.delete(entryKey);
        }
      }
      while (this.buckets.size >= MAX_MEMORY_ENTRIES) {
        const oldest = this.buckets.keys().next().value;
        if (!oldest) break;
        this.buckets.delete(oldest);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAt,
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt: existing.resetAt,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt,
    };
  }
}

export class UpstashRateLimitStore implements RateLimitStore {
  constructor(
    private readonly restUrl: string,
    private readonly restToken: string,
    private readonly fallback: RateLimitStore = new MemoryRateLimitStore(),
  ) {}

  async consume(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitDecision> {
    const bucketKey = `lm:rl:${key}:${Math.floor(now / windowMs)}`;
    const resetAt = (Math.floor(now / windowMs) + 1) * windowMs;
    try {
      const response = await fetch(`${this.restUrl.replace(/\/$/, "")}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", bucketKey],
          ["PEXPIRE", bucketKey, windowMs, "NX"],
        ]),
        cache: "no-store",
        signal: AbortSignal.timeout(2_500),
      });

      if (!response.ok) {
        return this.fallback.consume(key, limit, windowMs, now);
      }

      const payload = (await response.json()) as Array<{ result?: number }>;
      const count = Number(payload?.[0]?.result ?? 0);
      if (!Number.isFinite(count) || count <= 0) {
        return this.fallback.consume(key, limit, windowMs, now);
      }

      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        resetAt,
      };
    } catch {
      return this.fallback.consume(key, limit, windowMs, now);
    }
  }
}

let sharedStore: RateLimitStore | null = null;

export function getSharedRateLimitStore(): RateLimitStore {
  if (sharedStore) return sharedStore;
  const fallback = new MemoryRateLimitStore();
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  sharedStore = upstashUrl && upstashToken ? new UpstashRateLimitStore(upstashUrl, upstashToken, fallback) : fallback;
  return sharedStore;
}
