"""GMC Global Collector V6.4 — brand-aware multi-source official media backfill.

Resolves ONE official model-level image for V6.3 records still REVIEW_REQUIRED / MODEL_IMAGE_MISSING, across brands
(Samsung, POCO, Xiaomi, Redmi, and Apple's unresolved set). Media binds to brand + commercial_model (+ optional
colour) — NEVER storage / SKU / part number / manual selection. Official manufacturer sources only. Fully headless,
unattended, idempotent. Never downgrades a previously validated image. Research + preview only — no Dev DB writes.
"""
