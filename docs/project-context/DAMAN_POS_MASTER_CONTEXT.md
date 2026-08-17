# DAMAN POS — MASTER CONTEXT

> Single source of truth for future Claude/AI sessions. Read this before changing anything.

## 1. Project identity
- **Project:** DAMAN POS — offline-first Windows desktop POS/ERP (Electron + React + TypeScript + SQLite + Zustand + TanStack Query + Zod, RTL Arabic UI).
- **Repo path:** `J:\DAMAN_POS_V8_7_7_WORKFORCE_ROOT_REBUILD`
- **Branch:** `master`
- **Current HEAD:** `41a97f4c25c43b8a4e687e6f557c1167eb0ba8e7`
- **Current stable tag (at HEAD):** `DAMAN_MOBILE_KNOWLEDGE_SUPPLIER_QUALITY_DASHBOARD_MKI13A_FULL_STABLE`
- **Latest completed phase:** MKI-13A_FULL — Supplier Data Quality Dashboard / Production Supplier Rollout
- **Latest final verdict:** `PASS_MKI13A_FULL_SUPPLIER_QUALITY_DASHBOARD_ROLLOUT` (rollout: `READY_FOR_PRODUCTION_SUPPLIER_REVIEW`)
- **Generated:** 2026-07-16

> Note: This pack was requested with an expected base of `5958b94a` (MKI-12A). MKI-13A was subsequently approved and committed, so HEAD is now `41a97f4c`. This document reflects the true latest state through MKI-13A. Scale: ~167 server service files, ~40 UI modules, 123 SQL migrations, large IPC contract in `app/shared/types/ipc.ts`.

## 2. Non-negotiable safety doctrine
- **Audit-first. No guesswork. No AI-generated facts without a source.**
- No auto business execution. No auto Purchase/Sale/Campaign/WhatsApp/Approval execution.
- No direct AI mutation of business data.
- No product creation / update unless a future phase explicitly approves it.
- No stock mutation. No price mutation.
- No POS / sales / purchases / invoices / cashbox / ledger / customer-balance mutation.
- No WhatsApp / campaign / Telegram action unless a phase explicitly approves it.
- No scraping / crawling. No online lookup by default (`MOBILE_KNOWLEDGE_ONLINE_LOOKUP` off; ≤5 req/run cap). No image downloads.
- **Persistence pattern: preview → review → `approve:true` → existing approved service route → audit.**
- **Compatibility Studio remains the ONLY governed compatibility authority.** `governed_compatible` never comes from any other path; no direct writes to `compatibility_profiles` / `device_profile_links` / `product_profile_links` / `product_graph_edges`.
- Source Acquisition, Supplier Onboarding, and the Quality Dashboard **never create products or stock**; price/stock columns are flagged out-of-scope; `supplier_sku` is an external reference only, never a `product_id`.

## 3. Golden execution flow
```
Assistant suggestion
  → Draft
  → Validation
  → Profit / Risk / Permission check
  → User review
  → Explicit approval (approve:true)
  → Existing approved DAMAN POS service execution
  → Audit log
```

## 4. Current major modules
- **POS execution** — one state / cart / execution engine target; unified channel abstraction (cash/wallet/bank/card/machine). Sales/returns are transactional, idempotent, service-layer only; UI never mutates stock/ledger.
- **Products** — catalog; mutated only through governed product/inventory services (out of scope for Mobile Knowledge).
- **WhatsApp Center** — queue/scheduler; skippable via `DAMAN_SKIP_OPTIONAL_STARTUP`; permission-gated; queues only.
- **Marketing** — campaigns queue via the WhatsApp queue; execute is `marketing.manage`-gated; no direct send.
- **Workforce (sales-staff)** — attendance/payroll; cashbox write confined to approved payroll pay path.
- **Feasibility** — analysis module.
- **Assistant Command Center** — read-only intelligence; business actions gated.
- **Compatibility Studio (079/080)** — the governed compatibility authority.
- **Mobile Knowledge (MKI)** — device knowledge center: profiles, search, product links, compatibility bridge.
- **Accessory Intelligence (MKI-9)** — source-backed accessory facts + matching (candidate/needs_review/conflict/unknown; never governed).
- **Source Acquisition (MKI-10B)** — analyze CSV/JSON/XLSX/HTML/TXT → preview → approve-gated route to importers.
- **Supplier Onboarding (MKI-11A)** — supplier profiles + reusable field-mapping templates.
- **Supplier Pilot / Template Library + Quality (MKI-12A/13A)** — multi-supplier pilot, quality scoring, conflict detection, review dashboard.

## 5. Mobile Knowledge chain summary (MKI-3 → MKI-13A)
Every phase is safety-guarded (non-executing source scans + behavioral tests). Governed compatibility always stays in Compatibility Studio.

| Phase | Tag commit | Purpose / what changed |
|---|---|---|
| MKI-3 | `8ab89255` | Source-adapter skeleton + safety guard (offline manual JSON/CSV; online off). |
| MKI-4A | `a40861ed` | Knowledge schema migration (mobile device profiles/images/sources — later 121). |
| MKI-4B | `f7611414` | Importer preview→approve service (in-memory session, approve-gated). |
| MKI-4C | `7e44d138` | Importer IPC bridge (compatibility.manage; actor from session). |
| MKI-4D | `91f849b8` | Importer preview UI. |
| MKI-5A | `e73d04e4` | Read-only search service (SELECT-only). |
| MKI-5B | `94297ed2` | Search IPC bridge (compatibility.view). |
| MKI-5C | `53376c1f` | Read-only search UI. |
| MKI-6A | `53376c1f` | Product-linking audit. |
| MKI-6B | `0129f4e5` | Product↔profile link service. |
| MKI-6C | `5e3dd169` | Product-link bridge (products.view/edit; confirm:true). |
| MKI-6D | `1df62f74` | Product link UI. |
| MKI-7A | `1df62f74` | Runtime closure. |
| MKI-7B | `9a99e956` | Starter knowledge data pack. |
| MKI-8A | `48303990` | UX/data audit; hardened forbidden-key guard. |
| MKI-8B | `81104511` | Search result cards. |
| MKI-8C | `0be1b30a` | Device profile view. |
| MKI-8D | `6b1ee16a` | Similar/compare UX. |
| MKI-8E | `41c136ed` | Value pack (enriched starter data). |
| MKI-8F3 | `953440d2` | Read-only compatibility bridge service (SELECT-only). |
| MKI-8F4 | `c314f3c7` | Compatibility bridge IPC (compatibility.view). |
| MKI-8F5 | `22c0a69d` | Compatible Accessories UI section. |
| MKI-8F6/F7/F8/8G | `b5fdbbea` | Compat seed pack / dev-DB compat import / import rollback / compatibility closure. |
| MKI-9A | (audit, no tag) | Device accessory intelligence audit → `PASS_MKI9A`. |
| MKI-9B | `b5fdbbea` | Accessory schema design. |
| MKI-9C | `86376120` | Accessory Intelligence schema migration (122 — 6 tables). |
| MKI-9D | `d23affd7` | Accessory Fact Importer service (approve-gated; 6 tables + history). |
| MKI-9E | `39383a7b` | Accessory Matching service (SELECT-only; governed only from Studio). |
| MKI-9F | `d7498beb` | Accessory matching IPC/preload (read-only). |
| MKI-9G | `37c79f32` | Accessory Intelligence UI section. |
| MKI-9H | `d5fcc4f8` | Controlled accessory intelligence seed pack. |
| MKI-9I | `d5fcc4f8` | Controlled dev-DB accessory intelligence import (tag-only). |
| MKI-9J | `d5fcc4f8` | Accessory Intelligence closure / safety drill. |
| MKI-10A | `d5fcc4f8` | Source acquisition / supplier import **audit** (tag-only). |
| **MKI-10B_FULL** | `87e7460e` | Source Acquisition complete pipeline (analyzer + parsers + routes + IPC + UI + fixtures). `PASS_MKI10B_FULL_...`. |
| **MKI-11A_FULL** | `edf4c87e` | Supplier Onboarding & Field Mapping Wizard (migration 123, templates, wizard UI). `PASS_MKI11A_FULL_...`. |
| **MKI-12A_FULL** | `5958b94a` | Real Supplier Pilot / Template Library (quality scoring + conflict detection). `PASS_MKI12A_FULL_...`. |
| **MKI-13A_FULL** | `41a97f4c` | Supplier Data Quality Dashboard (read-only review). `PASS_MKI13A_FULL_...`. |

## 6. Latest Mobile Knowledge final state
- Mobile Knowledge phone profiles exist (migration 121).
- Accessory intelligence facts exist (migration 122; 6 tables + history).
- Compatibility bridge exists (read-only over governed Studio tables).
- Compatible Accessories UI exists (read-only).
- Source Acquisition pipeline exists (CSV/JSON/XLSX/HTML/TXT → preview → approve → MKI-9D).
- Supplier Onboarding Wizard exists (supplier profiles + mapping templates; migration 123).
- Supplier Template Library / Pilot Summary exists.
- Quality scoring exists (coverage/safety/status metrics).
- Cross-supplier conflict detection exists (report-level, non-destructive).
- Supplier Quality Dashboard exists (read-only review, MKI-13A).
- Controlled dev-DB pilot passed; **operational readiness: `READY_FOR_REAL_SUPPLIER_FILES_WITH_REVIEW`** (dashboard rollout: `READY_FOR_PRODUCTION_SUPPLIER_REVIEW`).

## 7. Latest commits / tags
- `DAMAN_MOBILE_KNOWLEDGE_SOURCE_ACQUISITION_AUDIT_MKI10A_STABLE` → `d5fcc4f8`
- `DAMAN_MOBILE_KNOWLEDGE_SOURCE_ACQUISITION_COMPLETE_MKI10B_FULL_STABLE` → **`87e7460e`**
- `DAMAN_MOBILE_KNOWLEDGE_SUPPLIER_ONBOARDING_MKI11A_FULL_STABLE` → **`edf4c87e`**
- `DAMAN_MOBILE_KNOWLEDGE_REAL_SUPPLIER_PILOT_MKI12A_FULL_STABLE` → **`5958b94a`**
- `DAMAN_MOBILE_KNOWLEDGE_SUPPLIER_QUALITY_DASHBOARD_MKI13A_FULL_STABLE` → **`41a97f4c`** (current HEAD)

## 8. Current DB / data facts (dev DB — gitignored, never committed)
- DB path: `data/daman-pos.db` (gitignored). Backups `data/daman-pos.*.before.<timestamp>.db` (gitignored).
- Latest backups present: `daman-pos.MKI9I.before.*`, `daman-pos.MKI10B_FULL.before.*`, `daman-pos.MKI11A_FULL.before.*`, `daman-pos.MKI12A_FULL.before.*`, `daman-pos.MKI13A_FULL.before.*`.
- Controlled pilots wrote ONLY allowed tables (accessory-intelligence 6 tables + onboarding 3 tables). Forbidden tables unchanged.
- Known counts (post MKI-12A/13A proofs): `products` = **173** (unchanged throughout), `mobile_device_accessory_requirements` = **17**, `mobile_device_compatibility_facts` = **4**, `mobile_device_accessory_fact_history` = **35**. Onboarding tables populated by the pilot (6 suppliers / 6 templates / audit rows).
- **DB and all backups must remain gitignored and never committed.**

## 9. Current schema map (migrations)
- **079 `retail_intelligence_foundation` / 080 `compatibility_studio_governance_runtime`** — device registry (device_brands/families/models/aliases/variants) + governed Compatibility Studio (`compatibility_profiles`, `device_profile_links`, `product_profile_links`, `product_graph_edges`).
- **121 `mobile_knowledge_foundation`** — `mobile_device_profiles`, `mobile_device_images`, `mobile_device_sources`, `product_mobile_profile_links`, `mobile_accessory_compatibility`.
- **122 `mobile_device_accessory_intelligence`** — `mobile_device_source_facts`, `mobile_device_box_contents`, `mobile_device_accessory_requirements`, `mobile_device_fitment_dimensions`, `mobile_device_compatibility_facts`, `mobile_device_accessory_fact_history`. (`governed_compatible` intentionally NOT a valid scope.)
- **123 `mobile_knowledge_source_acquisition_suppliers`** — `mobile_knowledge_source_suppliers`, `mobile_knowledge_source_mapping_templates`, `mobile_knowledge_source_template_audit`. Metadata only; no money/stock/POS fields.

## 10. Service map (`app/server/services/mobile-knowledge/`)
| Service | Purpose | Read/Write | Safety boundary |
|---|---|---|---|
| `mobile-knowledge-import.service.ts` (4B) | Phone profile import | analyze read-only; approve writes profile layer | approve-gated; no products/stock/price |
| `mobile-knowledge-search.service.ts` (5A) | Device search/profile | SELECT-only | read-only |
| `mobile-knowledge-product-link.service.ts` (6B) | Product↔profile links | writes `product_mobile_profile_links` only | products.edit + confirm:true; no product/stock/price |
| `mobile-knowledge-compatibility-bridge.service.ts` (8F3) | Read governed compat | SELECT-only | read-only; no governed writes |
| `mobile-knowledge-accessory-fact-importer.service.ts` (9D) | Accessory facts | analyze read-only; approve writes 6 tables + history | approve:true + actorId; forbidden-key scan; never governed/products |
| `mobile-knowledge-accessory-matching.service.ts` (9E) | Accessory matching | SELECT-only | governed_compatible only from Studio |
| `mobile-knowledge-source-acquisition.service.ts` (10B) | Parse/preview/route source files | analyze read-only; approve routes to 9D | no DB writes in analyze; no products/stock/price/POS/messaging; no network/scrape |
| `mobile-knowledge-supplier-onboarding.service.ts` (11A) | Supplier/template CRUD + template analyze/approve | writes only the 3 onboarding tables; approve routes to 10B→9D | mapping forbids business targets; supplier_sku external only |
| `mobile-knowledge-supplier-quality.service.ts` (12A) | Quality scoring + conflict detection | PURE (no DB) | advisory only; never grants product/POS capability |
| `mobile-knowledge-supplier-quality-dashboard.service.ts` (13A) | Review dashboard | SELECT-only + read-only analyze | never approves/persists; read-only |

## 11. IPC / preload map (`app/electron/ipc/handlers/register-mobile-knowledge.ts`, `preload.cts`, `app/shared/types/ipc.ts`)
- **Import** (4C): `mobileKnowledge:analyze/approve/rejectImportSession` — compatibility.manage; approve stamps `actorUserId` from session.
- **Search** (5B): `searchDevices` / `getDeviceProfile` / `suggestSimilarDevices` — compatibility.view.
- **Product link** (6C): preview/create/remove/list — products.view (read) / products.edit (write, confirm:true).
- **Compatibility bridge** (8F4): `getCompatibleAccessories` — compatibility.view (read-only).
- **Accessory matching** (9F): `getAccessoryMatches` / `getAccessoryMatchingSummary` / `explainAccessoryMatch` — compatibility.view.
- **Source acquisition** (10B): `analyze/get/rejectSourceAcquisition` (compatibility.view) + `approveSourceAcquisitionRoute` (compatibility.manage; actor from session; approve:true).
- **Supplier onboarding** (11A): list/get/analyze (compatibility.view); create/update/deactivate/approve (compatibility.manage; actor from session; approve:true).
- **Supplier quality report** (12A): `getSupplierQualityReport` — compatibility.view.
- **Supplier quality dashboard** (13A): `getSupplierQualityDashboard` / `getSupplierTemplateQualitySummary` / `getSupplierConflictSummary` — compatibility.view.
- **Rules:** approve/write channels require `approve:true`; actor stamped from the authenticated session (renderer cannot spoof); read-only channels gated by `compatibility.view`; approve/write by `compatibility.manage`.

## 12. UI map (`app/ui/modules/mobile-knowledge/`)
| Surface | State | Notes |
|---|---|---|
| `MobileKnowledgePage.tsx` | search-first hero | hosts all sections; only mobileKnowledge* bridges |
| Accessory Intelligence section | collapsed, click-gated | read-only; cautious candidate wording; no mutation buttons |
| Compatible Accessories section | collapsed, click-gated | read-only |
| `components/SourceAcquisitionInbox.tsx` | collapsed, click-gated | approve:true + explicit confirm; no auto analyze/approve |
| `components/SupplierOnboardingWizard.tsx` | collapsed, click-gated | approve:true + explicit confirm |
| `components/SupplierTemplateLibraryPanel.tsx` | collapsed, click-gated | read-only quality report |
| `components/SupplierQualityDashboard.tsx` | collapsed, click-gated | read-only; no approve button |
| All | — | no useEffect auto-run; no product/stock/price/POS/WhatsApp buttons; no `<img>`; no download/network |

## 13. Test / validation policy
Standard validation before commit:
```
npm.cmd run build:server
npm.cmd run build:ui
npm.cmd run build:electron
npm.cmd run check:api-contract
```
Plus MKI service tests, IPC guards, UI guards, schema tests, and regressions:
```
node scripts/run-tsx.mjs --test "app/ui/modules/pos/__tests__/pos-execution-safety-guard.test.ts"
node scripts/run-tsx.mjs --test "app/ui/modules/pos/__tests__/pos-side-ops-safety-guard.test.ts"
node scripts/run-tsx.mjs --test "app/ui/modules/whatsapp/__tests__/whatsapp-center-safety-guard.test.ts"
node scripts/run-tsx.mjs --test "app/ui/modules/marketing/__tests__/marketing-execution-safety-guard.test.ts"
node scripts/run-tsx.mjs --test "app/ui/modules/sales-staff/__tests__/workforce-execution-safety-guard.test.ts"
node scripts/run-tsx.mjs --test "app/server/services/telegram/__tests__/telegram-backend-safety-guard.test.ts"
```
Latest results: **MKI-12A_FULL: 30 files, 282 subtests, 0 fail. MKI-13A_FULL: 33 files, 301 subtests, 0 fail.** All builds exit 0.

Safety-guard tests are NON-EXECUTING source scans that forbid: network (`fetch/axios/got/request/playwright/puppeteer`, `http(s)://`), `download/writeFile/readFile`, write SQL to business/governed tables, `createProduct/updateProduct/adjustStock/updatePrice`, `whatsapp/campaign/telegram`, and require `approve:true` + session actor for writes.

## 14. Future roadmap (optional; require explicit approval)
- **MKI-13A** — Supplier Data Quality Dashboard / Production Supplier Rollout — **DONE** (`41a97f4c`).
- Real supplier file trial with review (MKI-14A candidate).
- Multi-supplier template management at scale.
- Conflict dashboard enhancements (persisted conflict tracking).
- Production rollout checklist.
- Product catalog import — **separate, dangerous future phase only**, explicitly approved, isolated from Mobile Knowledge.

## 15. How to use this file in future Claude sessions
> **Claude startup instruction:**
> Before changing anything in DAMAN POS, read this file first:
> `docs/project-context/DAMAN_POS_MASTER_CONTEXT.md`
>
> Then run:
> ```
> git status --short
> git log --oneline --decorate -20
> git tag --points-at HEAD
> ```
> Do not code until repository identity, HEAD, tag, and scope are confirmed.
