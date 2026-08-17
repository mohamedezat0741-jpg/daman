import path from 'node:path';

// Phase 84 security fix: the media:read-file-data-url IPC handler must NOT read arbitrary files. Product
// media is the only consumer (app/ui/modules/products/shared.tsx) and product-media.service stores image
// files under `<DAMAN_DATA_DIR>/product-media`. This module performs the lexical (no-filesystem) part of
// the allowlist so it can be unit-tested without booting Electron; the handler still applies realpath +
// stat + size limits before reading.

// Image extensions actually used by product media (mirrors product-media.service IMAGE_EXTENSIONS).
const MEDIA_IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;

export function productMediaRoot(dataDir: string): string {
  return path.resolve(dataDir || '.', 'product-media');
}

// Returns { absPath, mime } ONLY when `requested` resolves to an allowed image extension strictly inside
// the product-media root. Rejects (returns null): empty input, path traversal (`..`), absolute escapes,
// UNC/other-drive paths, the root itself, and any non-image extension (DB/config/source/etc.). Pure: no
// filesystem access — the caller adds realpath/stat/size checks before reading.
export function resolveMediaImageRequest(
  requested: string,
  dataDir: string,
): { absPath: string; mime: string } | null {
  const cleaned = String(requested ?? '').trim();
  if (!cleaned) return null;
  const root = productMediaRoot(dataDir);
  const resolved = path.resolve(cleaned);
  const rel = path.relative(root, resolved);
  // Outside the root => rel starts with '..' (traversal) or is absolute (different drive / UNC); '' => root itself.
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const mime = MEDIA_IMAGE_MIME[path.extname(resolved).toLowerCase()];
  if (!mime) return null;
  return { absPath: resolved, mime };
}
