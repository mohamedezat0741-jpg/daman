# SCALE-02 — Real Mass Data Closure Evidence

This document is the tracked, immutable record that the DAMAN POS Global Mobile Catalog **SCALE-02** real-mass-data
gates were met on **real, public, attributable supplier-feed data**. It embeds no raw feed content, no contacts and
no Dev DB data — only aggregate results plus the names and SHA-256 hashes of the (gitignored) runtime artifacts.

## Identity

| Field | Value |
|---|---|
| Final HEAD | `d392061b` |
| Stable tag | `DAMAN_GLOBAL_MOBILE_CATALOG_SCALE_02_REAL_MASS_DATA_STABLE` |
| Tag target commit | `d392061b57c89fc553f0aa8a22b0d8bc8e41cefe` |
| Collection window | SCALE-02D feed import **2026-08-02**; SCALE-02E endpoint discovery **2026-08-03T07:34:07** |

## Final gate ledger

| Gate | Required | Actual | Pass |
|---|---|---|---|
| Public endpoints discovered | ≥ 40 | **46** | ✅ |
| Usable public endpoints | ≥ 25 | **26** | ✅ |
| Real feeds imported | ≥ 20 | **23** | ✅ |
| Real unique products | ≥ 2,000 | **21,304** | ✅ |
| Real supplier fitment claims | ≥ 10,000 | **447,452** | ✅ |
| Canonical-resolved claims | ≥ 5,000 | **116,658** | ✅ |
| Real unique compatibility edges | ≥ 5,000 | **116,658** | ✅ |
| Tier-3 supplier-feed VERIFIED edges | 0 | **0** | ✅ |
| Synthetic records | 0 | **0** | ✅ |
| Fabricated records | 0 | **0** | ✅ |
| Dev DB writes | 0 | **0** | ✅ |

## Actual vs projected separation

All figures above are **ACTUAL**: real products downloaded from public feeds, real Tier-3 supplier claims extracted,
and real compatibility edges created only where a claimed model resolves to a canonical device. No **PROJECTED**
estimate (e.g. the SCALE-02B/-02C planning estimates in the acquisition plan) and no **UNVERIFIED** candidate figure
is included in any actual total. Projected and unverified quantities live only in the separately-labelled planning
artifacts and are never summed into these results.

## Public endpoints and dedup semantics

- Total discovered endpoints: **46** = 27 (SCALE-02D) + 19 (SCALE-02E new, distinct).
- SCALE-02E probed 44 candidate endpoint URLs; **19** returned real product JSON (HTTP 200 + ≥1 product) on a
  distinct attributable store domain not already discovered.
- **Discovery semantics:** an endpoint is only counted from an HTTP response actually observed for a concrete,
  requested public feed URL (Shopify `products.json` / WooCommerce Store API). Failures were recorded, never counted
  (403 / 404 / timeout / 200-without-products).
- **Dedup semantics:** candidates are collapsed to one organization by **registrable domain** computed on the
  **post-redirect final URL** (handling 3-label suffixes such as `.com.au`, `.co.uk`). Multiple endpoint URLs of the
  same underlying store count once (e.g. the duplicate `benks.com` listing was deduped). No guessed domains, no
  invented URL patterns, no marketplace search pages, no redirects to an existing store.

## Imported feeds and volume totals

- Real feeds imported: **23**.
- Real unique products: **21,304**.
- Real supplier fitment claims (per expanded model token): **447,452**.
- Canonical-resolved claims: **116,658**.
- Real unique compatibility edges (after dedup): **116,658**.

## Edge-status distribution

| Dimension | Distribution |
|---|---|
| `compatibility_level` | `UNKNOWN_MISSING_DATA`: 116,658 |
| `verification_status` | `UNVERIFIED`: 116,658 |
| `strongest_evidence_tier` | `TIER_3_SUPPLIER_FITMENT_CLAIM`: 116,658 |
| `compatibility_type` | `CASE_FIT`: 93,543 · `DISPLAY_MODULE_FIT`: 19,345 · `SCREEN_PROTECTOR_FIT`: 2,243 · `PART_FIT`: 1,527 |
| `part_category` | `case_accessory_supplier`: 93,543 · `display_module_supplier`: 19,345 · `hydrogel_template_system`: 2,215 · `spare_parts_catalog`: 1,527 · `screen_protector_supplier`: 28 |

Per-supplier-organization edge counts are in the gitignored `sc02d_edge_status_audit.xlsx` (hash below).

- **Tier-3 supplier-feed VERIFIED edges: 0** (`supplier_feed_only_verified_exact` = 0, `supplier_feed_only_verified_compatible` = 0, `invalid_tier3_promotions` = NONE). Every edge is fail-closed: it exists only where a claimed model resolves to a canonical device.
- Canonical device count: **263** (unchanged).

## Integrity counts

| Count | Value |
|---|---|
| Synthetic records added | 0 |
| Fabricated records | 0 |
| Dev DB writes | 0 |
| Dev DB `device_models` (before/after) | 15 / 15 |
| Dev DB `mobile_device_profiles` (before/after) | 15 / 15 |

## Tests

| Suite | Passed | Skipped |
|---|---|---|
| Focused SCALE-02E + SCALE-02D | 25 | 0 |
| Full mobile-catalog suite | 693 | 1 |

## Replay

- Current canonical replay: **canonical devices 263**, all replay gates pass.
- SCALE-02D pagination is deterministically replayed by the focused pagination tests (injected fetch): short-page
  terminal, WooCommerce `X-WP-TotalPages`/`X-WP-Total`, duplicate-page loop fail-closed, restricted-run
  non-overwrite.

## Parser / collector versions

| Component | Identity |
|---|---|
| Raw evidence identity model | SCALE-01B (three-identifier: content_hash / evidence_identity_id / collection_snapshot_id) |
| Raw-lake writer tag | `scale02c` / `pub-01` |
| Public-feed intake | `public_feed_intake.py` (SCALE-02D hardened: per-token Tier-3 claims, variant identity, semantic `compatibility_type`, spec-strip, fail-closed `UNKNOWN_MISSING_DATA`) |
| Public-feed pagination | `public_feed_pagination.py` (SCALE-02D: Shopify + WooCommerce Store API, retry/backoff, loop detection, partial-import) |
| Endpoint discovery | `sc02e_endpoint_discovery.py` / `run_sc02e.py` (SCALE-02E) |
| Model expansion | `model_expansion.py` (Pro+ preserved, 4G/5G distinct) |
| Canonical resolver | `v70/model_alias_resolver.py` |
| Code commits | SCALE-02D `dda4af9b`; SCALE-02E `d392061b` (HEAD) |
| Runtime | Python 3.11.9 |

## Runtime artifacts — names and SHA-256 (contents remain gitignored)

Gate reports:

```
8ee28fa5c61597213b0ed1543202fa34ab1146207a82ad4192e72d91df9ceb26  sc02d_actual_gate_report.json
f29ef0c154032ab78fcaa2547a7c4245cdf717fd1ebacb2d832c6841f6e2192c  sc02e_endpoint_gate_report.json
```

Review workbooks:

```
04f186b3cc8fdcc6c2502169b7553900ba11ed71002d362dc546183423054e53  sc02d_edge_status_audit.xlsx
8576ced140ab68034bd0056f8ec17cffb0c8c567ce50bae0bfd3bc24020c6411  sc02d_source_pagination_audit.xlsx
5b65994104fe82058bf68e881137cb11bc8e94a833e98d51fc7dc74bcb6e8bf8  sc02d_duplicate_products.xlsx
e4c43c5ff82955004067d3c274ca1d84d9ecbe727aba7b810d50fcde5d22bba5  sc02d_part_variant_conflicts.xlsx
aee986d5c609bbdb7dceabe5e43169d04b38ded19b4abaa551796117b189d22b  sc02d_high_claim_products.xlsx
4d70f59f3c3b7ff55e27bc326d0269dfb61db645462ccefbdb6215d7e0a7db33  sc02d_unresolved_models.xlsx
98fc1ed58fd003b60832b593ff2b578c78bc723159cf64934a9e6fbb5e6fbd21  sc02d_source_failures.xlsx
230591783ea5c92c628c8ee1d8f19a99d00e3318a702c2e173f30a2b2f7a2ba1  sc02e_new_endpoint_discovery.xlsx
e235c93b0716ee6b9c5ddb9f16e6128c86457b73f700f1f8cd472acee7607d22  sc02e_duplicate_endpoint_review.xlsx
```

All of the above live under the gitignored runtime path `data/mobile-catalog-source-acquisition/`. Downloaded feed
pages and merged feeds live under the gitignored `data/mobile-catalog-public-inbox-02d/`.

## Reproducibility statement

Raw downloaded feeds, merged feed caches, per-page caches, contact data and all runtime gate/review reports are
**gitignored and never committed** — only their SHA-256 hashes are recorded here. Because the sources are live public
storefront endpoints, an exact byte-for-byte re-collection is not guaranteed (see limitations); reproduction is by
re-running the tracked collectors (`run_sc02d.py`, `run_sc02e.py`) against the same public endpoints, then comparing
the regenerated runtime reports against the hashes above. The tracked code, tests and this evidence document are the
durable, reviewable record; the hashes bind this document to the specific runtime artifacts produced at closure.

## Known limitations

- **Supplier claims are not technical verification.** Every imported edge is a Tier-3 supplier *fitment claim*, not a
  measured connector/pin-count/pinout/flex match. Claims are never auto-promoted to VERIFIED.
- **`UNKNOWN_MISSING_DATA` remains unverified.** All 116,658 edges carry `compatibility_level =
  UNKNOWN_MISSING_DATA` / `verification_status = UNVERIFIED`. They indicate a claimed fit whose technical evidence is
  absent — not a confirmed compatibility.
- **External public feeds may change or disappear.** Storefront catalogs, product sets and endpoint availability can
  change at any time; discovered endpoints and product/claim/edge counts reflect the collection window recorded above
  and may differ on re-collection.
