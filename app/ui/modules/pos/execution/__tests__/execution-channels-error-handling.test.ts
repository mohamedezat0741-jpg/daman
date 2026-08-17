import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 88 guard: the service-machines overview load must not silently swallow failures.
// Source-content checks only — imports no production module, never runs the component.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from execution-channels guard');
}

const src = readFileSync(
  resolve(repoRoot(), 'app/ui/modules/pos/execution/ExecutionChannelsSheet.tsx'),
  'utf8',
);

test('ExecutionChannelsSheet has no silent empty catch block', () => {
  assert.doesNotMatch(src, /catch\s*\{\s*\}/, 'a bare "catch {}" must not silently swallow errors');
});

test('service-machines overview failure is logged and tracked in state', () => {
  assert.match(src, /console\.warn\([^)]*service machines/i, 'must console.warn on overview load failure');
  assert.match(src, /machinesOverviewError/, 'must track an overview error state');
  assert.match(src, /setMachinesOverviewError\(true\)/, 'must set the error state on failure');
  assert.match(src, /setMachinesOverviewError\(false\)/, 'must clear the error state on success');
});

test('a safe fallback notice is shown when overview fails with no machines', () => {
  assert.match(src, /machinesOverviewError && machines\.length === 0/, 'fallback must gate on error + empty machines');
  assert.match(src, /تعذر تحميل حالة أجهزة الصيانة الآن/, 'must render a safe fallback message');
});
