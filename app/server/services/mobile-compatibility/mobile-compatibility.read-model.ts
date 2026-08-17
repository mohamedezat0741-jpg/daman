// Mobile Compatibility Center — read-model handle.
//
// Opens the DERIVED, READ-ONLY catalog read model (`data/mobile-catalog-readmodel.db`) built offline by
// scripts/mobile-catalog/readmodel/build_read_model.py. This is NOT the DAMAN Dev DB (`daman-pos.db`): it is a
// separate file, opened read-only, never written by the app, and it exposes no raw feeds/prices/contacts — only
// curated device/part/edge identities + fail-closed compatibility status. If the file is absent the service degrades
// gracefully to an "unavailable" state (empty results) instead of throwing.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDataDir } from '../../db/database.js';

// Minimal structural shape (real read-only handle or an in-memory test handle).
export interface ReadModelHandle {
  prepare(sql: string): { get(...params: unknown[]): unknown; all(...params: unknown[]): unknown[] };
  exec?(sql: string): void;
}

let cached: ReadModelHandle | null = null;
let resolvedMissing = false;

export function getReadModelPath(): string {
  const explicit = process.env.DAMAN_MOBILE_READMODEL_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  const dataDirCopy = path.join(getDataDir(), 'mobile-catalog-readmodel.db');
  if (fs.existsSync(dataDirCopy)) return dataDirCopy;
  // Packaged Electron: the read model is bundled read-only under resources/ (electron-builder extraResources).
  // `process.resourcesPath` is a global set only in a packaged app; undefined in dev/tests (falls through).
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    const bundled = path.join(resourcesPath, 'mobile-catalog-readmodel.db');
    if (fs.existsSync(bundled)) return bundled;
  }
  return dataDirCopy;
}

export function isReadModelAvailable(): boolean {
  try {
    return fs.existsSync(getReadModelPath());
  } catch {
    return false;
  }
}

/** Lazily open the read model read-only. Returns null when the artifact has not been built. */
export function getReadModel(): ReadModelHandle | null {
  if (cached) return cached;
  if (resolvedMissing) return null;
  const p = getReadModelPath();
  if (!fs.existsSync(p)) {
    resolvedMissing = true;
    return null;
  }
  cached = new DatabaseSync(p, { readOnly: true }) as unknown as ReadModelHandle;
  return cached;
}

// Test seam: reset the cached handle (used by unit tests injecting an in-memory DB).
export function __resetReadModelCache(): void {
  cached = null;
  resolvedMissing = false;
}
