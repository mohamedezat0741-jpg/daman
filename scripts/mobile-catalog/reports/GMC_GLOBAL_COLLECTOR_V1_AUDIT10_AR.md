# GMC — Global Official Mobile Catalog Collector V1 + نتائج Audit-10 الحقيقية

الحالة: **إطار عمل + تدقيق حقيقي — لا Import، لا كتابة Dev DB، مرشّحات بحثية فقط.**

## 1. الإطار (Universal Collector)
تحويل تجربة Samsung الناجحة إلى مُجمِّع رسمي عام يعمل بأي شركة عبر Adapters:
- Core محايد للعلامة + Registry (إضافة شركة = Adapter واحد بلا تعديل Core).
- Fail-closed image validation: sha256 + perceptual hash + الأبعاد + ربط دقيق بالموديل/SKU + رفض lifestyle/camera-sample/mismatch + كشف التكرار عبر الأجهزة.
- Normalizer نقي لا يخمّن قيمة ناقصة.
- Checkpoints (`--resume` / `--retry-failed`)؛ فشل جهاز واحد لا يوقف الدفعة.
- Excel بـ9 أوراق مع تضمين الصور المقبولة.
- Adapters: Samsung (P6PIM) · Apple · Xiaomi (يشمل Redmi/POCO).

## 2. المصادر الرسمية فقط
samsung.com / images.samsung.com · apple.com / cdn-apple.com · mi.com / appmifile.com. المتاجر ومواقع المراجعات ليست مصدرًا. 403 من HTTP المباشر لا يُنهي التدقيق — تُجرَّب ملاحة Playwright.

## 3. المدخل الحقيقي
قُرئ Master Catalog الحقيقي صفًّا-بصف: **698 جهازًا / 12 علامة** (Samsung 122 · Apple 40 · Xiaomi 119 · …). لم تُخترَع القائمة ولم تُستبدَل.

## 4. نتائج Audit-10 (حية، صادقة)
| المجموعة | collected | review_required | missing | blocked | ملاحظة |
|---|---|---|---|---|---|
| Samsung | 0 | 0 | 10 | 0 | `official_source_url` صفحة فئة (`/all-smartphones/`) لا صفحة موديل → لا packshot دقيق |
| Apple | **2** | 1 | 7 | 0 | صور رسمية حقيقية جُمعت؛ صورة compare مشتركة بين Pro/Pro Max كُشفت كتكرار |
| Xiaomi | 0 | 0 | 0 | 10 | mi.com يحجب الأتمتة (403) حتى عبر Playwright |

**دليل الصحة:** iPhone 17 / iPhone 17 Pro Max جُمعا بصور رسمية حقيقية (sha256 + ملفات bytes فعلية)، وكاشف التكرار حجز iPhone 17 Pro للمراجعة لأن صورته مطابقة لـPro Max. لا تلفيق: كل حالة صُنّفت collected/blocked/missing/review_required بصدق.

## 5. الحوكمة
كل الصفوف: `human_identity_approved=false` · `human_fields_approved=false` · `human_import_approved=false` · `production_db_approved=false` — لا تُرفَع آليًا. الجهاز «مرشّح جاهز» فقط بوجود صورة رسمية مقبولة، ويبقى الاعتماد البشري false.

## 6. الاستنتاج التشغيلي
- الإطار مثبَت طرفًا-لطرف على مصدر رسمي حقيقي (Apple).
- عائق Samsung: روابط المصدر في الكاتالوج على مستوى الفئة؛ الاستيراد الدقيق يتطلب صفحات موديل رسمية (اكتشاف لكل موديل — تحسين لاحق للـAdapter).
- عائق Xiaomi: mi.com يمنع الأتمتة؛ يلزم تشغيل مُشرَف عليه بشريًا/سياق متصفح مصرّح.

## 7. المخرجات (غير متتبَّعة)
تحت `data/mobile-catalog-research/global-batch-1/…` (jsonl/csv/json + official_images + checkpoints + Excel). لم يُضَف أي منها للـgit.

الحالة النهائية: `GLOBAL_MOBILE_CATALOG_FRAMEWORK_READY_WITH_REAL_AUDIT10_RESULTS`.
