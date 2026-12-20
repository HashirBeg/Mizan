import type { VerifyResponse } from './types';

interface CacheEntry {
  value: VerifyResponse;
  expiresAt: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;

interface CacheStore {
  entries: Map<string, CacheEntry>;
}

const globalForCache = globalThis as unknown as { __mizanHadithCache?: CacheStore };

function store(): CacheStore {
  if (!globalForCache.__mizanHadithCache) {
    globalForCache.__mizanHadithCache = { entries: new Map() };
  }
  return globalForCache.__mizanHadithCache;
}

export function getCachedVerification(key: string): VerifyResponse | null {
  const cache = store();
  const entry = cache.entries.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.entries.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedVerification(key: string, value: VerifyResponse): void {
  const cache = store();
  if (cache.entries.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cache.entries.keys().next().value as string | undefined;
    if (oldestKey) cache.entries.delete(oldestKey);
  }
  cache.entries.delete(key);
  cache.entries.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}
