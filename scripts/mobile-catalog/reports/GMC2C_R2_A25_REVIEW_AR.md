# GMC-2C-R2 — حزمة مراجعة Galaxy A25 5G (سجل بحثي)

> استخراج حي رسمي من Samsung Levant — **verified_ready_for_human_review** · `production_db_approved=false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## الهوية
- Galaxy A25 5G · base **SM-A256E** · region **Levant** · network **5G** · SKUs `SM-A256EZKHMEA` (product+support) · variant واحد.
- **إثبات A15:** لا هوية A15 في أي دليل مُستخدَم — الحارس مرّ نظيفًا.
- مصدر: product_page (HTTP 200) + support_page (HTTP 200).

## الحقول المستخرَجة (25، لكلٍ evidence)
6.5" · Super AMOLED · FHD+ · **120Hz** · RAM · Storage · dims (بالمقدار) 161×~77×8.3 mm · usb_c · USB 2.0 · Bluetooth · Android · front 13MP · video.

## القرارات المحكومة
- **البطارية:** `battery_mah = 5000` mAh · **field_label** (typical). صف إضافي "Up to 19" (زمن تشغيل) → `ambiguous_unit_binding`، لا يُعتمد.
- **الوزن:** `weight_g = 197` g · field_label.
- **Connector/USB:** usb_c · USB 2.0.
- **الشحن:** `device_maximum_charging_wattage = missing`؛ لا `min_wattage`.
- **المعالج:** review-only/missing.
- **الكاميرا:** المصفوفة الخلفية `50.0 MP + 8.0 MP + 2.0 MP` → `ambiguous_camera_array` (productionEligible=false)؛ **لم تُوزَّع**. الأمامية 13MP مفردة.

## العدّادات
- evidence: **25** · missing: **2** · ambiguous: **2** (camera) · conflicts: **0** · review queue: **8**.
- **الجاهزية:** `verified_ready_for_human_review`.

## يتطلب موافقة بشرية
battery_mah=5000 + weight_g=197 (unit-from-label)، حسم صف "Up to 19"، ربط عدسات الكاميرا، قرار chipset.
