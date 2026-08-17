# تقرير V5 — مطابقة بذرة الماستر لـ Apple (Master Reconciliation)

> مرشحات بحثية فقط — بذرة الماستر ليست دليلاً بذاتها أبداً.

## 1. المبدأ

نطابق الاكتشاف الرسمي الحيّ (الأجهزة القانونية الحالية) مقابل صفوف Apple في بذرة الماستر (40 صفاً).
**بذرة الماستر وحدها ليست إثباتاً**، ولا تأكيد تاريخي دون دليل رسمي.

## 2. النتيجة

40 صف Apple في البذرة → 8 أجهزة حالية مُكتشَفة رسمياً:

| نوع المطابقة | العدد | المعنى |
|---|---|---|
| CURRENT_EXACT_MATCH | 8 | صف البذرة يطابق جهازاً قانونياً حالياً مُكتشَفاً |
| APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED | 32 | غير موجود في الاكتشاف الحالي — لم يُتحقَّق من دليل تاريخي رسمي بعد |

**لا** صف بُذِّر تلقائياً كـ "تاريخي مؤكَّد" أو "حالي" دون اكتشاف رسمي.

## 3. الحالات المدعومة

`CURRENT_EXACT_MATCH` · `CURRENT_VARIANT_MATCH` · `APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED`
· `APPLE_HISTORICAL_OFFICIAL_MATCH` · `AMBIGUOUS_MATCH` · `UNVERIFIED_SEED`
· `DUPLICATE_SEED_REVIEW_REQUIRED` · `NAME_CORRECTION_REVIEW_REQUIRED` · `REGION_REVIEW_REQUIRED`.

## 4. الأجهزة الحالية الثمانية المطابِقة

iPhone 17، iPhone 17 Pro، iPhone 17e، iPhone Air، iPhone 16 Pro، iPhone 16e، iPhone 15 Pro، iPhone 14.

## 5. الـ32 غير المُتحقَّق منها (عيّنة)

iPhone 17 Pro Max، 16 Pro Max، 16 Plus، 16، 15 Pro Max، 15 Plus، 15، 14 Pro Max… — أجيال/متغيّرات غير ظاهرة في
صفحة `apple.com/iphone/` الحالية. تبقى `NOT_YET_CHECKED` حتى يُجرى بحث تاريخي رسمي (خارج نطاق V5).

## 6. المخرجات
`apple_master_reconciliation.csv` · `apple_historical_pending.jsonl` (32 صفاً بانتظار دليل رسمي).

## 7. الحوكمة
لا تأكيد تاريخي بلا دليل رسمي. لا استيراد. لا موافقات. مرشحات بحثية فقط.
