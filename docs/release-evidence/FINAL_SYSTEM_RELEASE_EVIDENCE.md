# DAMAN POS — Final System Release Evidence

Final stabilization & release-readiness record for the whole DAMAN POS system. No new features, no broad refactors,
no financial/inventory behaviour changes. Only verified release-gate blockers were fixed, and they were **test/tooling
scripts only** (no product code). Older stable tags were not moved.

## Identity

| Field | Value |
|---|---|
| Branch | `master` |
| Final HEAD | `147462b8` (test/tooling stabilization fixes) |
| Prior HEAD at phase start | `46d373c2` |
| App version | `0.1.0` |
| DB schema / migrations | **121 applied**, last `126_mobile_evidence_requests.sql` (2026-07-19) |
| Prior stable tags (unmoved) | `DAMAN_GLOBAL_MOBILE_CATALOG_SCALE_02_REAL_MASS_DATA_STABLE`, `DAMAN_GLOBAL_MOBILE_CATALOG_PHASE_03_PRODUCT_INTEGRATION_STABLE`, `PHASE29_FULL_SUITE_STABLE_1`, `POS_EXECUTION_STABLE_1`, `PLATFORM_INTELLIGENCE_STABLE_3`, … |

## Verified fixes applied (test/tooling only — no product code)

All release-gate failures were stale harnesses / legacy paths from the repo's move to the `app/` layout. The product
behaviour was already correct; the fixes make the gates run against the current layout:

1. **Returns idempotency** — supplied the now-mandatory `idempotencyKey` in returns harnesses
   (`financial-edge-cases.ts`, `regression.ts`, `e2e-sales-flow.ts`, `e2e-customer-ledger-flow.ts`). The service
   correctly rejects a return without a key (a preserved safety feature); the harnesses were simply stale.
2. **Legacy import/scan paths** — prefixed bare `shared/`, `server/`, `ui/`, `electron/` specifiers/paths with
   `app/` in the phase29 review scripts (`data-consistency-audit.ts`, `authorization-matrix.ts`,
   `role-verification.ts`, `permission-canonicalization.ts`, `frontend-auth-review.mjs`,
   `audit-normalization-review.mjs`, `statement-clarity-review.mjs`); `listTsFiles` now tolerates a missing dir and
   the `read()` helpers resolve bare paths to their `app/` location.

## Test / build matrix (executed — honest results)

| Gate | Result |
|---|---|
| `check:runtime` | pass (ffprobe optional-dep warning only — graceful) |
| `check:api-contract` | OK |
| `check:financial-enforcement` | OK |
| server typecheck (`tsc --noEmit`) | 0 errors |
| electron typecheck (`tsc --noEmit`) | 0 errors |
| `build:server` / `build:electron` / `build:ui` | ✓ / ✓ / ✓ (0 TS errors) |
| `test:financial` | pass |
| `test:financial:matrix` | pass (22 ledger entries) |
| `test:pos-execution` | 36 passed / 0 failed |
| mobile-compatibility `node:test` | 15 passed |
| Mobile Compatibility UI smoke | 21/21 passed |
| `regression` | pass |
| `e2e:critical` (sales, purchase, wallet, service-machine, backup-restore, repair-financial, customer/supplier ledger, adjustment-reconciliation, statement-golden) | 9 flows passed |
| `e2e:backup-restore` | pass |
| `e2e:first-run-migration` | pass |
| `e2e:workforce-payroll` / `e2e:staff-context` | pass / pass |
| `verify:auth` / `verify:roles` / `verify:permissions:canonical` | pass |
| `verify:matrix` | pass — **543 guarded IPC channels, 22 role scenarios** |
| `verify:frontend-auth` / `verify:audit-normalization` / `verify:statement-clarity` | pass |
| `audit:data-consistency` | pass — 0 orphan sale/return/purchase items, 0 orphan inventory balances, 0 orphan images/assets, 0 duplicate primary assets |
| `nightly:integrity:strict` | pass — **integrityViolationCount: 0** |
| **`phase29:gate` (comprehensive)** | **allPassed: true, 20/20 steps** |
| canonical replay | canonical devices 263, all gates pass |
| full mobile-catalog pytest | 693 passed, 1 skipped |

**Skipped:** 1 (mobile-catalog pytest — a single intentionally-skipped case; not reported as passed). No gate was
skipped-and-counted-as-passed.

## Database integrity (Phase 14)

- Dev DB `PRAGMA integrity_check` = **ok**; `foreign_key_check` = **0 violations** (before and after the full run).
- Data-consistency audit (isolated env): **0** orphan/duplicate issues across sale/return/purchase items, inventory
  balances, product images, marketing assets, service-machine reversals.
- Inventory + financial invariants (`nightly:integrity:strict`): **0 violations**.
- No silent DB repair performed.

## Packaging (Phase 12) — artifacts present & structurally verified

Real Windows artifacts exist in `release/` (built 2026-08-07), and packaged resources were verified:

| Artifact | Size | SHA-256 |
|---|---|---|
| `DAMAN POS Setup 0.1.0.exe` (NSIS installer) | 102,332,026 B | `4beb6b79e0329dc303ddda22f28d0a6dc2bdf7bc0e9619ca151917b46378c287` |
| `DAMAN POS 0.1.0.exe` (portable) | 102,104,322 B | `3e83f1619c430b3a6156201f8883c3a0b5e097313ab2cbf779716adc60bfb134` |

`release/win-unpacked/resources/` contains `app.asar` (108.9 MB) **and the bundled read model
`mobile-catalog-readmodel.db` (60.9 MB)** via electron-builder `extraResources` — the packaged read-model path is
present as designed. `release:read-model` gate (deterministic build + count/SHA validation) is wired into `package:win*`.

## Dev DB before / after

`device_models` **15 → 15**, `mobile_device_profiles` **15 → 15**; integrity **ok** throughout. No product / stock /
price / POS / invoice mutation occurred outside isolated test environments (E2E harnesses use `bootstrapIsolatedEnv`).

## Git hygiene / leak check

- Only the 11 test/tooling `scripts/` fixes were committed. Leak check **CLEAN** — no DB, runtime data, `release/`
  artifacts, installers, feeds, or xlsx/json runtime reports staged.
- `data/*.db`, `data/mobile-catalog-readmodel.db`, and `release/` confirmed **gitignored / not tracked**.

## Known limitations / non-blocking notes

- **Live interactive packaged-GUI / installer smoke not executed here:** launching the `.exe` GUI and running the
  NSIS installer / install-over-upgrade require an interactive Windows desktop session and cannot be performed in this
  headless validation environment. The installers **built successfully** and their resources are structurally verified
  (read model + `app.asar` present); a human desktop smoke of first-run, upgrade-preserves-data, and read-model /
  workspace-sidecar paths remains the one manual step before shipping.
- **Optional services** (ffprobe, WhatsApp, AI/assistant, network, read-model) are designed to degrade gracefully;
  `check:runtime` confirms ffprobe-absent is a warning, not a failure.
- **Release-hygiene metadata:** `package.json` has no `author`/`license`/`build.win.icon`. These are cosmetic release
  metadata (no functional or test impact) and were intentionally left unedited under the "no code change without a
  failing gate" constraint; recommend adding before a public release and rebuilding installers.

## Verdict

All executable stabilization gates pass; DB/financial/inventory/permissions/backup-restore/payroll/repair/migration
integrity verified; installers built and resources verified. The only outstanding item is a manual interactive
packaged-GUI/installer desktop smoke.

**PASS_FINAL_SYSTEM_STABILIZATION_RELEASE_READINESS_RESUMED**
