"""GMC Global Collector V6.3 — multi-brand batch orchestration package.

Runs the pragmatic V6 model-level pipeline across brands. Canonical identity stays model-level
(brand + commercial_model + generation + variant + region). Colours/storage are option lists; media binds to
brand + commercial_model (+ optional colour) and never requires storage/SKU/part-number/manual selection. Official
manufacturer sources only. Research + import-preview ONLY — never writes to Dev DB or production business data.
"""
