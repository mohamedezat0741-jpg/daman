"""GMC V7.0 — Device Physical Compatibility Intelligence.

A bulk, data-driven platform that determines — with explicit evidence and confidence — which screen protectors,
cases, and display/LCD/OLED/touch modules fit which phone models, why the decision was produced, and which fields
are still missing before a reliable decision can be made.

Three data layers: DEVICE MASTER, PART/ACCESSORY MASTER, COMPATIBILITY GRAPH (independent edges).

Hard governance (always in effect):
  * research / review / import-PREVIEW only — NO DAMAN POS production writes, no business actions.
  * no Dev DB writes (device_models=15, mobile_device_profiles=15 unchanged).
  * preserve every V6.7 canonical identity; never downgrade Tier-1 evidence; never silently promote seed identities.
  * NEVER fabricate measurements or compatibility relations; missing data -> UNKNOWN, never invented compatibility.
  * display-module compatibility is FAIL-CLOSED: connector/pin-count/pinout/flex must match; screen size alone never
    proves display compatibility; a hard blocker always overrides a high weighted score.
  * every accepted physical value carries field-level provenance; no secrets/tokens/cookies persisted.
  * no per-device parsers, no per-model hotfixes, no UI/IPC/POS/migration changes. This is not a collector stage.
"""
