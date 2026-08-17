"""GMC V6.7 — Bulk Enrichment, Source Hardening and Approval Pack.

Converts the broad V6.6 identity catalog into a practical, reviewable catalog. Core rule: the internal V6.6 identity
seed is reclassified TIER_4_INTERNAL_SEED_IDENTITY and is NEVER an independently verified external source. A seed
identity stays IDENTITY_ONLY_UNCORROBORATED — never CATALOG_USABLE / CATALOG_COMPLETE / import-review-ready — until
corroborated by at least one real external source (Tier 1, real Tier 2, or two independent Tier 3).

Governance (always in effect): research candidates only; no DAMAN POS / Dev DB writes (device_models=15,
mobile_device_profiles=15 unchanged); import PREVIEW only; no business actions; no UI/IPC/POS/migration changes;
field-level provenance for every accepted value; Tier 1 never downgraded; identity conflicts force review; missing
image/SKU/colour/storage alone never forces review; no fabrication; no secrets/tokens/cookies persisted.

This is the FINAL catalog-collection stage. No further collector stages, no website scraping, no new seed devices.
"""
