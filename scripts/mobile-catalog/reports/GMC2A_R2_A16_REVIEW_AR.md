# GMC-2A-R2 — حزمة مراجعة Galaxy A16 5G (سجل بحثي)

> استخراج حي رسمي من صفحة Samsung Levant (لا توجد صفحة A16 5G مصرية) — **verified_ready_for_human_review**. `production_db_approved=false`. لا Dev DB / Products / Claims / Provenance / Embeddings.

## الهوية
- commercial_name: **Galaxy A16 5G** · brand: Samsung
- base_model_code: **SM-A166E** · region: **Levant** · network: **5G**
- product SKU: `SM-A166ELGIMEA` · support SKU: `SM-A166ELGIMEA`
- variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة منفصلة)
- مصدر: `.../levant/.../galaxy-a16-5g-light-green-256gb-sm-a166elgimea/` (product_page, HTTP 200) + support_page للهوية فقط

## الحقول المستخرَجة (24 حقلًا، لكلٍ evidence)
| الحقل | القيمة | وحدة/مصدر |
|---|---|---|
| display_size_inches | 6.7 | inch |
| display_type | Super AMOLED | text |
| display_resolution | 1080 x 2340 (FHD+) | text |
| display_refresh_rate_hz | 90 | Hz |
| ram_gb | 8 | text |
| storage_gb | 256 | text |
| **battery_mah** | **5000** | **mAh — field_label** ✅ |
| battery_mah (صف ثانٍ) | "Up to 15" | ⚠️ **ambiguous_unit_binding** — قيمة **وقت تشغيل** لا سعة → review، لا تُعتمد |
| **weight_g** | **200** | **g — field_label** |
| height_mm / width_mm / thickness_mm | 164.4 / 77.9 / 7.9 | mm — مُسنَدة بالمقدار |
| connector_type | usb_c | من "USB Type-C" |
| usb_standard | USB 2.0 | text |
| bluetooth_version | Bluetooth v5.3 | text |
| operating_system | Android | text |
| front_camera_mp | 13.0 MP | text |
| video_resolution | FHD (1920 x 1080) @30fps | text |

## القرارات المحكومة
- **البطارية:** الصفحة تعرض صفّين تحت "Battery": السعة **5000 mAh** (مربوطة من Label) و **"Up to 15"** (زمن تشغيل الفيديو). النظام التقط الاثنين وميّز زمن التشغيل كـ `ambiguous_unit_binding` **دون اختلاق** — يحسمه المراجع البشري.
- **الشحن (F):** `device_maximum_charging_wattage = missing_from_official_sources`. لا `min_wattage`.
- **المعالج (G):** `missing` — لا اسم معالج موسوم رسميًا.

## العدّادات
- evidence rows: **24** · conflicts: **0** · missing: **2** (chipset, device_maximum_charging_wattage) · review queue: **5** (تشمل battery ambiguous)
- **الجاهزية:** `verified_ready_for_human_review`

## يتطلب موافقة بشرية صريحة
اعتماد battery_mah=5000 (وإسقاط صف "Up to 15")، weight_g=200، قبل أي إدخال إلى DAMAN POS.
