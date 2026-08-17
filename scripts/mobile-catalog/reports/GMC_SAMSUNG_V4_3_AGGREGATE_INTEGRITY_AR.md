# تقرير V4.3 — سلامة التجميع لسامسونج (Aggregate Integrity)

> مرشحات بحثية فقط — لا موافقات بشرية، لا استيراد إلى قاعدة بيانات DAMAN، لا كتابة على Dev DB.

## 1. المشكلة المُبلَّغة

في تقرير V4.2 ظهرت تناقضات حسابية جوهرية جعلت التجميع غير موثوق:

- المجموع لكل سلسلة: A=9، S=5، Z=7، M=1، F=1 → المتوقع **23**، لكن التجميع أبلغ عن **20** (فُقدت 3 صفوف بصمت).
- التجميع: primary=10، canonical=20 → المفروض `missing_primary=10`، لكن التقرير قال **3**.
- الهوية الدقيقة **12/20** فقط.

## 2. السبب الجذري (سببان حقيقيان)

### السبب الأول — تلوّث التنقّل بين السلاسل (Cross-Series NAV Contamination)
صفحات قوائم `galaxy-z` و`galaxy-m` و`galaxy-f` تحتوي روابط تنقّل/ترويج تشير إلى **Galaxy S25 Ultra**
(وهو موديل تابع لـ `galaxy-s`). المُحلِّل القديم كان يلتقط هذه الروابط ويَنسبها للسلسلة الخطأ، فتضخّم عدّاد
كل سلسلة إلى 23 بينما التجميع كان يحذفها **بصمت** إلى 20 دون تفسير.

النتيجة الحقيقية بعد تنظيف التلوّث: A=9، S=5، Z=6، M=0، F=0 = **20** — وهو العدد الصحيح فعلاً.

### السبب الثاني — تصادم مُعرِّف السجل (`catalog_row_id`)
صفحات PDP المخصّصة (S25/S26/Ultra/Fold/Flip) لا تحمل SKU في الرابط، فكان
`catalog_row_id = "disc:" + primary_sku = "disc:"` لكلّ الأجهزة المخصّصة → تتصادم السجلات ويبقى واحد فقط،
فأعطى `missing_primary=3` الخاطئ (لأنه حُسب من السجلات المتصادمة لا من `canonical − with_primary`).

## 3. الإصلاح

| المحور | قبل (V4.2) | بعد (V4.3) |
|---|---|---|
| فلترة السلسلة عند الاكتشاف | لا يوجد | `series_slug` يُسقِط أي صف سلسلته ≠ سلسلة القائمة |
| مفتاح الهوية القانونية | `_canon_key` ينهار عند فراغ الـ stem | `canonical_key_v2` = (series, region, أرقام, علامات, شبكة, هوية PDP/modelCode) |
| مُعرِّف السجل | `"disc:" + sku` (فارغ للمخصّصة) | مشتق حتمياً من `canonical_key_v2` — فريد ولا يساوي `"disc:"` أبداً |
| `missing_primary` | من السجلات المتصادمة (خطأ) | `canonical − with_primary` (رياضياً) |
| الدمج الصامت | نعم (23→20 دون تفسير) | ممنوع — كل صف مُستبعَد له سبب صريح |

## 4. جدول قبل / بعد (BEFORE / AFTER)

```
per-series raw canonical rows         : {a:9, s:5, z:7, m:1, f:1} = 23
cross-series contaminated rows removed: 3   (Galaxy S25 Ultra في z و m و f)
valid explicit key-merges             : 0
final aggregate canonical             : 20  (23 - 3 - 0 = 20)
record-ID collisions  BEFORE (v4.2)   : 3   (كلها "disc:")
record-ID collisions  AFTER  (v4.3)   : 0
primary count (accepted packshots)    : 10
EXPECTED missing-primary (canon-prim) : 10
GENERATED missing-primary file rows   : 10
INTEGRITY MATCH                       : True
```

## 5. الثوابت الصارمة (Hard Invariants) — كلّها ناجحة

جميع الثوابت الـ12 نجحت (`aggregate_invariant_report.json → all_passed = true`):

1. canonical = عدد المفاتيح الصحيحة المميّزة (20).
2. لا مُعرِّف سجل فارغ أو `"disc:"` مجرّد.
3. مُعرِّفات السجل فريدة (20/20).
4. لا فقدان صامت: included(20) + excluded(3) = إجمالي الصفوف (23).
5. كل صف مُستبعَد له سبب.
6. SKU مميّز حسب (region, SKU).
7. primary ≤ 1 لكل جهاز قانوني.
8. `missing_primary(10) = canonical(20) − with_primary(10)`.
9. ملف missing يطابق الرياضيات (10).
10. `identity_confirmed(12) + unconfirmed(8) = canonical(20)`.
11. ملف unconfirmed يطابق (8).
12. `collected(10) + review(0) + missing(10) + blocked(0) = canonical(20)`.

**فشل التجميع يوقف كل شيء (fail-closed)** — لو انكسر أي ثابت لا يُنتَج تقرير نهائي.

## 6. المخرجات

تحت `data/mobile-catalog-research/global-collector-v4-3-samsung/`:
`per_series_reconciliation.jsonl` · `canonical_key_audit.jsonl` · `aggregate_merge_report.json`
· `aggregate_invariant_report.json` · `samsung_current_canonical_devices.jsonl`
· `samsung_missing_primary_images.jsonl` · `samsung_identity_unconfirmed.jsonl`
· `DAMAN_Samsung_Current_Catalog_V4_3.xlsx` (18 ورقة، Excel==JSON مُتحقَّق منه).

## 7. الحوكمة
لا كتابة على Dev DB (device_models=15، mobile_device_profiles=15 دون تغيير). لا استيراد. لا موافقات. مرشحات بحثية فقط.
