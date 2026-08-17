# CLAUDE — START HERE (DAMAN POS handoff)

**Read this first, then `docs/project-context/DAMAN_POS_MASTER_CONTEXT.md` for full detail.**

## Where the project is
- **Repo:** `J:\DAMAN_POS_V8_7_7_WORKFORCE_ROOT_REBUILD` · **Branch:** `master`
- **HEAD:** `41a97f4c25c43b8a4e687e6f557c1167eb0ba8e7`
- **Stable tag at HEAD:** `DAMAN_MOBILE_KNOWLEDGE_SUPPLIER_QUALITY_DASHBOARD_MKI13A_FULL_STABLE`
- **Latest phase:** MKI-13A_FULL — Supplier Data Quality Dashboard
- **Latest verdict:** `PASS_MKI13A_FULL_SUPPLIER_QUALITY_DASHBOARD_ROLLOUT` · readiness `READY_FOR_PRODUCTION_SUPPLIER_REVIEW`

## First actions every session
```
git status --short
git log --oneline --decorate -20
git tag --points-at HEAD
```
Confirm repo identity, HEAD, tag, and the requested scope **before** writing any code.

## Safe to do next (with explicit approval)
- Read-only audits, summaries, and documentation.
- Extend the Mobile Knowledge / supplier chain following the established pattern: preview → review → `approve:true` → existing service route → audit.
- Add tests / safety guards.
- Controlled dev-DB drills **only after a backup** (`data/daman-pos.<PHASE>.before.<timestamp>.db`), writing only allowed accessory-intelligence (6) / onboarding (3) tables.

## Forbidden (unless a phase explicitly approves)
- Creating/updating products; mutating stock or price.
- POS / sales / purchases / invoices / cashbox / ledger / customer-balance mutation.
- WhatsApp / campaign / Telegram actions.
- Scraping / crawling / online lookup / image downloads.
- Writing governed Compatibility Studio tables (`compatibility_profiles` / `device_profile_links` / `product_profile_links` / `product_graph_edges`).
- Committing `data/*.db` or any backup (gitignored — keep it that way).
- Auto-import without `approve:true`.

## Standard validation
```
npm.cmd run build:server
npm.cmd run build:ui
npm.cmd run build:electron
npm.cmd run check:api-contract
```
Then MKI service/IPC/UI guard tests + POS/WhatsApp/Marketing/Workforce/Telegram regressions.
Latest: MKI-13A_FULL = 33 files, 301 subtests, 0 fail; all builds exit 0.

## Recommended next phase
**MKI-14A — Production Supplier File Onboarding / Real Data Acceptance Batch** (was listed as MKI-13A; MKI-13A is now complete).

## Reminder
**Do not start any phase without explicit user approval.** Do audit-first, show impacted files, show the diff before commit, and never guess.
