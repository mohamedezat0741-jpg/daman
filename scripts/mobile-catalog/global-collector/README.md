# GMC — Global Official Mobile Catalog Collector

Universal, brand-agnostic official-image + specification collector. Turns the proven Samsung packshot approach into an
engine that works for any brand via adapters. **Research candidates only** — it never writes the Dev DB, never touches
products/stock/price/POS, and never auto-approves anything.

## Architecture (`scripts/mobile-catalog/global-collector/`)
- `collector_core.py` — types, adapter interface + registry, model/SKU tokenization, the governance choke point.
- `image_validator.py` — **fail-closed** image validation (sha256 + perceptual hash + dims, exact model/SKU binding,
  lifestyle/camera-sample/mismatch rejection, cross-device duplicate detection).
- `specification_normalizer.py` — pure field normalization; never invents a missing value.
- `evidence_writer.py` — JSONL/CSV evidence outputs.
- `checkpoint_manager.py` — per-device checkpoints; `--resume` / `--retry-failed`; one failure never aborts the batch.
- `excel_exporter.py` — `DAMAN_Global_Mobile_Catalog_Batch1.xlsx` with 9 sheets (Dashboard, Device_Master,
  Product_Images [embedded accepted images], Specifications, Evidence, Missing_Data, Image_Review, Collection_Errors,
  Governance).
- `collection_engine.py` — drives one device: browse (Playwright) → validate images → extract specs → classify.
- `global_collector.py` — CLI orchestrator.
- `brands/samsung.py`, `brands/apple.py`, `brands/xiaomi.py` — official-host adapters (Xiaomi covers Redmi/POCO).
  Adding a brand = one adapter + `registry.register(...)`; the core never changes.

## CLI
```
python global_collector.py --input <master.xlsx> --out <batch_dir> \
  [--brand Samsung|Apple|Xiaomi] [--priority P1] [--limit N] \
  [--resume] [--retry-failed] [--images-only] [--specs-only] [--headed|--headless]
```

## Official sources only
- Samsung: `samsung.com`, `images.samsung.com` (P6PIM). Apple: `apple.com`, `cdn-apple.com`. Xiaomi/Redmi/POCO:
  `mi.com`, `appmifile.com`, `mi-img.com`. Stores / review sites are never a primary source.
- A direct-HTTP 403 does not end the audit — the engine retries via Playwright browser navigation and browser assets.

## Result classification (never fabricated)
`collected` (accepted exact/gallery official image) · `blocked` (source refused / anti-bot) · `missing` (reached
source, no exact official asset) · `review_required` (duplicate image / ambiguous identity).

## Governance
Every row starts and stays `human_identity_approved=false`, `human_fields_approved=false`, `human_import_approved=false`,
`production_db_approved=false`. Approval is never derived from eligibility, tests, or a successful run. A device is a
`ready candidate` only with an accepted official image — human approval still stays false.

## Real audit-10 results (live, honest)
| group | collected | review_required | missing | blocked | note |
|---|---|---|---|---|---|
| Samsung | 0 | 0 | 10 | 0 | catalog `official_source_url` is a category page (`/all-smartphones/`), not per-model → no exact packshot |
| Apple | **2** | 1 | 7 | 0 | real official gallery images collected; duplicate compare-page asset correctly flagged for review |
| Xiaomi | 0 | 0 | 0 | 10 | `mi.com` anti-bot 403 even via Playwright → honestly blocked |

Outputs (gitignored): `data/mobile-catalog-research/global-batch-1/…` (device_records.jsonl, specifications.csv,
image_evidence.csv, field_evidence.csv, collection_report.json, failed_items.json, review_required.json,
duplicate_image_report.json, official_images/, checkpoints/, DAMAN_Global_Mobile_Catalog_Batch1.xlsx).

## Tests
`python -m unittest __tests__.test_collector` — 20 fixture tests (SKU/model binding, lifestyle/camera/mismatch/
duplicate/no-bytes rejection, adapter host rules, normalizer, checkpoint resume/integrity, governance never-approved,
and a source guard proving no DB/product/stock/price/POS access and no auto-approval).
