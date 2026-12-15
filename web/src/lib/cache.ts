import { getCache, type RuntimeCache } from "@vercel/functions";

interface MemoryCacheEntry {
  value: unknown;
  expiresAtMs: number;
  tags: string[];
}

interface CacheGlobalState {
  entries: Map<string, MemoryCacheEntry>;
  tagIndex: Map<string, Set<string>>;
  lastInvalidationMs: number;
}

const globalForCache = globalThis as unknown as {
  __tmatWebCacheState?: CacheGlobalState;
};

function getMemoryState(): CacheGlobalState {
  if (!globalForCache.__tmatWebCacheState) {
    globalForCache.__tmatWebCacheState = {
      entries: new Map(),
      tagIndex: new Map(),
      lastInvalidationMs: 0,
    };
  }
  return globalForCache.__tmatWebCacheState;
}

function getVercelCacheIfAvailable(): RuntimeCache | null {
  if (process.env.VERCEL !== "1") {
    return null;
  }
  try {
    return getCache({ namespace: "tmat-web" });
  } catch {
    return null;
  }
}

function getMemoryValue<T>(key: string): T | null {
  const state = getMemoryState();
  const entry = state.entries.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() >= entry.expiresAtMs) {
    deleteMemoryKey(key);
    return null;
  }
  return entry.value as T;
}

function setMemoryValue<T>(
  key: string,
  value: T,
  ttlSec: number,
  tags: string[]
): void {
  const state = getMemoryState();
  deleteMemoryKey(key);

  const safeTtlMs = Math.max(1, ttlSec) * 1000;
  state.entries.set(key, {
    value,
    expiresAtMs: Date.now() + safeTtlMs,
    tags: [...tags],
  });

  for (const tag of tags) {
    let keys = state.tagIndex.get(tag);
    if (!keys) {
      keys = new Set();
      state.tagIndex.set(tag, keys);
    }
    keys.add(key);
  }
}

function deleteMemoryKey(key: string): void {
  const state = getMemoryState();
  const existing = state.entries.get(key);
  if (existing) {
    for (const tag of existing.tags) {
      const keys = state.tagIndex.get(tag);
      if (keys) {
        keys.delete(key);
        if (keys.size === 0) {
          state.tagIndex.delete(tag);
        }
      }
    }
    state.entries.delete(key);
  }
}

function expireMemoryTag(tag: string): void {
  const state = getMemoryState();
  const keys = state.tagIndex.get(tag);
  if (!keys) {
    return;
  }
  for (const key of Array.from(keys)) {
    deleteMemoryKey(key);
  }
}

export function getCooldownSeconds(): number {
  const raw = Number(process.env.REFRESH_COOLDOWN_SEC ?? "30");
  if (!Number.isFinite(raw) || raw < 0) {
    return 30;
  }
  return Math.trunc(raw);
}

/**
 * Reads a cached value or executes the fetcher and stores the result.
 * Uses Vercel Runtime Cache when VERCEL=1 with graceful fallback to an in-memory map.
 */
export async function getOrSetCache<T>(
  key: string,
  ttlSec: number,
  tags: string[],
  fetcher: () => Promise<T>,
  options?: { forceRefresh?: boolean; shouldCache?: (value: T) => boolean }
): Promise<{ value: T; cached: boolean }> {
  const forceRefresh = options?.forceRefresh === true;
  const shouldCache = options?.shouldCache;
  const runtimeCache = getVercelCacheIfAvailable();

  if (!forceRefresh) {
    if (runtimeCache) {
      try {
        const hit = await runtimeCache.get(key);
        if (hit !== null && hit !== undefined) {
          const typedHit = hit as T;
          if (!shouldCache || shouldCache(typedHit)) {
            return { value: typedHit, cached: true };
          }
        }
      } catch {
        // Fallback to in-memory cache if runtime cache read fails
      }
    }

    const memHit = getMemoryValue<T>(key);
    if (memHit !== null && (!shouldCache || shouldCache(memHit))) {
      return { value: memHit, cached: true };
    }
  }

  const fresh = await fetcher();
  if (!shouldCache || shouldCache(fresh)) {
    await setCacheValue(key, fresh, ttlSec, tags);
  }
  return { value: fresh, cached: false };
}

export async function setCacheValue<T>(
  key: string,
  value: T,
  ttlSec: number,
  tags: string[]
): Promise<void> {
  setMemoryValue(key, value, ttlSec, tags);
  const runtimeCache = getVercelCacheIfAvailable();
  if (runtimeCache) {
    try {
      await runtimeCache.set(key, value, {
        ttl: Math.max(1, Math.trunc(ttlSec)),
        tags,
      });
    } catch {
      // Ignore runtime cache write errors in local or degraded mode
    }
  }
}

export async function getRefreshCooldownRemainingSec(): Promise<number> {
  const cooldownSec = getCooldownSeconds();
  if (cooldownSec <= 0) {
    return 0;
  }

  const now = Date.now();
  const state = getMemoryState();
  if (state.lastInvalidationMs > 0) {
    const elapsedSec = (now - state.lastInvalidationMs) / 1000;
    if (elapsedSec < cooldownSec) {
      return Math.ceil(cooldownSec - elapsedSec);
    }
  }

  const runtimeCache = getVercelCacheIfAvailable();
  if (runtimeCache) {
    try {
      const marker = await runtimeCache.get("refresh:last-ts");
      if (typeof marker === "number" && Number.isFinite(marker)) {
        const elapsedSec = (now - marker) / 1000;
        if (elapsedSec < cooldownSec) {
          return Math.ceil(cooldownSec - elapsedSec);
        }
      }
    } catch {
      // Ignore runtime cache errors
    }
  }

  return 0;
}

/**
 * Invalidates all TMAT cached entries tagged with "tmat-all", enforcing
 * REFRESH_COOLDOWN_SEC between manual refresh requests.
 */
export async function invalidateAllTmatCache(): Promise<{
  ok: boolean;
  cooldownRemainingSec: number;
}> {
  const remaining = await getRefreshCooldownRemainingSec();
  if (remaining > 0) {
    return { ok: false, cooldownRemainingSec: remaining };
  }

  const now = Date.now();
  const cooldownSec = getCooldownSeconds();
  const state = getMemoryState();
  state.lastInvalidationMs = now;
  expireMemoryTag("tmat-all");

  const runtimeCache = getVercelCacheIfAvailable();
  if (runtimeCache) {
    try {
      await runtimeCache.expireTag("tmat-all");
      if (cooldownSec > 0) {
        await runtimeCache.set("refresh:last-ts", now, { ttl: cooldownSec });
      }
    } catch {
      // Ignore runtime cache errors
    }
  }

  return { ok: true, cooldownRemainingSec: 0 };
}

/**
 * Clears in-memory cache state; intended only for unit tests.
 */
export function resetMemoryCacheForTests(): void {
  const state = getMemoryState();
  state.entries.clear();
  state.tagIndex.clear();
  state.lastInvalidationMs = 0;
}
