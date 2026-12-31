type CacheEntry = { value: unknown; expiresAt: number };

const entries = new Map<string, CacheEntry>();

export function readQuery<T>(key: string): T | null {
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return null;
  }
  return entry.value as T;
}

export function writeQuery<T>(key: string, value: T, ttlMs: number) {
  entries.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function forgetQuery(key: string) {
  entries.delete(key);
}
