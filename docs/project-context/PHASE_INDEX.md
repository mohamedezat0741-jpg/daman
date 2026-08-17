# DAMAN POS — PHASE INDEX (Mobile Knowledge / MKI ledger)

Compact ledger of the Mobile Knowledge (MKI) chain and supplier phases. Commits are the tagged commit for each phase. `_FULL` phases are real implementation commits; earlier phases are largely tag-only stable markers.

| Phase | Commit | Tag (suffix of `DAMAN_MOBILE_KNOWLEDGE_…`) | Verdict | Scope | Notes |
|---|---|---|---|---|---|
| MKI-3 | `8ab89255` | `DESIGN_SKELETON_MKI3_STABLE` | PASS | Source-adapter skeleton | Offline manual JSON/CSV; online off |
| MKI-4A | `a40861ed` | `SCHEMA_MKI4A_STABLE` | PASS | Knowledge schema | Foundation for profiles |
| MKI-4B | `f7611414` | `IMPORTER_SERVICE_MKI4B_STABLE` | PASS | Importer service | preview→approve, in-memory session |
| MKI-4C | `7e44d138` | `IMPORTER_BRIDGE_MKI4C_STABLE` | PASS | Importer IPC | compatibility.manage; actor from session |
| MKI-4D | `91f849b8` | `IMPORTER_UI_MKI4D_STABLE` | PASS | Importer UI | preview UI |
| MKI-5A | `e73d04e4` | `SEARCH_SERVICE_MKI5A_STABLE` | PASS | Search service | SELECT-only |
| MKI-5B | `94297ed2` | `SEARCH_BRIDGE_MKI5B_STABLE` | PASS | Search IPC | compatibility.view |
| MKI-5C | `53376c1f` | `SEARCH_UI_MKI5C_STABLE` | PASS | Search UI | read-only |
| MKI-6A | `53376c1f` | `PRODUCT_LINKING_AUDIT_MKI6A_STABLE` | PASS | Link audit | design |
| MKI-6B | `0129f4e5` | `PRODUCT_LINK_SERVICE_MKI6B_STABLE` | PASS | Link service | writes only link table |
| MKI-6C | `5e3dd169` | `PRODUCT_LINK_BRIDGE_MKI6C_STABLE` | PASS | Link IPC | products.view/edit; confirm:true |
| MKI-6D | `1df62f74` | `PRODUCT_LINK_UI_MKI6D_STABLE` | PASS | Link UI | click-gated |
| MKI-7A | `1df62f74` | `RUNTIME_CLOSURE_MKI7A_STABLE` | PASS | Runtime closure | — |
| MKI-7B | `9a99e956` | `STARTER_DATA_MKI7B_STABLE` | PASS | Starter data | controlled pack |
| MKI-8A | `48303990` | `UX_DATA_AUDIT_MKI8A_STABLE` | PASS | UX/data audit | hardened guard |
| MKI-8B | `81104511` | `SEARCH_CARDS_MKI8B_STABLE` | PASS | Search cards | UI |
| MKI-8C | `0be1b30a` | `PROFILE_VIEW_MKI8C_STABLE` | PASS | Profile view | UI |
| MKI-8D | `6b1ee16a` | `SIMILAR_COMPARE_MKI8D_STABLE` | PASS | Similar/compare | UI |
| MKI-8E | `41c136ed` | `VALUE_PACK_MKI8E_STABLE` | PASS | Value pack | enriched data |
| MKI-8F3 | `953440d2` | `COMPAT_BRIDGE_SERVICE_MKI8F3_STABLE` | PASS | Compat bridge svc | SELECT-only |
| MKI-8F4 | `c314f3c7` | `COMPAT_BRIDGE_IPC_MKI8F4_STABLE` | PASS | Compat bridge IPC | compatibility.view |
| MKI-8F5 | `22c0a69d` | `COMPAT_ACCESSORIES_UI_MKI8F5_STABLE` | PASS | Compat accessories UI | read-only |
| MKI-8F6/F7/F8/8G | `b5fdbbea` | `COMPAT_SEED_MKI8F6` / `DEV_DB_COMPAT_IMPORT_MKI8F7` / `COMPAT_IMPORT_ROLLBACK_MKI8F8` / `COMPATIBILITY_CLOSURE_MKI8G` | PASS | Compat seed/import/rollback/closure | governed stays in Studio |
| MKI-9A | (audit) | — | PASS_MKI9A | Accessory intelligence audit | no tag |
| MKI-9B | `b5fdbbea` | `ACCESSORY_SCHEMA_DESIGN_MKI9B_STABLE` | PASS | Accessory schema design | — |
| MKI-9C | `86376120` | `ACCESSORY_SCHEMA_MKI9C_STABLE` | PASS | Migration 122 | 6 tables + history |
| MKI-9D | `d23affd7` | `ACCESSORY_FACT_IMPORTER_MKI9D_STABLE` | PASS | Fact importer | approve-gated |
| MKI-9E | `39383a7b` | `ACCESSORY_MATCHING_MKI9E_STABLE` | PASS | Matching service | SELECT-only |
| MKI-9F | `d7498beb` | `ACCESSORY_MATCHING_BRIDGE_MKI9F_STABLE` | PASS | Matching IPC | read-only |
| MKI-9G | `37c79f32` | `ACCESSORY_INTELLIGENCE_UI_MKI9G_STABLE` | PASS | Accessory UI | read-only |
| MKI-9H | `d5fcc4f8` | `ACCESSORY_INTELLIGENCE_SEED_MKI9H_STABLE` | PASS | Seed pack | controlled |
| MKI-9I | `d5fcc4f8` | `ACCESSORY_INTELLIGENCE_DEV_DB_IMPORT_MKI9I_STABLE` | PASS | Dev-DB import | tag-only; 13 seed rows |
| MKI-9J | `d5fcc4f8` | `ACCESSORY_INTELLIGENCE_CLOSURE_MKI9J_STABLE` | PASS | Closure/safety drill | — |
| MKI-10A | `d5fcc4f8` | `SOURCE_ACQUISITION_AUDIT_MKI10A_STABLE` | PASS_MKI10A | Source acquisition audit | tag-only design |
| **MKI-10B_FULL** | `87e7460e` | `SOURCE_ACQUISITION_COMPLETE_MKI10B_FULL_STABLE` | PASS | Source acquisition pipeline | analyzer+parsers+routes+IPC+UI; 229 subtests |
| **MKI-11A_FULL** | `edf4c87e` | `SUPPLIER_ONBOARDING_MKI11A_FULL_STABLE` | PASS | Supplier onboarding wizard | migration 123; 260 subtests |
| **MKI-12A_FULL** | `5958b94a` | `REAL_SUPPLIER_PILOT_MKI12A_FULL_STABLE` | PASS | Real supplier pilot + quality | 282 subtests; conflict detection |
| **MKI-13A_FULL** | `41a97f4c` | `SUPPLIER_QUALITY_DASHBOARD_MKI13A_FULL_STABLE` | PASS | Quality dashboard (read-only) | 301 subtests; current HEAD |
| Context Pack | (this commit) | `DAMAN_POS_MASTER_CONTEXT_PACK_STABLE` | PASS | Docs consolidation | project-context/ knowledge base |

**Next (proposed, needs approval):** MKI-14A — Production Supplier File Onboarding / Real Data Acceptance Batch.
