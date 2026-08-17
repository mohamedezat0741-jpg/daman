# GMC-2B-R3 — حقول Galaxy A26 5G المعتمدة بشريًا (سجل بحثي)

> `approval_scope = research_dataset_only` · `production_db_approved = false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## 1) الهوية
- Galaxy A26 5G · base **SM-A266B** · region **Egypt** · network **5G** · SKUs `SM-A266BZKJMEA`/`SM-A266BZIJMEA` · variant واحد.

## 2) الحقول المعتمدة (4، evidence-locked)
| الحقل | القيمة | الوحدة | unit_source | approval_id |
|---|---|---|---|---|
| battery_mah | 5000 | mAh | field_label | `appr_9945e1fb…` |
| weight_g | 200 | g | field_label | `appr_debe7d93…` |
| connector_type | usb_c | — | value_or_enum | `appr_fc4ddff0…` |
| usb_standard | usb_2_0 | — | value_or_enum | `appr_6dd01dda…` |

- **3) دليل البطارية:** Label رسمي "قدرة البطارية (مللي أمبير/ساعة، نموذجية)" (typical) + قيمة "5000" مجردة → 5000 mAh حتميًا.
- **4) دليل الوزن:** "الوزن (جم)" + "200" → 200 g.
- **5) Evidence locks:** 4 · hashes (evidence/field_value/source_content) مقفولة · approvalId حتمي بلا timestamp/UUID.
- **6) قرار التكرار:** لا تكرار بطارية (duplicateState=none).

## القرارات المحكومة
- **7) الكاميرا الغامضة:** المصفوفة الخلفية `50 + 8 + 2 MP` → `ambiguous_camera_array` (candidate_review_only، productionEligible=false، answerEligible=false). **لم تُوزَّع** على main/ultrawide/macro/depth/telephoto.
- **8) chipset:** غير معنون رسميًا → review-only (لا تردد CPU، لا inference).
- **9) charging:** `device_maximum_charging_wattage = missing`؛ لا `min_wattage`.
- **10) missing:** chipset, charging. **11) conflicts:** 0.
- **12) الجاهزية:** `human_review_approved_research_record_with_camera_review` (الكاميرا لا تمنع اعتماد بقية الحقول).
