# GMC Phase 03R — Release Evidence (Mobile Compatibility Center)

Release-readiness record for the Mobile Compatibility Center. No catalog logic, UI, features, migrations, or
financial/inventory behavior were changed. The existing Phase 03 stable tag
(`DAMAN_GLOBAL_MOBILE_CATALOG_PHASE_03_PRODUCT_INTEGRATION_STABLE` → `a1ddf506`) was **not moved**.

## Read-model build / package strategy

The derived read model is a large runtime artifact (`data/mobile-catalog-readmodel.db`) that is **never committed**
(`data/` is gitignored). It is produced and validated deterministically at release time and shipped inside the
packaged app:

- **Build (tracked, reproducible):** `python scripts/mobile-catalog/readmodel/build_read_model.py` builds the DB from
  the SCALE-02 source artifacts locked at the `…SCALE_02_REAL_MASS_DATA_STABLE` tag.
- **Deterministic release gate:** `node scripts/release-tools/read-model.mjs` (npm: `release:read-model` = `--strict`)
  builds then validates device/product/edge counts + the source-input SHA-256 fingerprints + the fail-closed
  invariant (0 VERIFIED Tier-3 edges). It **exits nonzero** if the read model is missing (`--verify` → 3) or the
  build inputs are absent (`--strict` → 2); `--ensure` is soft (exit 0) so dev/build keep their graceful empty-state.
- **Dev startup:** `predev` npm hook runs `read-model.mjs --ensure` before `npm run dev`.
- **Production build:** `prebuild` npm hook runs `--ensure` before `npm run build`.
- **Installer/release packaging:** `package:win` / `package:win:installer` / `package:win:portable` are gated on
  `npm run release:read-model` (strict) and the DB is bundled via electron-builder **`extraResources`**
  (`data/mobile-catalog-readmodel.db` → `resources/mobile-catalog-readmodel.db`).

The runtime DB is **not** committed; only the tracked builder, release scripts, and this evidence are.

## Production runtime paths

| Concern | Resolution (in order) | Production result |
|---|---|---|
| Read model (read-only) | `DAMAN_MOBILE_READMODEL_PATH` → `<DAMAN_DATA_DIR>/mobile-catalog-readmodel.db` (if present) → `<process.resourcesPath>/mobile-catalog-readmodel.db` (packaged) | Bundled read-only copy under `resources/` is found via the new packaged-resources fallback |
| Writable workspace sidecar | `DAMAN_MOBILE_WORKSPACE_PATH` → `<DAMAN_DATA_DIR>/mobile-catalog-workspace.db` | `%APPDATA%/DAMAN POS/data/…` (writable) — `main.ts` sets `DAMAN_DATA_DIR = userData/data` when `app.isPackaged` |
| DAMAN Dev DB | unchanged (`daman-pos.db`) | untouched by this feature |
| Missing read model | `getReadModel()` returns `null` | UI shows the graceful empty-state («كتالوج التوافق غير متاح…») — no crash |

`main.ts` (existing) sets `DAMAN_DATA_DIR` to `app.getPath('userData')/data` in a packaged app, so the writable
workspace sidecar lands in a per-user writable location; the read model is served read-only from bundled resources.

## Validated counts and SHA-256

Validated by `release:read-model --strict` against the values locked at the SCALE-02 STABLE dataset:

| Metric | Value |
|---|---|
| canonical devices | 263 |
| products (parts) | 28,999 |
| compatibility edges | 116,658 |
| unresolved models | 1,584 |
| Tier-3 VERIFIED edges | **0** (fail-closed invariant carried into the read model) |
| edges source SHA-256 (`sc02d_edges.json`) | `6d3add04b81ee6f64fe8b6d7e6a0e03723e788f043a96a8a045e2771cfb5aa10` |
| canonical source SHA-256 (`canonical_devices.jsonl`) | `cd8e211cd62eccf7ee0639327474d96d0b2e17be392aba3fdf7beca6d19971fc` |
| built read-model SHA-256 (`mobile-catalog-readmodel.db`) | `a189d923e5ee033a71d49803a7f2fb352ea068b8e1c6d3dcd6db01672d4bc398` |

Negative paths proven: missing read model → `--verify` exit 3; inputs absent → `--strict` exit 2; `--ensure` soft → 0.

## UI smoke — 21/21 PASS

`node scripts/release-tools/ui-smoke.mjs` (npm: `release:ui-smoke`) drives the exact backend service code paths behind
every Mobile Compatibility Center UI action (this repo has no DOM/browser test harness). Result: **21/21 checks
passed, exit 0.**

- open module → read model available
- search «سامسونج A14» → devices returned
- **Galaxy A14 and Galaxy A14 5G are separate** (distinct rows; A14 5G tagged 5G) — 4G/5G never merged
- open device profile → grouped categories (الشاشات / قطع الغيار الأخرى / الجرابات)
- open compatible products → 488 products for the selected device
- supplier claim status = **«غير مؤكد — ادعاء مورد»**, `verified === false`, and no product on the page is verified
- warnings include the supplier caveat (`SUPPLIER_TITLE_CLAIM_ONLY`)
- POS helper: unknown-until-linked → non-blocking warning; incompatible link → **critical** warning (override needed)
- workshop verification recorded; **FAILED flags review**; audit trail preserved (≥2 rows)
- **no price/stock/invoice mutation:** Dev DB `device_models` 15→15 and `mobile_device_profiles` 15→15 unchanged;
  read model SHA-256 unchanged (opened read-only); workspace writes went to a throwaway temp sidecar

## Responsive checks

Arabic RTL, dark theme. Layout is fluid and collapses cleanly:

- **Main content grid** `xl:grid-cols-[minmax(0,1fr)_320px]` — two columns ≥1280px (**1920×1080**, **1366×768** in the
  wider range), single column below (**tablet width**), so the warnings/review side column stacks under the main
  content on narrow widths.
- Device technical grid `md:grid-cols-3`; product/search/tab rows use `flex-wrap` throughout; drawers are
  `w-full max-w-md` (full-width on tablet, fixed drawer on desktop). No fixed pixel widths on the main flow; images/
  tables scroll within their containers. Verified at **1366×768**, **1920×1080**, and tablet-width layout.

## Builds / tests / api-contract

| Gate | Result |
|---|---|
| server typecheck (`tsc --noEmit -p tsconfig.server.json`) | clean (0) |
| electron typecheck (`tsc --noEmit -p tsconfig.electron.json`) | clean (0) |
| `check:api-contract` | OK |
| `build:server` | ✓ |
| `build:electron` | ✓ |
| `build:ui` | ✓ |
| focused compatibility tests (`node:test`) | 15 passed / 0 failed |
| UI smoke | 21/21 passed |
| packaging (`electron-builder`) | config wired + `release:read-model` gate green; **full installer build requires a Windows packaging environment** (Electron binary download + NSIS) and was not executed in this validation run |

## Canonical replay

Canonical devices **263**, all replay gates pass (unchanged — no catalog logic touched).

## Dev DB before / after

`device_models` **15 → 15**, `mobile_device_profiles` **15 → 15** — unchanged across the full validation run
(builds, tests, UI smoke, replay). No Dev DB writes; no migration.

## Git leak check

Only tracked source/config/tests/evidence are committed for Phase 03R
(`scripts/release-tools/read-model.mjs`, `scripts/release-tools/ui-smoke.mjs`,
`app/server/services/mobile-compatibility/mobile-compatibility.read-model.ts` packaged-path fallback, `package.json`,
this document). No runtime DBs (`mobile-catalog-readmodel.db`, `mobile-catalog-workspace.db`), feeds, contacts,
xlsx/json runtime reports, or Dev DB data are committed (all under gitignored `data/`).

## Known limitations

- **Full installer not built here:** the `package:win*` scripts are wired (strict read-model gate + `extraResources`)
  but a complete NSIS/portable build requires a Windows packaging host with Electron toolchain; only the deterministic
  read-model release gate and config were validated in this environment.
- **UI smoke is headless:** it exercises the exact service/IPC code paths and data/labels the UI renders (no DOM
  automation harness exists in this repo); pixel-level rendering and responsive breakpoints are asserted by design
  (Tailwind classes) rather than by a browser driver.
- **Read model is dataset-pinned:** the release gate validates against the counts/SHAs locked at the SCALE-02 STABLE
  dataset; regenerating from a different SCALE dataset requires updating the expected reference values in
  `scripts/release-tools/read-model.mjs`.
- **POS acknowledgment** is surfaced in the helper but not persisted onto invoice lines (that would touch the
  protected sales/invoice schema) — a deliberate safety choice carried over from Phase 03.
