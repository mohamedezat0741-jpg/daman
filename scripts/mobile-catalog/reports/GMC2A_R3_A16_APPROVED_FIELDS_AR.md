# GMC-2A-R3 — حقول Galaxy A16 5G المعتمدة بشريًا (سجل بحثي)

> `approval_scope = research_dataset_only` · `production_db_approved = false` · لا Dev DB / Products / Claims / Provenance / Embeddings.

## 1) الهوية
- Galaxy A16 5G · base_model_code **SM-A166E** · region **Levant** (لا صفحة A16 5G مصرية) · product+support SKU `SM-A166ELGIMEA`
- variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة).

## 2) الحقول المعتمدة (4، evidence-locked)
| الحقل | القيمة | الوحدة | unit_source | approval_id |
|---|---|---|---|---|
| battery_mah | 5000 | mAh | field_label | `appr_2a4658c4…` |
| weight_g | 200 | g | field_label | `appr_cd0ee7c6…` |
| connector_type | usb_c | — | value_or_enum | `appr_c4cb23bf…` |
| usb_standard | usb_2_0 | — | value_or_enum | `appr_13051922…` |

## 3–7) الحالات
- **Evidence-lock count:** 4 · **Label-unit approvals:** 2.
- **6) ambiguous — القرار الحاسم:** صف البطارية **"Up to 15"** (زمن تشغيل، لا سعة) **مُستبعَد من مجموعة الحقول المعتمدة**:
  ```
  { confidenceState: ambiguous, productionEligible: false, answerEligible: false,
    humanReviewRequired: true, semanticSubject: null, unit: null,
    recommendation: keep_review_only, reason: missing_semantic_subject_or_unit }
  ```
  لم يُحوَّل إلى 15W / device_maximum_charging_wattage / charger_output_wattage / battery endurance / أي حقل. لا يدخل compatibility attributes.
- **8) chipset:** `missing` — لا اسم موسوم رسميًا.
- **9) charging:** `device_maximum_charging_wattage = missing`؛ لا `min_wattage`.
- **10) conflicts:** 0.
- **11) الجاهزية:** `human_review_approved_research_record_with_ambiguous_exclusion`.
