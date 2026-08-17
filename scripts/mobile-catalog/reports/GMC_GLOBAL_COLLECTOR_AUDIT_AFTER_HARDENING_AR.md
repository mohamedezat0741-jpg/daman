# GMC — Global Collector V2: تدقيق ما بعد التحصين (BEFORE vs AFTER)

الحالة: **تدقيق محدود حقيقي — لا Full Batch، لا Import، لا كتابة Dev DB. مرشّحات بحثية فقط.**

## المقارنة
| المجموعة | V1 (قبل) | V2 (بعد التحصين) |
|---|---|---|
| Samsung (10 A-series) | 10 missing (حاول صورًا من صفحة الفئة ورفضها) | 10 missing — **بوابة الهوية** ترفض قبل الصور: `MODEL_NOT_FOUND_OFFICIALLY` (روابط الكاتالوج على مستوى الفئة) |
| Apple (10) | **2 collected** + 1 review + 7 missing | **0 collected** + 1 review + 9 missing · **9/10 هوية مؤكَّدة** |
| Xiaomi (5) | blocked | 5 blocked بصدق (mi.com anti-bot؛ بلا bypass) |

## تصحيحات جوهرية
- **إيجابيات Apple الكاذبة (2) صُحِّحت**: أصول صفحة compare المشتركة كانت تُقبل كـ`collected` في V1؛ الآن تُصنَّف `WEAK_MATCH_REVIEW_REQUIRED`/`missing` لأنها بلا رقم/variant دقيق ⇒ لا تُقبل. `iPhone Air` (بلا رقم موديل) ⇒ `OFFICIAL_FAMILY_ONLY` ⇒ review.
- **الهوية منفصلة عن الصورة**: Apple الآن **9 هوية مؤكَّدة** (صفحات المنتج الرسمية تُثبت الموديل) رغم أن القبول الأدق للصورة أعطى 0 collected — وهذا سلوك fail-closed صحيح (لا قبول بلا ربط دقيق + bytes مُتحقَّقة).
- **Samsung**: البوابة تمنع «الجمع» من صفحات الفئة؛ الجمع الدقيق يتطلب صفحات موديل رسمية (اكتشاف per-model — تحسين Adapter لاحق).
- **تصحيح التكرار**: كشف التكرار صار مستمرًا بين الجلسات (sha + pHash) لا داخل الجلسة فقط.

## ملخص AFTER
- identity confirmed: Apple 9، Samsung 0، Xiaomi 0 (blocked).
- exact image collected: 0 (لا إيجابيات كاذبة).
- review required: Apple 1.
- missing: Samsung 10، Apple 9.
- blocked: Xiaomi 5.
- false-positive corrections: **Apple 2** (compare-page).
- duplicate corrections: كشف مستمر عبر الجلسات مفعَّل.
- human approvals: **0** · actual imports: **0** · كل `human_*`/`production_db_approved=false`.

## المخرجات (غير متتبَّعة)
`data/mobile-catalog-research/global-batch-1-hardening/{samsung,apple,xiaomi}/` (attempts + current_* + reconciliation + review_required + Excel).

الحالة النهائية: `GLOBAL_MOBILE_CATALOG_COLLECTOR_V2_READY_FOR_CONTROLLED_BATCH_COLLECTION`.
