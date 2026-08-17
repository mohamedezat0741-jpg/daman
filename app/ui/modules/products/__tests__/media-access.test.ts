import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveMediaImageRequest } from '../../../../electron/media-access.js';

// Phase 84 security guard: media:read-file-data-url must only resolve product-media IMAGE files strictly
// inside <DAMAN_DATA_DIR>/product-media. Behavioral test of the pure lexical validator (no filesystem).

const ROOT = path.resolve('/daman-data');            // stands in for DAMAN_DATA_DIR
const MEDIA = path.join(ROOT, 'product-media');      // the only allowed root

test('allows a valid image inside the product-media root', () => {
  const r = resolveMediaImageRequest(path.join(MEDIA, 'p1', 'img.png'), ROOT);
  assert.ok(r, 'a valid product image must be allowed');
  assert.equal(r?.mime, 'image/png');
});

test('rejects paths outside the product-media root', () => {
  assert.equal(resolveMediaImageRequest(path.join(ROOT, 'secret.png'), ROOT), null);
  assert.equal(resolveMediaImageRequest(path.resolve('/etc/passwd.png'), ROOT), null);
  assert.equal(resolveMediaImageRequest(path.resolve('/somewhere/else/x.png'), ROOT), null);
});

test('rejects path traversal escaping the root', () => {
  assert.equal(resolveMediaImageRequest(path.join(MEDIA, '..', '..', 'daman-pos.db.png'), ROOT), null);
  assert.equal(resolveMediaImageRequest(path.join(MEDIA, 'p1', '..', '..', '..', 'x.png'), ROOT), null);
  assert.equal(resolveMediaImageRequest(`${MEDIA}/../config.png`, ROOT), null);
});

test('rejects DB / config / source / secret extensions even inside the root', () => {
  for (const name of ['daman-pos.db', 'config.json', 'main.ts', 'app.js', '.env', 'notes.txt', 'archive.zip']) {
    assert.equal(resolveMediaImageRequest(path.join(MEDIA, name), ROOT), null, `must reject ${name}`);
  }
});

test('accepts only the product-media image extension allowlist', () => {
  const allowed: ReadonlyArray<readonly [string, string]> = [
    ['.png', 'image/png'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.webp', 'image/webp'],
  ];
  for (const [ext, mime] of allowed) {
    const r = resolveMediaImageRequest(path.join(MEDIA, `file${ext}`), ROOT);
    assert.ok(r && r.mime === mime, `must accept ${ext} as ${mime}`);
  }
  for (const ext of ['.gif', '.svg', '.bmp', '.mp4', '.webm', '.mov', '.exe', '.html', '.js']) {
    assert.equal(resolveMediaImageRequest(path.join(MEDIA, `file${ext}`), ROOT), null, `must reject ${ext}`);
  }
});

test('rejects empty / blank input and the root directory itself', () => {
  assert.equal(resolveMediaImageRequest('', ROOT), null);
  assert.equal(resolveMediaImageRequest('   ', ROOT), null);
  assert.equal(resolveMediaImageRequest(MEDIA, ROOT), null);
});
