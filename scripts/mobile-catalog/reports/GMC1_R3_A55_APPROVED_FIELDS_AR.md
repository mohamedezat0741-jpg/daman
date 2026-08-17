# GMC-1-R3 — حزمة اعتماد حقول Galaxy A55 5G (سجل بحثي فقط)

> **الحوكمة:** جميع القيم أدناه معتمدة بشريًا كـ `verified_official` **داخل الـ Dataset البحثية فقط**.
> `production_db_approved = false` لكل حقل — لا إدخال في DAMAN POS، لا Claims، لا Provenance، لا Embeddings.
> المصدر الرسمي الوحيد: صفحة منتج Samsung الرسمية (samsung.com/levant) — تصيير محلي محدود، بلا تسجيل دخول/CAPTCHA/بروكسي/سلة.
> الجهاز: `Samsung Galaxy A55 5G` — `SM-A556E`.

## 1) الحقول المعتمدة (verified_official) — 20 حقلًا مميّزًا

| الحقل | القيمة | مصدر الوحدة |
|---|---|---|
| display_size_inches | 6.6 inch | value_or_enum |
| display_type | Super AMOLED | text |
| display_resolution | 1080 x 2340 (FHD+) | text |
| display_refresh_rate_hz | 120 Hz | value_or_enum |
| ram_gb | 8 | text |
| storage_gb | 256 | text |
| expandable_storage | MicroSD (Up to 1TB) | text |
| connector_type | usb_c | text |
| usb_standard | USB 2.0 | text |
| wifi_standard | 802.11 a/b/g/n/ac/ax (2.4+5GHz) | text |
| bluetooth_version | Bluetooth v5.3 | text |
| nfc_supported | Yes | text |
| operating_system | Android | text |
| height_mm | 161.1 mm | value_or_enum |
| width_mm | 77.4 mm | value_or_enum |
| thickness_mm | 8.2 mm | value_or_enum |
| front_camera_mp | 32.0 MP | text |
| video_resolution | UHD 4K (3840x2160) @30fps | text |

> ملاحظة: `connector_type = usb_c` ورد بشاهدين مختلفين على الصفحة نفسها (سجلّان مقفولان بصمتان مختلفتان)، فمجموع صفوف الاعتماد 21 بينما الحقول المميزة 20.

## 2) الحقلان المشروطان — معتمدان بعد **إثبات ربط الوحدة من Field Label**

القاعدة الحاكمة: يُعتمد الحقل فقط إذا كانت الخلية الرقمية **رقمًا مجردًا** والوحدة **موجودة في نص الـ Label الرسمي** (ربط حتمي `deterministic_label_value_pair`).

| الحقل | Field Label الرسمي | القيمة الخام | القيمة المطبّعة | الوحدة | الحالة |
|---|---|---|---|---|---|
| battery_mah | `Battery Capacity (mAh, Typical)` | `5000` | 5000 | mAh | ✅ bound — unit_source = field_label |
| weight_g | `Weight (g)` | `213` | 213 | g | ✅ bound — unit_source = field_label |

كلاهما اجتاز `bindUnitFromLabel` (قيمة مجردة `/^-?\d+$/` + وحدة داخل الـ Label). لا تخمين، لا اشتقاق من نص حر.

## 3) review-only — لا يُعتمد

| الحقل | الحالة | السبب |
|---|---|---|
| chipset | `candidate_review_only` | Samsung لا تُسمّي المعالج بحقل `Chipset/SoC` رسمي في هذه الصفحة؛ خلية `Processor` تحمل ترددات (CPU speeds) لا اسم المعالج. لن يُنسب "Exynos 1480" إلا بشاهد رسمي مُعنون. |

## 4) missing — غائب بصدق

| الحقل | الحالة |
|---|---|
| device_maximum_charging_wattage | `missing` — لم تُثبَت قيمة شحن مؤهَّلة بالجهاز على الصفحة الرسمية. أي "25W" يُصنّف `charger_or_accessory` لا حقيقة جهاز؛ ولا `min_wattage` إطلاقًا. |
| sim_configuration | `missing` في هذا التشغيل (لم تُلتقط خلية SIM ضمن الحد) — يبقى غائبًا لا يُخمَّن. |

## 5) blocked — محظور بلا موافقة صريحة

- إدخال أي قيمة إلى قاعدة DAMAN POS (`production_db_approved = false` مقفول).
- إنشاء Trusted Source / Claim / Provenance / Embedding.
- ترقية أي حقل review-only أو missing إلى verified_official بلا شاهد رسمي جديد.

## 6) Evidence Lock

كل صف اعتماد مقفول ببصمات حتمية:
- `evidenceHash = sha(sourceUrl | rawLabel | rawValue | domLocation)`
- `fieldValueHash = sha(deviceId | fieldKey | normalizedValue | unit)`
- `approvalId = 'appr_' + sha(deviceId | fieldKey | normalizedValue | unit | evidenceHash | sourceContentHash)[0:16]`

`validateApprovalIntegrity` يكشف أي انحراف (value/unit/evidence/source-content/device) ويحوّل الحالة إلى `stale_human_approval` — لا إعادة استخدام صامتة لاعتماد قديم.

## 7) إثبات عدم المساس بقاعدة البيانات

`DEV_DB_ZERO_WRITES_CONFIRMED` — `mk_embeddings = 3` · `mk_knowledge_audit_events = 114` · `mk_trusted_sources = 1` (بلا تغيير عن خط أساس R2).

> المخرجات التفصيلية (CSV للاعتمادات والأقفال) تبقى تحت `data/mobile-catalog-research/…` **غير متتبَّعة** في Git.
