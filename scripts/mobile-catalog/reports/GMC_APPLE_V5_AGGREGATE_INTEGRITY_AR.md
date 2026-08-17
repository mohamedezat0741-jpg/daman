# تقرير V5 — سلامة تجميع Apple (Aggregate Integrity)

> مرشحات بحثية فقط — لا كتابة على Dev DB.

## 1. نفس معيار السلامة المُثبَت في Samsung V4.3

طُبِّق نفس معيار fail-closed على كتالوج Apple. **الثوابت العشرة كلها ناجحة**
(`aggregate_invariant_report.json → all_passed = true`):

| # | الثابت | النتيجة |
|---|---|---|
| I1 | لا فقدان canonical صامت (included + excluded = الصفوف) | ✅ |
| I2 | كل صف مُستبعَد له سبب | ✅ |
| I3 | canonical = المفاتيح المميّزة الصحيحة (8) | ✅ |
| I4 | مُعرِّفات سجل فريدة وصالحة (لا `apple:` مجرّد) | ✅ |
| I5 | primary ≤ 1 لكل جهاز | ✅ |
| I6 | `missing(8) = canonical(8) − primary(0)` | ✅ |
| I7 | `confirmed(3) + unconfirmed(5) = canonical(8)` | ✅ |
| I8 | تقسيم حالة السجل = canonical | ✅ |
| I9 | الصور المشتركة بين موديلين → مراجعة | ✅ |
| I10 | Excel == JSON (يُفرَض وقت بناء المصنّف) | ✅ |

## 2. الأرقام النهائية

```
raw discovered rows            : 8
excluded rows                  : 0
canonical devices              : 8
identity confirmed / unconfirmed: 3 / 5
with primary packshot          : 0
missing primary                : 8   (canonical 8 − primary 0)
cross-model duplicate images   : 0
part number variants           : 9
record-ID collisions           : 0
invariants                     : 10/10 PASS
```

## 3. مُعرِّفات السجل الحتمية

كل جهاز قانوني يحصل على `catalog_row_id` حتمي فريد مشتق من `APPLE_V1` (SHA256 مقتطع بادئة `apple:`) — لا فارغ،
لا تصادم. (الثابت I4 ناجح، مُثبَت باختبار `test_15`.)

## 4. Excel == JSON

مصنّف `DAMAN_Apple_Current_Catalog_V5.xlsx` (19 ورقة) — تُفرَض مطابقة إجماليات Excel للـ JSON بـ assert وقت البناء
(canonical=8، missing=8، unconfirmed=5، primary=0، confirmed=3). فشل المطابقة يوقف الحفظ.

## 5. المخرجات
`per_source_reconciliation.jsonl` · `canonical_key_audit.jsonl` · `aggregate_invariant_report.json`
· `canonical_devices.jsonl` · `current_device_records.jsonl` · `missing_primary_images.jsonl`
· `identity_unconfirmed.jsonl` · `review_required.jsonl` · `collection_report.json`.

## 6. الحوكمة
لا كتابة على Dev DB (models=15، profiles=15). لا استيراد. لا موافقات. مرشحات بحثية فقط.
