# GMC — سامسونج V1: تدريب التراجع (Rollback-Only Drill)

الحالة: **تدريب فقط — قاعدة بيانات التطوير الأصلية مفتوحة للقراءة فقط ولم تُكتب إطلاقًا.**

## المنهج
- تُفتح Dev DB الأصلية **للقراءة فقط**، ويُلتقَط سجلها (brands/families/models + أعمدة الملفات المحكومة) إلى **نسخة in-memory**.
- يُستدعى `applySamsungImport` الحقيقي على النسخة in-memory فقط، بـ`approve=true`، ومستخدم اختبار **نشط ومصرَّح** (`mobile_knowledge.import_apply`)، والـManifest المحافظ، والبصمات الحالية المحسوبة داخليًا.
- الأصل لا يُفتح للكتابة أبدًا (`new DatabaseSync(DB, {readOnly:true})`).

## النتائج (14/14 نجحت)
| # | الفحص | النتيجة |
|---|---|---|
| 1 | 13 موديلًا جديدًا | PASS |
| 2 | 3 عائلات جديدة | PASS |
| 3 | 13 Profile جديدة | PASS |
| 4 | 4 ملفات قائمة تُحدَّث (fill_empty فقط) | PASS |
| 5 | كل المعرّفات UUID | PASS |
| 6 | بطارية A55 المنسقة **لم تُستبدَل** (5000mAh) | PASS |
| 7 | `display_resolution` لـA55 مُلئ (كان فارغًا) | PASS |
| 8 | أحداث تدقيق = أجهزة + run ledger (18) | PASS |
| 9 | المصالحة نجحت (created+updated=17) | PASS |
| 10 | مفاتيح idempotency مسجَّلة (17) | PASS |
| 11 | إعادة التشغيل idempotent (0 created / 0 updated) | PASS |
| 12 | حقن فشل ⇒ throw + rollback كامل | PASS |
| 13 | لا صفوف تدقيق بعد التراجع | PASS |
| 14 | **عدّادات Dev DB الأصلية لم تتغيّر** | PASS |

## الإثبات
- التطبيق داخل `runInTransaction` واحد؛ المصالحة (`applied===expected`) داخل المعاملة، وROLLBACK عند أي throw ⇒ **لا استيراد جزئي**.
- overwrite/remove لا يُكتبان (الإسقاط المحافظ يزيلهما قبل التطبيق).
- المخرَج: `data/mobile-catalog-research/samsung-governed-import-v1/samsung_rollback_drill_result.json`.

**DRILL_PASSED · DEV_DB_ZERO_WRITES_CONFIRMED.**
