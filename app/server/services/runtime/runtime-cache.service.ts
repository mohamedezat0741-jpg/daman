export interface RuntimeCacheEntry<T> {
  namespace: string;
  key: string;
  value: T;
  createdAt: number;
  expiresAt: number | null;
}

export interface RuntimeCacheStats {
  hits: number;
  misses: number;
  size: number;
  namespaces: number;
  expiredCount: number;
}

export class RuntimeCacheService<T> {
  private readonly entries = new Map<string, RuntimeCacheEntry<T>>();
  private hits = 0;
  private misses = 0;

  constructor(private readonly ttlMs: number | null = null) {}

  private makeKey(namespace: string, key: string) {
    return `${namespace}::${key}`;
  }

  private isExpired(entry: RuntimeCacheEntry<T>) {
    return entry.expiresAt !== null && entry.expiresAt <= Date.now();
  }

  get(key: string): T | undefined;
  get(namespace: string, key: string): RuntimeCacheEntry<T> | undefined;
  get(namespaceOrKey: string, key?: string) {
    if (key === undefined) {
      const entry = this.entries.get(this.makeKey('__legacy__', namespaceOrKey));
      if (!entry) {
        this.misses += 1;
        return undefined;
      }
      if (this.isExpired(entry)) {
        this.entries.delete(this.makeKey('__legacy__', namespaceOrKey));
        this.misses += 1;
        return undefined;
      }
      this.hits += 1;
      return entry.value;
    }

    const entry = this.entries.get(this.makeKey(namespaceOrKey, key));
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (this.isExpired(entry)) {
      this.entries.delete(this.makeKey(namespaceOrKey, key));
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    return entry;
  }

  set(key: string, value: T, ttlMs?: number): void;
  set(namespace: string, key: string, value: T, ttlMs?: number): void;
  set(namespaceOrKey: string, keyOrValue: string | T, value?: T | number, ttlMs?: number) {
    if (typeof keyOrValue === 'string' && value !== undefined) {
      const entry: RuntimeCacheEntry<T> = {
        namespace: namespaceOrKey,
        key: keyOrValue,
        value: value as T,
        createdAt: Date.now(),
        expiresAt: ttlMs !== undefined ? Date.now() + ttlMs : (this.ttlMs !== null ? Date.now() + this.ttlMs : null)
      };
      this.entries.set(this.makeKey(namespaceOrKey, keyOrValue), entry);
      return;
    }

    const entry: RuntimeCacheEntry<T> = {
      namespace: '__legacy__',
      key: namespaceOrKey,
      value: keyOrValue as T,
      createdAt: Date.now(),
      expiresAt: ttlMs !== undefined ? Date.now() + ttlMs : (this.ttlMs !== null ? Date.now() + this.ttlMs : null)
    };
    this.entries.set(this.makeKey('__legacy__', namespaceOrKey), entry);
  }

  delete(key: string): void;
  delete(namespace: string, key: string): void;
  delete(namespaceOrKey: string, key?: string) {
    if (key === undefined) {
      this.entries.delete(this.makeKey('__legacy__', namespaceOrKey));
      return;
    }
    this.entries.delete(this.makeKey(namespaceOrKey, key));
  }

  invalidateNamespace(namespace: string) {
    for (const [entryKey, entry] of Array.from(this.entries.entries())) {
      if (entry.namespace === namespace) {
        this.entries.delete(entryKey);
      }
    }
  }

  invalidate(key?: string) {
    if (key === undefined) {
      this.entries.clear();
      return;
    }
    this.entries.delete(this.makeKey('__legacy__', key));
  }

  invalidateMatching(predicate: (key: string) => boolean) {
    for (const [entryKey, entry] of Array.from(this.entries.entries())) {
      if (predicate(entry.namespace === '__legacy__' ? entry.key : `${entry.namespace}::${entry.key}`)) {
        this.entries.delete(entryKey);
      }
    }
  }

  clear() {
    this.entries.clear();
  }

  stats(): RuntimeCacheStats {
    const entries = Array.from(this.entries.values());
    const expiredCount = entries.filter((entry) => this.isExpired(entry)).length;
    const namespaces = new Set(entries.map((entry) => entry.namespace)).size;
    return {
      hits: this.hits,
      misses: this.misses,
      size: entries.length,
      namespaces,
      expiredCount
    };
  }
}
