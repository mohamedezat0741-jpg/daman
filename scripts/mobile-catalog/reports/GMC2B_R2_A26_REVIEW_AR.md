# GMC-2B-R2 — حزمة مراجعة Galaxy A26 5G (سجل بحثي)

> استخراج حي رسمي من Samsung مصر — **verified_ready_for_human_review** · `production_db_approved=false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## الهوية (1–4)
- Galaxy A26 5G · base **SM-A266B** · region **Egypt** · network **5G**
- product SKU `SM-A266BZKJMEA` · support SKU `SM-A266BZIJMEA` · variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة).
- مصدر: product_page (HTTP 200) + support_page (HTTP 200).

## 5) الحقول المستخرَجة (21، لكلٍ evidence)
6.7" · Super AMOLED · 1080×2340 FHD+ · **120Hz** · RAM 8 · Storage 256 · dims (بالمقدار) 164×77×7.7 mm · usb_c · USB 2.0 · Bluetooth · Android · front 13MP · video.

## القرارات المحكومة
- **6) البطارية:** `battery_mah = 5000` mAh · **unit_source=field_label** · type **typical** (نموذجية) — لا خلط typical/rated.
- **7) الوزن:** `weight_g = 200` g · field_label.
- **8) Connector/USB:** usb_c · USB 2.0.
- **9) الشحن:** `device_maximum_charging_wattage = missing_from_official_sources` — لا قدرة مؤهَّلة بالجهاز؛ لا `min_wattage`.
- **10) المعالج:** غير معنون رسميًا → **review فقط** (لا تردد CPU، لا معرفة خارجية).
- **11) الكاميرا:** المصفوفة الخلفية `50.0 MP + 8.0 MP + 2.0 MP` **لم تُقسَّم** → `ambiguous_camera_array` (productionEligible=false) → تحتاج ربط عدسات بشري. الأمامية 13MP مفردة.

## العدّادات (12–16)
- evidence: **21** · missing: **2** (chipset, charging) · ambiguous: **2** (camera array) · conflicts: **0** · review queue: **7**.
- **الجاهزية:** `verified_ready_for_human_review`.

## يتطلب موافقة بشرية
battery_mah=5000 + weight_g=200 (unit-from-label)، ربط عدسات الكاميرا الخلفية، قرار chipset.
