# GMC — Samsung Galaxy M + F Wave (تقرير نهائي موحد)

> Wave واحدة موسعة لعائلتي Galaxy M و F. **سجل بحثي فقط** · `production_db_approved=false` · لا Dev DB/Products/Compatibility/Claims/Provenance/Embeddings/Migration/IPC/UI/POS.

## الحالة
- **Base HEAD:** `6f9a17f0` → سيُحدَّث بعد commit.
- **الحالة النهائية:** `SAMSUNG_GALAXY_MF_CATALOG_V1_COMPLETE_WITH_DOCUMENTED_GAPS`.

## النتيجة
- **المكتمل (4):** Galaxy M35 5G (SM-M356B, India) · Galaxy M33 5G (SM-M336B, Saudi) · Galaxy F55 5G (SM-E556B, India) · Galaxy F15 5G (SM-E156B, India).
- **95 spec · 95 evidence · 72 اعتماد آمن · 0 conflict.**
- **محجوب (5):** M55/M54/M15/M14 (متغيّرات Levant متوقفة → redirect) · F14 (India variant متوقف).
- **مؤجَّل نهائيًا (8):** M34/M13/M05 · F54/F34/F23/F13/F05 (لا صفحة منتج مؤكَّدة ضمن الميزانية).

## عزل M/F والهوية
- **M = عائلة SM-M · F = عائلة SM-E** — تحقق: صفر تلوث (كل M يبدأ SM-M، كل F يبدأ SM-E).
- كل موديل هويته من رابط منتج رسمي مفرد + عائلة SM مؤكَّدة (canonical/JSON-LD/visible/URL SKU).
- 4G/5G عائلات منفصلة؛ لا خلط M14 4G/5G (المُستخرَج = SM-M146).

## المناطق
- Egypt→Levant→UAE/Saudi→India حسب الأولوية. **Galaxy F هندية المركز** (samsung.com/in). M35 India · M33 Saudi(business) · F55/F15 India · M55/M54/M15/M14 Levant. لا خلط منطقتين في variant.

## عيّنات الاستخراج (device-scoped — مُصحَّحة)
> تصحيح نزاهة تقرير: العيّنة السابقة لـF55 استخدمت بحثًا عامًا (global-first-field) فعرضت قيم **M35** تحتها. القيم التالية مفلترة بـ deviceId الصحيح لكل جهاز، والـDataSet نفسها **سليمة** (device-scoped).
- **Galaxy F55 5G** (SM-E556B, deviceId `dev_18f3cebeb1…`): battery **5000 mAh** · weight **180 g** · usb_c · USB 2.0 · RAM 8 · storage **256** · front **50.0 MP** — auto_approved.
- **Galaxy M35 5G** (SM-M356B, deviceId `dev_612f3621a0…`): battery **6000 mAh** · weight **222 g** · usb_c · RAM 8 · storage **128** · front **13.0 MP** — auto_approved.
- **Galaxy M33 5G** (SM-M336B): battery 5000 mAh · weight 198 g · display 6.6" · front 8.0 MP.
- **Galaxy F15 5G** (SM-E156B): battery 6000 mAh · weight 217 g · front 13.0 MP.

كل قيمة مربوطة بـ evidence وevidenceHash/fieldValueHash يعودان لنفس deviceId. chipset/charging = review-only.

## الميزانية والحوكمة
- 12 تحميلًا (من 48) · Samsung-only · depth 1 · retry 1.
- الاعتماد الآمن بنفس القواعد المغلقة؛ chipset/charging/camera/runtime = review-only دائمًا.

## التحقق
- اختبارات GMC: **363/363 أخضر** · build:server + build:ui + build:electron ✅ · **DEV_DB_ZERO_WRITES_CONFIRMED**.

## ما تبقى
- إعادة إتاحة/تزويد صفحات منتج حية لـ M55/M54/M15/M14/F14 (متغيّر بديل أو منطقة India) والثمانية المؤجَّلة.
- علامة Galaxy Z وموردون آخرون — **لم تبدأ**.
