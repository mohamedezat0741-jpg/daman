# GMC-2A-R3 — حقول Galaxy A56 5G المعتمدة بشريًا (سجل بحثي)

> `approval_scope = research_dataset_only` · `production_db_approved = false` · لا Dev DB / Products / Claims / Provenance / Embeddings.

## 1) الهوية
- Galaxy A56 5G · base_model_code **SM-A566B** · region **Egypt** · product SKU `SM-A566BZKWMEA` · support SKU `SM-A566BZKVMEA`
- variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة).

## 2) الحقول المعتمدة (4، evidence-locked)
| الحقل | القيمة | الوحدة | unit_source | approval_id |
|---|---|---|---|---|
| battery_mah | 5000 | mAh | field_label | `appr_c3c510c9…` |
| weight_g | 198 | g | field_label | `appr_94a40157…` |
| connector_type | usb_c | — | value_or_enum | `appr_67fa3fce…` |
| usb_standard | usb_2_0 | — | value_or_enum | `appr_fd9462c8…` |

- normalization_method: `deterministic_label_value_pair` (battery/weight) · `enum_normalization` (connector/usb).
- كل اعتماد: `human_approved_verified_official` + evidence_hash + field_value_hash + source_content_hash مقفولة.

## 3–7) الحالات
- **Evidence-lock count:** 4 · **Label-unit approvals:** 2 (battery, weight) · **review-only:** chipset, charging · **ambiguous:** لا شيء · **missing:** device_maximum_charging_wattage.
- **8) chipset:** `candidate_review_only` — اسم معالج في نص تسويقي غير موسوم؛ لم يُعتمد (لا تردد CPU، لا معرفة خارجية).
- **9) charging:** `device_maximum_charging_wattage = missing` — لا قدرة مؤهَّلة بالجهاز؛ لا `min_wattage`.
- **10) conflicts:** 0.
- **11) الجاهزية:** `human_review_approved_research_record`.
