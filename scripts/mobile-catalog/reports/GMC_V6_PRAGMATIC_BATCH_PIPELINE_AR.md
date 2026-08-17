# تقرير V6 — خط أنابيب الكتالوج الدفعي العملي (Pragmatic Batch Pipeline)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا موافقات بشرية، لا متصفّح، لا اختيار يدوي.

## 1. لماذا التحوّل؟

سير العمل المُشرَف لكل جهاز (ربط دقيق للتشطيب + السعة + رقم القطعة عبر متصفّح رأسي) **بطيء تشغيلياً** ولا يتوسّع.
V6 يوقف الالتقاط اليدوي لكل جهاز ويتبنّى نموذجاً عملياً على **مستوى الموديل**.

## 2. المبادئ

1. الهوية القانونية على **مستوى الموديل**: `العلامة + الموديل التجاري + الجيل + المتغيّر`. (Pro ≠ Pro Max).
2. **الألوان والسعات قوائم خيارات**، لا أجهزة قانونية منفصلة.
3. الوسائط الرسمية تُربَط بـ **الموديل (+ لون اختياري)** ولا تتطلّب سعة أو رقم قطعة.
4. رقم القطعة/SKU **إثراء اختياري**؛ غيابه لا يمنع الجاهزية أبداً.
5. الحدّ الأدنى لـ CATALOG_READY: اسم تجاري رسمي + علامة + جيل/متغيّر + مصدر رسمي واحد + **صورة موديل رسمية صالحة واحدة**.
6. الحالات: `CATALOG_READY` · `CATALOG_READY_WITH_OPTIONAL_GAPS` · `REVIEW_REQUIRED`.
7. المتغيّرات المفقودة (مثل Pro Max) تُكتشَف تلقائياً كـ `AUTO_DISCOVERED_CANONICAL_CANDIDATE` **دون إدراج صامت** في DB الإنتاج.
8. **دفعي فقط**: لا طلب متصفّح لكل موديل، لا اختيار تشطيب/سعة، لا سلة، لا دخول، لا شراء.

## 3. البنية (8 مراحل)

`A اكتشاف · B تطبيع قانوني · C استخراج الخيارات · D اختيار وسائط الموديل/اللون · E إثراء SKU اختياري ·
F مطابقة دفعية (+ ثوابت) · G تصدير Excel · H معاينة استيراد DAMAN POS فقط`

خط الأنابيب **يستهلك أدلة V5/V5.1 المحفوظة** (الاكتشاف، مرشّحات الإعداد، جرد الوسائط، الصور المُتحقَّقة، مرشّحات
فجوة النطاق) ولا يعيد التحقّق عبر متصفّح. طبقة الربط الدقيق للإعداد/رقم القطعة تبقى متاحة لكنها **اختيارية** هنا.

## 4. أول دفعة V6 — Apple (من الأدلة المحفوظة)

| الموديل | المتغيّر | الحالة | حالة الصورة | ألوان | سعات | أرقام قطع (اختياري) |
|---|---|---|---|---|---|---|
| **iPhone 17** | base | **CATALOG_READY** | MODEL_IMAGE_VALIDATED (5120×2880) | 5 | 2 | 10 |
| iPhone 17 Pro | Pro | CATALOG_READY_WITH_OPTIONAL_GAPS | MODEL_IMAGE_OFFICIAL_EVIDENCE | 3 | 3 | 9 |
| iPhone Air | Air | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |
| iPhone 17e | e | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |
| iPhone 16 Pro | Pro | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |
| iPhone 16e | e | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |
| iPhone 15 Pro | Pro | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |
| iPhone 14 | base | REVIEW_REQUIRED | MODEL_IMAGE_MISSING | 0 | 0 | 0 |

**مرشّح مُكتشَف تلقائياً**: `iPhone 17 Pro Max` → `AUTO_DISCOVERED_CANONICAL_CANDIDATE`
(part MFXU4LL/A، `production_db_approved=false`، **ليس** في canonical).

### مطابقة النتيجة للمتوقّع
- iPhone 17 يبقى **جاهزاً بصورته المُتحقَّقة** ✔
- iPhone 17 Pro و iPhone 17 Pro Max **مرشّحان منفصلان** (Pro قانوني، Pro Max مُكتشَف تلقائياً) ✔
- **السعة لا تؤثّر** على قبول الصورة ✔ (الثابت I6)
- **أرقام القطع المفقودة لا تمنع** الجاهزية ✔ (I5 — كل REVIEW سببه غياب الصورة لا القطعة)
- **لا تفاعل متصفّح** ✔

## 5. الثوابت (fail-closed) — كلّها ناجحة (10/10)

I1 لا فقدان صامت · I2 canonical = مفاتيح مميّزة · I3 مُعرّفات فريدة · I4 الحالات ضمن المجموعة المقبولة ·
I5 غياب رقم القطعة لا يفرض REVIEW · I6 السعة لا تؤثّر على قبول الصورة · I7 المُكتشَف تلقائياً ليس في canonical ·
I8 الألوان/السعات خيارات لا أجهزة · I9 Pro و Pro Max منفصلان · I10 hash الصورة المحفوظة == الدليل.

## 6. المخرجات

`canonical_devices.jsonl · model_options.jsonl · colors.jsonl · storage_options.jsonl · primary_images.jsonl ·
additional_gallery_images.jsonl · optional_part_numbers.jsonl · auto_discovered_candidates.jsonl ·
review_required.jsonl · source_provenance.jsonl · collection_report.json · aggregate_invariant_report.json ·
import_preview.json · DAMAN_Global_Mobile_Catalog_V6.xlsx (14 ورقة، Excel==JSON، صورة iPhone 17 مُضمَّنة).`

## 7. معاينة الاستيراد (H) — معاينة فقط

`import_preview.json`: `preview_only=true`، `would_import=[]`، `production_db_approved=false`. لا كتابة إلى DAMAN POS.

## 8. الحفاظ على الأدلة والاختبارات

كل أدلة V5/V5.1 محفوظة؛ لم يُحذَف شيء. الربط الدقيق للإعداد/رقم القطعة انتقل إلى **طبقة إثراء اختيارية** دون
كسر الاختبارات السابقة. إجمالي Python **317/317** (302 سابقة + 15 جديدة). مجموعة GMC (TypeScript) **429/429**.

## 9. التحقّق
`git diff --check` نظيف. Dev DB: device_models=15، mobile_device_profiles=15 — **صفر كتابة**. لا staging لأي
data/صور/Excel/جرد. لا تغييرات UI/IPC/POS/migration.

## 10. الحوكمة
هوية على مستوى الموديل. ألوان/سعات خيارات. الوسائط تُربَط بالموديل(+لون) بلا سعة/قطعة. أرقام القطع اختيارية.
المتغيّرات المُكتشَفة تلقائياً مرشّحات بحثية فقط. استيراد معاينة فقط. لا كتابة Dev DB.

## 11. الحالة

```
GMC_V6_PRAGMATIC_BATCH_PIPELINE_READY
```
