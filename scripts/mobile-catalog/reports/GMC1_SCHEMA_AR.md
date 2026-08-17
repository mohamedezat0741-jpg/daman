# GMC1 — تقرير بنية البيانات

**7 مجموعات بيانات (Long Format)** لتسهيل الأصل والتعارض وتعدّد المصادر والنسخ:
1. `mobile_devices` — هوية الجهاز (device_id حتمي، brand/model/model_code/region/release_year، governance_status).
2. `mobile_device_variants` — كل نسخة إقليمية/عتادية صف مستقل (model_code/region/chipset/network/ram/storage/charging مختلفة → صف منفصل).
3. `mobile_device_specs` — كل مواصفة صف مستقل (field_key/raw/normalized/unit/semantic_group/source/evidence/tier/confidence/conflict).
4. `mobile_sources` — سجل المصادر (tier/authority/scope/domain/url/content_hash/retrieved_at).
5. `mobile_evidence` — سجل الأدلة (evidence_quote/location/content_hash/exact_match/identity_match/unit_match/circular/production_eligible).
6. `mobile_compatibility_attributes` — سمات التوافق (connector/usb/charging semantics/wireless/case/screen family). **بلا min_wattage**.
7. `mobile_collection_progress` — تقدّم الجمع لكل علامة/سلسلة.

**سجل الحقول (8 مجموعات):** identity, display, performance, battery_charging, camera, connectivity, physical, accessories.
**الحقول الحرجة** تحكم حالة الاكتمال. `min_wattage` غائب عمدًا (دلالة MKI-16F).

**مفردات مغلقة:** tiers (T0/T1/T2)، confidence (verified/governed_ready/partial/review_required/blocked/unsupported)، conflict، duplicate classes، charging semantic groups.
