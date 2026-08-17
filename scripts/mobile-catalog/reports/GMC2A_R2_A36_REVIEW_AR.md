# GMC-2A-R2 — حزمة مراجعة Galaxy A36 5G (سجل بحثي)

> استخراج حي رسمي من صفحة Samsung مصر — **verified_ready_for_human_review**. `production_db_approved=false`. لا Dev DB / Products / Claims / Provenance / Embeddings.

## الهوية
- commercial_name: **Galaxy A36 5G** · brand: Samsung
- base_model_code: **SM-A366B** · region: **Egypt (ar)** · network: **5G**
- product SKU: `SM-A366BLGPMEA` · support SKU: `SM-A366BLVPMEA`
- variant واحد (regional SKU؛ اللون/التخزين ليسا أجهزة منفصلة)
- مصدر: `.../galaxy-a36-5g-awesome-lime-128gb-sm-a366blgpmea/` (product_page, HTTP 200) + support_page للهوية فقط

## الحقول المستخرَجة (21 حقلًا، لكلٍ evidence)
| الحقل | القيمة | وحدة/مصدر |
|---|---|---|
| display_size_inches | 6.7 | inch |
| display_type | Super AMOLED | text |
| display_resolution | 1080 x 2340 (FHD+) | text |
| display_refresh_rate_hz | 120 | Hz |
| ram_gb | 8 | text |
| storage_gb | 128 | text (نسخة اللون الليموني 128GB) |
| **battery_mah** | **5000** | **mAh — field_label** |
| **weight_g** | **195** | **g — field_label** |
| height_mm / width_mm / thickness_mm | 162.9 / 78.2 / 7.4 | mm — مُسنَدة بالمقدار |
| connector_type | usb_c | من "USB Type-C" |
| usb_standard | USB 2.0 | text |
| bluetooth_version | Bluetooth v5.4 | text |
| operating_system | أندرويد | text |
| front_camera_mp | 12.0 MP | text |
| video_resolution | UHD 4K (3840 x 2160)@30fps | text |

## القرارات المحكومة
- **الشحن (F):** `device_maximum_charging_wattage = missing_from_official_sources`. لا `min_wattage`.
- **المعالج (G):** `missing` — لا اسم معالج موسوم رسميًا على الصفحة (خلية المعالج = ترددات فقط، لا تُعتمد chipset).

## العدّادات
- evidence rows: **21** · conflicts: **0** · missing: **2** (chipset, device_maximum_charging_wattage) · review queue: **4**
- **الجاهزية:** `verified_ready_for_human_review`

## يتطلب موافقة بشرية صريحة
battery_mah=5000 و weight_g=195 (unit-from-label) قبل أي إدخال إلى DAMAN POS.
