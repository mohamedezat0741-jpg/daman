"""V6.5 Xiaomi-family variant parser. Never merges: Pro/Pro+, Pro/Pro Max, Ultra/Pro, 4G/5G, T/T Pro, Lite/FE/Neo/
Turbo/GT, or Note vs standard series."""
from __future__ import annotations

import re

# longest-match first
_MARKERS = [
    (r"\bpro\s*max\b", "Pro Max"),
    (r"\bultra\b", "Ultra"),
    (r"\bpro\s*\+|\bpro\s*plus\b", "Pro+"),
    (r"\bt\s*pro\b", "T Pro"),
    (r"\bpro\b", "Pro"),
    (r"\bgt\b", "GT"),
    (r"\bturbo\b", "Turbo"),
    (r"\bneo\b", "Neo"),
    (r"\bfe\b", "FE"),
    (r"\blite\b", "Lite"),
    (r"\bnote\b", "Note"),
    (r"\bmax\b", "Max"),
    (r"(?<=\d)t\b", "T"),
]
_NETWORK = [(r"\b5g\b", "5G"), (r"\b4g\b", "4G")]


def parse_variant(model: str) -> str:
    n = (model or "").lower()
    parts = []
    for pat, label in _MARKERS:
        if re.search(pat, n):
            parts.append(label)
            break
    if "note" in n and "Note" not in parts:
        parts.insert(0, "Note")
    for pat, label in _NETWORK:
        if re.search(pat, n):
            parts.append(label)
            break
    if re.search(r"\bnfc\b", n):
        parts.append("NFC")
    return " ".join(dict.fromkeys(parts)) if parts else "base"


def variant_tokens(model: str) -> set:
    # keep '+' so Pro+ stays distinct from Pro
    return {re.sub(r"[^a-z0-9+]", "", p.lower()) for p in parse_variant(model).split()}
