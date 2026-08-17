# GMC-2A-R2 — حزمة مراجعة Galaxy A56 5G (سجل بحثي)

> استخراج حي رسمي من صفحة Samsung مصر — **verified_ready_for_human_review**. `production_db_approved=false` لكل قيمة. لا Dev DB / Products / Claims / Provenance / Embeddings.

## الهوية
- commercial_name: **Galaxy A56 5G** · brand: Samsung
- base_model_code: **SM-A566B** · region: **Egypt (ar)** · network: **5G**
- product SKU: `SM-A566BZKWMEA` · support SKU: `SM-A566BZKVMEA`
- variant واحد (regional SKU؛ اللون/التخزين **ليسا** أجهزة منفصلة)
- مصدر: `.../galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/` (product_page, HTTP 200) + support_page للهوية فقط

## الحقول المستخرَجة (21 حقلًا، لكلٍ evidence)
| الحقل | القيمة | وحدة/مصدر |
|---|---|---|
| display_size_inches | 6.7 | inch (من "170.1 مم (6.7)") |
| display_type | Super AMOLED | text |
| display_resolution | 1080 x 2340 (FHD+) | text |
| display_refresh_rate_hz | 120 | Hz |
| ram_gb | 8 | text |
| storage_gb | 256 | text |
| **battery_mah** | **5000** | **mAh — unit_source=field_label** (قدرة البطارية (مللي أمبير/ساعة)) |
| **weight_g** | **198** | **g — field_label** (الوزن (جم)) |
| height_mm / width_mm / thickness_mm | 162.2 / 77.5 / 7.4 | mm — **مُسنَدة بالمقدار** (قيمة الصفحة معكوسة الترتيب) |
| connector_type | usb_c | من "USB Type-C" |
| usb_standard | USB 2.0 | text |
| bluetooth_version | Bluetooth v5.3 | text |
| operating_system | أندرويد | text |
| front_camera_mp | 12.0 MP | text |
| video_resolution | UHD 4K (3840 x 2160)@30fps | text |
| sim_type | ثنائي الشريحة / eSIM | text |

## القرارات المحكومة
- **الشحن (F):** `device_maximum_charging_wattage = missing_from_official_sources` — لا قدرة شحن مؤهَّلة بالجهاز على الصفحة. لا `min_wattage`.
- **المعالج (G):** `official_marketing_candidate` — اسم معالج ظهر في نص تسويقي غير موسوم؛ **لم يُعتمد** (خلية "المعالج/سرعة وحدة المعالجة" = ترددات، ليست chipset). يحتاج تأكيد بشري بشاهد رسمي موسوم.

## العدّادات
- evidence rows: **21** · conflicts: **0** · missing: **2** (chipset, device_maximum_charging_wattage) · review queue: **4** (battery/weight unit-from-label + chipset candidate)
- **الجاهزية:** `verified_ready_for_human_review`

## يتطلب موافقة بشرية صريحة
battery_mah=5000 و weight_g=198 (unit-from-label)، وقرار chipset (candidate)، قبل أي إدخال إلى DAMAN POS.
