# GMC-2A-R3 — حقول Galaxy A36 5G المعتمدة بشريًا (سجل بحثي)

> `approval_scope = research_dataset_only` · `production_db_approved = false` · لا Dev DB / Products / Claims / Provenance / Embeddings.

## 1) الهوية
- Galaxy A36 5G · base_model_code **SM-A366B** · region **Egypt** · product SKU `SM-A366BLGPMEA` · support SKU `SM-A366BLVPMEA`
- variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة).

## 2) الحقول المعتمدة (4، evidence-locked)
| الحقل | القيمة | الوحدة | unit_source | approval_id |
|---|---|---|---|---|
| battery_mah | 5000 | mAh | field_label | `appr_aa20be9b…` |
| weight_g | 195 | g | field_label | `appr_2cfc0a40…` |
| connector_type | usb_c | — | value_or_enum | `appr_b7cd5f92…` |
| usb_standard | usb_2_0 | — | value_or_enum | `appr_c5beedfd…` |

- normalization_method: `deterministic_label_value_pair` (battery/weight) · `enum_normalization` (connector/usb).
- كل اعتماد: `human_approved_verified_official` + hashes مقفولة.

## 3–7) الحالات
- **Evidence-lock count:** 4 · **Label-unit approvals:** 2 · **review-only:** chipset, charging · **ambiguous:** لا شيء · **missing:** device_maximum_charging_wattage.
- **8) chipset:** `missing` — لا اسم معالج موسوم رسميًا (خلية المعالج = ترددات فقط، لا تُعتمد).
- **9) charging:** `device_maximum_charging_wattage = missing`؛ لا `min_wattage`.
- **10) conflicts:** 0.
- **11) الجاهزية:** `human_review_approved_research_record`.
