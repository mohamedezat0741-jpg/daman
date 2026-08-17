# GMC-2B-R3 — حقول Galaxy A06 5G المعتمدة بشريًا (سجل بحثي)

> `approval_scope = research_dataset_only` · `production_db_approved = false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## 1) الهوية
- Galaxy A06 5G · base **SM-A066E** · region **Levant** · network **5G** · SKUs `SM-A066ELGVMEA`/`SM-A066EZAVMEA` · variant واحد.
- **إثبات 4G:** لا `SM-A065` في أي دليل/كود معتمد — عائلة `SM-A066` (5G) فقط. (revalidation يرفض أي تلوث a065.)

## 2) الحقول المعتمدة (4، evidence-locked)
| الحقل | القيمة | الوحدة | unit_source | approval_id |
|---|---|---|---|---|
| battery_mah | 5000 | mAh | field_label | `appr_81835f6e…` |
| weight_g | 191 | g | field_label | `appr_a265a80b…` |
| connector_type | usb_c | — | value_or_enum | `appr_cea3a8ce…` |
| usb_standard | usb_2_0 | — | value_or_enum | `appr_0d904654…` |

- **3) دليل البطارية:** "Battery Capacity (mAh, Typical)" + "5000" → 5000 mAh حتميًا.
- **4) دليل الوزن:** 191 g · field_label.
- **5) Evidence locks:** 4 · hashes مقفولة · approvalId حتمي.

## 6) قرار تكرار البطارية (الحاسم)
الصفحة تعرض صفّين رسميين للبطارية بقيمة **5000**: "Battery Capacity (mAh, Typical)" (مربوط) و "Battery" (ملخّص). التصنيف الحتمي:
```
duplicate_state = complementary_official_evidence  (distinct_official_rows_same_raw_value)
```
- canonical specification rows = **1** (battery_mah = 5000 mAh).
- no conflict · no second battery fact · **كلا سلالتَي الدليل محفوظتان** · لا حذف صامت · لا Last-Write-Wins.

## القرارات المحكومة
- **7) الكاميرا الغامضة:** `50 + 2 MP` → `ambiguous_camera_array` (productionEligible=false). لم تُوزَّع على عدسات.
- **8) chipset:** `missing` (غير معنون رسميًا). **9) charging:** `missing`؛ لا `min_wattage`.
- **10) missing:** chipset, charging. **11) conflicts:** 0.
- **12) الجاهزية:** `human_review_approved_research_record_with_duplicate_evidence_resolution`.
