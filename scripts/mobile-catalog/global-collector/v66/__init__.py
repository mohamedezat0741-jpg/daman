"""GMC V6.6 — Fast Coverage Aggregator and Bulk Catalog Completion.

Bounded goal: maximise practical mobile-device catalog coverage across all major brands in one broad batch while
preserving explicit evidence quality and review governance. Output is RESEARCH / IMPORT-PREVIEW ONLY.

Governance (always in effect):
  * research candidates only — NOT approvals, NOT imports.
  * no DAMAN POS / Dev DB writes (device_models=15, mobile_device_profiles=15 unchanged).
  * no production import, no business actions, no UI/IPC/POS/migration changes.
  * four evidence tiers with FIELD-LEVEL provenance; a missing field in one layer never invalidates verified layers.
  * a missing image / SKU / colour / storage alone NEVER forces REVIEW_REQUIRED.
  * Tier 1 evidence is never overwritten by a lower tier; identity conflicts force REVIEW_REQUIRED.
  * no fabrication of specifications; honest partial coverage; no secrets/tokens/cookies persisted.
"""
