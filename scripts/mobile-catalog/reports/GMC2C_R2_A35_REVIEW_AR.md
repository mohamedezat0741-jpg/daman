# GMC-2C-R2 — حزمة مراجعة Galaxy A35 5G (سجل بحثي)

> استخراج حي رسمي من Samsung Levant — **verified_ready_for_human_review** · `production_db_approved=false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## الهوية
- Galaxy A35 5G · base **SM-A356E** · region **Levant** · network **5G** · SKUs `SM-A356EZYVMEA` (product+support) · variant واحد.
- **إثبات A15:** لا هوية A15 (اسم/SM-A155/SM-A156/slug) في أي دليل مُستخدَم — الحارس مرّ نظيفًا.
- مصدر: product_page (HTTP 200) + support_page (HTTP 200).

## الحقول المستخرَجة (25، لكلٍ evidence)
6.6" · Super AMOLED · FHD+ · **120Hz** · RAM · Storage · dims (بالمقدار) 161.7×~77×8.2 mm · usb_c · USB 2.0 · Bluetooth · Android · front 13MP · video.

## القرارات المحكومة
- **البطارية:** `battery_mah = 5000` mAh · **field_label** (typical). الصفحة تعرض صفًّا إضافيًا "Up to 23" (زمن تشغيل) → مُيِّز `ambiguous_unit_binding`، لا يُعتمد. (السعة الاسمية 4905mAh تُصنَّف rated منفصلة إن ظهرت.)
- **الوزن:** `weight_g = 209` g · field_label.
- **Connector/USB:** usb_c · USB 2.0.
- **الشحن:** `device_maximum_charging_wattage = missing`؛ لا `min_wattage`.
- **المعالج:** review-only/missing (لا تردد CPU، لا inference).
- **الكاميرا:** المصفوفة الخلفية `50.0 MP + 8.0 MP + 5.0 MP` → `ambiguous_camera_array` (productionEligible=false)؛ **لم تُوزَّع** على عدسات. الأمامية 13MP مفردة.

## العدّادات
- evidence: **25** · missing: **2** (chipset, charging) · ambiguous: **2** (camera) · conflicts: **0** · review queue: **8**.
- **الجاهزية:** `verified_ready_for_human_review`.

## يتطلب موافقة بشرية
battery_mah=5000 + weight_g=209 (unit-from-label)، حسم صف "Up to 23"، ربط عدسات الكاميرا، قرار chipset.
