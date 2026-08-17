"""V6.5 JSON blob extractor — pull balanced JSON objects/arrays out of HTML/JS (handles escaped JSON in scripts)."""
from __future__ import annotations

import json

_MAX = 5_000_000


def extract_balanced(text: str, start: int, open_ch: str = "{", close_ch: str = "}") -> str:
    """Return the balanced {...} / [...] substring beginning at the first open_ch at/after `start` (string-aware)."""
    i = text.find(open_ch, start)
    if i < 0:
        return ""
    depth, j, in_str, esc = 0, i, False, False
    while j < len(text) and j - i < _MAX:
        c = text[j]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        else:
            if c == '"':
                in_str = True
            elif c == open_ch:
                depth += 1
            elif c == close_ch:
                depth -= 1
                if depth == 0:
                    return text[i:j + 1]
        j += 1
    return ""


def try_load(raw: str):
    if not raw:
        return None
    for candidate in (raw, raw.encode("utf-8").decode("unicode_escape", "ignore")):
        try:
            return json.loads(candidate)
        except Exception:
            continue
    return None


def extract_after_assignment(text: str, marker: str):
    """Extract + parse the JSON object assigned after `marker` (e.g. 'window.__INITIAL_STATE__=')."""
    idx = text.find(marker)
    if idx < 0:
        return None
    eq = text.find("=", idx + len(marker) - 1)
    start = eq if eq >= 0 else idx + len(marker)
    for op, cl in (("{", "}"), ("[", "]")):
        blob = extract_balanced(text, start, op, cl)
        obj = try_load(blob)
        if obj is not None:
            return obj
    return None
