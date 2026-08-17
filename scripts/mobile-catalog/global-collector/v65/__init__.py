"""GMC Global Collector V6.5 — Xiaomi-family (Xiaomi / Redmi / POCO) SSR/JSON discovery + media resolver.

Bounded stage: discover Xiaomi & Redmi models from official SSR/JSON page state, and backfill official images for the
existing POCO REVIEW records. Model identity requires at least one official TEXT/structured-data source (never an
image filename alone). Media binds to brand + commercial_model (+ optional colour); storage/SKU/part-number optional.
Official Xiaomi-family manufacturer domains + embedded JSON/SSR/JS only. Headless, unattended, idempotent, preview
only. Never downgrades Apple/Samsung/prior validated evidence. No cookies/tokens/session ids persisted.
"""
