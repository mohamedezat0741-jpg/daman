// GMC Phase 03R — deterministic mobile-compatibility read-model release step.
//
// Builds the derived read model from the SCALE-02 source artifacts, then validates device/product/edge counts and
// the source-input SHA-256 fingerprints against the values locked at the SCALE-02 real-mass-data STABLE tag. The
// runtime DB is NEVER committed (data/ is gitignored); this step (re)produces and verifies it for packaging.
//
// Modes:
//   --ensure  build if missing (idempotent); soft — warns but exits 0 when inputs are absent (dev keeps its
//             graceful empty-state).
//   --verify  validate the existing read model only; nonzero if missing or corrupt.
//   --strict  build (must succeed) + verify; nonzero on missing/corrupt/inputs-absent. Used by release packaging.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(process.cwd());
const DB = path.join(ROOT, 'data', 'mobile-catalog-readmodel.db');
const BUILDER = path.join(ROOT, 'scripts', 'mobile-catalog', 'readmodel', 'build_read_model.py');
const EDGES = path.join(ROOT, 'data', 'mobile-catalog-source-acquisition', 'sc02d_edges.json');
const CANON = path.join(ROOT, 'data', 'mobile-catalog-research', 'global-collector-v6-7', 'canonical_devices.jsonl');

// Reference values locked at DAMAN_GLOBAL_MOBILE_CATALOG_SCALE_02_REAL_MASS_DATA_STABLE (d392061b).
const EXPECTED = {
  canonical_devices: 263,
  parts: 28999,
  edges: 116658,
  unresolved_models: 1584,
  edges_source_sha256: '6d3add04b81ee6f64fe8b6d7e6a0e03723e788f043a96a8a045e2771cfb5aa10',
  canonical_source_sha256: 'cd8e211cd62eccf7ee0639327474d96d0b2e17be392aba3fdf7beca6d19971fc',
};

function sha256File(p) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
}

function pythonCmd() {
  for (const c of ['python', 'python3', 'py']) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0 || (r.stdout || r.stderr || '').toLowerCase().includes('python')) return c;
  }
  return null;
}

function build() {
  if (!fs.existsSync(EDGES) || !fs.existsSync(CANON)) {
    return { built: false, reason: 'source_artifacts_absent' };
  }
  const py = pythonCmd();
  if (!py) return { built: false, reason: 'python_unavailable' };
  const r = spawnSync(py, [BUILDER], { encoding: 'utf8', cwd: ROOT });
  if (r.status !== 0) return { built: false, reason: `builder_failed:${(r.stderr || '').slice(0, 200)}` };
  return { built: true };
}

function verify() {
  if (!fs.existsSync(DB)) return { ok: false, problems: ['read_model_missing'] };
  const problems = [];
  let counts = {};
  let meta = {};
  try {
    const db = new DatabaseSync(DB, { readOnly: true });
    meta = Object.fromEntries((db.prepare('SELECT key, value FROM meta').all()).map((r) => [r.key, r.value]));
    for (const t of ['devices', 'parts', 'edges', 'unresolved']) {
      counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    }
    // no Tier-3 edge may be VERIFIED (fail-closed). Exact matches only — 'UNVERIFIED' must NOT count.
    const verified = db.prepare("SELECT COUNT(*) AS n FROM edges WHERE verification_status = 'VERIFIED' OR compatibility_level IN ('VERIFIED_EXACT','VERIFIED_COMPATIBLE')").get().n;
    db.close();
    if (counts.devices !== EXPECTED.canonical_devices) problems.push(`devices ${counts.devices}!=${EXPECTED.canonical_devices}`);
    if (counts.parts !== EXPECTED.parts) problems.push(`parts ${counts.parts}!=${EXPECTED.parts}`);
    if (counts.edges !== EXPECTED.edges) problems.push(`edges ${counts.edges}!=${EXPECTED.edges}`);
    if (counts.unresolved !== EXPECTED.unresolved_models) problems.push(`unresolved ${counts.unresolved}!=${EXPECTED.unresolved_models}`);
    if (verified !== 0) problems.push(`tier3_verified_edges=${verified}`);
    if (meta.edges_source_sha256 !== EXPECTED.edges_source_sha256) problems.push('edges_source_sha256_mismatch');
    if (meta.canonical_source_sha256 !== EXPECTED.canonical_source_sha256) problems.push('canonical_source_sha256_mismatch');
  } catch (e) {
    problems.push(`open_failed:${String(e).slice(0, 160)}`);
  }
  const readModelSha = fs.existsSync(DB) ? sha256File(DB) : null;
  return { ok: problems.length === 0, problems, counts, readModelSha, meta };
}

function main() {
  const mode = process.argv[2] || '--verify';
  if (mode === '--ensure' || mode === '--strict') {
    if (!fs.existsSync(DB) || mode === '--strict') {
      const b = build();
      if (!b.built) {
        const msg = `[read-model] build skipped/failed: ${b.reason}`;
        if (mode === '--strict') { console.error(msg + ' (strict -> failing release)'); process.exit(2); }
        console.warn(msg + ' (soft -> continuing; app will show empty-state until the read model is built)');
        process.exit(0);
      }
    }
  }
  const v = verify();
  console.log(JSON.stringify({ mode, ok: v.ok, counts: v.counts, readModelSha: v.readModelSha, problems: v.problems }, null, 2));
  if (mode === '--ensure') process.exit(0);            // soft: never block dev/build on verification
  process.exit(v.ok ? 0 : 3);
}

main();
