# GMC-2B-R2 — حزمة مراجعة Galaxy A06 5G (سجل بحثي)

> استخراج حي رسمي من Samsung Levant — **verified_ready_for_human_review** · `production_db_approved=false` · لا Dev DB/Products/Claims/Provenance/Embeddings.

## الهوية (1–4)
- Galaxy A06 5G · base **SM-A066E** · region **Levant** (لا صفحة A06 5G مصرية) · network **5G**
- product SKU `SM-A066ELGVMEA` · support SKU `SM-A066EZAVMEA` · variant واحد.
- **إثبات فصل 4G:** لا `SM-A065` في أي URL/كود/evidence مستخدَم — عائلة `SM-A066` (5G) فقط.

## 5) الحقول المستخرَجة (24، لكلٍ evidence)
6.7" · Super AMOLED/TFT · 1080×2340 · **90Hz** · RAM · Storage · dims (بالمقدار) 167.3×77×8 mm · usb_c · USB 2.0 · Bluetooth · Android · front 8MP · video.

## القرارات المحكومة
- **6) البطارية:** `battery_mah = 5000` mAh · **field_label** · typical. (الصفحة تعرض صفًّا إضافيًا بقيمة 5000 بلا وحدة في Label → مُيِّز `ambiguous_unit_binding`، لا يُعتمد تلقائيًا — يحسمه المراجع.)
- **7) الوزن:** `weight_g = 191` g · field_label.
- **8) Connector/USB:** usb_c · USB 2.0.
- **9) الشحن:** `device_maximum_charging_wattage = missing` — لا `min_wattage`.
- **10) المعالج:** `missing` — غير معنون رسميًا (لا اعتماد من تسويق/تردد).
- **11) الكاميرا:** المصفوفة الخلفية `50.0 MP + 2.0 MP` **لم تُقسَّم** → `ambiguous_camera_array`. الأمامية 8MP مفردة.

## العدّادات (12–16)
- evidence: **24** · missing: **2** · ambiguous: **2** (camera array + battery dup) · conflicts: **0** · review queue: **8**.
- **الجاهزية:** `verified_ready_for_human_review`.

## يتطلب موافقة بشرية
battery_mah=5000 (وإسقاط صف 5000 غير المربوط)، weight_g=191، ربط عدسات الكاميرا، قرار chipset.
