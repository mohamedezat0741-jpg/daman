"""GMC SCALE-02 — real-data acquisition factory (inbox).

Processes REAL local supplier/manufacturer/workshop files (CSV/TSV/XLSX/JSON/JSONL/HTML/ZIP; PDF -> review) into the
SCALE-01B raw evidence lake + normalized datasets, resolves against the canonical catalog, and builds real
compatibility edges. NEVER fabricates devices/parts/claims/compatibility and NEVER writes synthetic data into
research outputs. Productive offline. No Dev DB writes.
"""
