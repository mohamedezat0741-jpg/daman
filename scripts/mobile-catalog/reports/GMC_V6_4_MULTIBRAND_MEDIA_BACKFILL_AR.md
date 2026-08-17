# تقرير V6.4 — التعبئة الرسمية للوسائط متعدّدة العلامات (Multi-Brand Official Media Backfill)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا التقاط مُشرَف، لا متصفّح يدوي، لا تفعيل للمُحوّلات المعلّقة، لا كتابة Dev DB.

## 1. الهدف

خطّ تعبئة وسائط **مُدرك للعلامة** لكل سجلات V6.3 التي لا تزال `REVIEW_REQUIRED / MODEL_IMAGE_MISSING`، عبر:
Samsung · POCO · Xiaomi · Redmi + سجلّات Apple غير المحلّة (iPhone Air). دفعة واحدة، headless، غير مراقَبة.

## 2. المعمارية (`v64/`)

`brand_media_registry · source_strategy · candidate_extractor · media_classifier · exactness_validator ·
downloader · deduplicator · backfill_engine · reconciler · invariant_engine · output_writer ·
run_multibrand_media_backfill`.

الربط عند **العلامة + الموديل + لون اختياري** فقط — لا سعة/SKU/رقم قطعة/اختيار يدوي. مصادر المُصنّعين الرسمية فقط.

## 3. استراتيجيات المصادر لكل علامة

- **Apple**: يعيد استخدام محلّل V6.2 متعدّد المصادر (المنتج/المواصفات/المقارنة/الدعم/الأخبار).
- **Samsung**: samsung.com (صفحة المنتج/السلسلة) · newsroom · **images.samsung.com** (P6PIM) · JSON/SSR · أدلة V4/V4.3.
- **POCO**: poco.net (المنتج/القائمة) · JSON/SSR · **i01.appmifile.com** · روابط V6.3 المحفوظة.
- **Xiaomi/Redmi**: mi.com (عالمي/إقليمي) · حالة الصفحة · بيانات JSON/SSR · **i01.appmifile.com / fdn.mi.com**.

## 4. دقّة الهوية (brand + generation + variant)

`exactness_validator` يرفض العلامة/الجيل/المتغيّر الخطأ: Samsung Galaxy S25 Ultra ≠ S24 Ultra ≠ S25 (base) ·
POCO F8 Ultra ≠ F8 (base) · Pro ≠ Pro Max · 4G ≠ 5G. رمز العلامة + رمز الموديل الأساسي يجب أن يظهرا في رابط الأصل
الرسمي، مع حضور علامة المتغيّر المطلوبة وغياب المتغيّرات الأقوى.

## 5. النتيجة الحيّة (headless، صفر تفاعل بشري)

**11 من 23 هدفاً مُحلَّلة**:

| العلامة | أهداف | مُحلَّل | المصدر | ملاحظة |
|---|---|---|---|---|
| **Samsung** | 10 | **10** | samsung.com / images.samsung.com | صور موديل رسمية (مثل Galaxy S25 Ultra 988×810، Galaxy A17 5G 802×615) |
| **Apple** | 1 | **1** | multi-source (V6.2) | **iPhone Air** أخيراً محلول |
| POCO | 12 | 0 | poco.net (headless) | `NO_CANDIDATES_FOUND` × 12 (لا CDN packshot قابل للاستخراج headless) |
| Xiaomi/Redmi | 0 | 0 | — | لا أهداف (لم يُكتشَف موديلات في V6.3) |

### الحالة العالمية بعد V6.4 (40 موديلاً قانونياً)
- CATALOG_READY = 1 · CATALOG_READY_WITH_OPTIONAL_GAPS = **27** · REVIEW_REQUIRED = **12** (POCO فقط) ·
  صور مُتحقَّقة = **17** (Apple 7 كامل، Samsung 10 جديدة) · تعارضات = 0 · الثوابت **18/18 ناجحة**.
- **Apple 8/8 مُصوَّرة بالكامل** (iPhone Air محلول). **Samsung 20/20 لها صورة** (10 مُتحقَّقة + 10 أدلة رسمية).

### الحفاظ (لا تخفيض)
iPhone 17 (5120×2880) وiPhone 17e وكل صور V6.2 وصور Samsung السابقة — **محفوظة، لم تُخفَّض** (الثابت I3).

## 6. الثوابت (18، fail-closed) — كلّها ناجحة

لا فقدان canonical · صورة واحدة كحدّ أقصى · لا تخفيض للمُتحقَّق · مضيف رسمي فقط · تطابق علامة/جيل/متغيّر دقيق ·
السعة/SKU لا تؤثّر · MIME/بايتات صالحة · hash==الدليل · التكرار عبر الموديلات → مراجعة · المُحوّلات المعلّقة سليمة ·
معاينة استيراد بلا كتابة · Dev DB ثابت · إعادة حتمية · offline بلا شبكة · تقارير العلامات تُطابِق العالمي · Excel==JSON.
**فشل مُغلق: لا لقطة عند انتهاك أي ثابت** (أُثبِت — رُفضت لقطة I9 قبل الإصلاح).

## 7. المخرجات

تحديث V6.3: `primary_images · additional_gallery_images · source_provenance · canonical_devices · review_required ·
collection_report · aggregate_invariant_report · brand_reports · DAMAN_Global_Mobile_Catalog_V6_3.xlsx`.
إضافة: `media_backfill_attempts · media_backfill_failures · media_candidates · media_duplicate_conflicts ·
brand_media_reports`. المحاولات append-only؛ اللقطات ذرّية؛ إعادة حتمية.

## 8. الفجوات المتبقّية والمرحلة التالية

- **POCO (12)**: تحتاج مُحلِّل poco.net مُدرك للـ SSR/JSON (المعرض مُرندَر عبر JS؛ لم تظهر روابط CDN في HTML الثابت).
- **Xiaomi/Redmi**: تحتاج اكتشاف mi.com مُدرك للـ JS أولاً (V6.3 لم يكتشف موديلات).

**المرحلة التالية الموصى بها**: `V6.5 — SSR/JSON deep media parser` لـ POCO/Xiaomi/Redmi، ثم تفعيل تدريجي
للعلامات العشر المعلّقة عبر نفس عقد المُحوّل.

## 9. التحقّق

- اختبارات V6.4: **21/21**. إجمالي Python: **401/401** (380 سابقة + 21، تخطٍّ واحد لبيانات مُتجاهَلة). GMC TS: **429/429**.
- `git diff --check` نظيف. Dev DB: device_models=15، mobile_device_profiles=15 — **صفر كتابة**. صفر تفاعل بشري.

## 10. الحوكمة
مصادر رسمية فقط. وسائط على مستوى الموديل. لا سعة/SKU. المُحوّلات المعلّقة لم تُمَسّ. استيراد معاينة فقط. لا كتابة
Dev DB/UI/IPC/POS/migration.

## 11. الحالة

```
GMC_V6_4_MULTIBRAND_MEDIA_BACKFILL_COMPLETE
```
