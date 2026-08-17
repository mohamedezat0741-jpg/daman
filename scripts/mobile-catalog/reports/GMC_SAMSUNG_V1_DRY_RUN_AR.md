# GMC — سامسونج V1: التشغيل التجريبي (Dry Run)

الحالة: **محاكاة فقط — صفر كتابة ملتزَمة على قاعدة بيانات التطوير.**

## 1. الوصول إلى حالة الهدف = لقطة للقراءة فقط
- المُشغِّل (`gmc-run-import-dry-run.ts`) **لا يفتح قاعدة بيانات التطوير إطلاقًا** ولا يحمل أي مقبض لمحرك sqlite — يستحيل عليه الكتابة بحكم التصميم.
- يقرأ فقط لقطة للقراءة فقط: `data/mobile-catalog-research/target-profile-snapshot.json` (مُصدَّرة مرة واحدة خارج خط الأنابيب).
- حارس الأمان يمنع أي رمز لمحرك قاعدة البيانات في كل ملفات `scripts/mobile-catalog`.

## 2. سلامة الاعتماد/القفل (مطابقة دقيقة، لا اعتماد على العدّ)
- كل اعتماد يُطابَق باعتماد قفل واحد بالضبط على (approvalId, deviceId, fieldKey, evidenceHash)، وبسطر دليل مطابق في (evidenceHash + fieldValueHash).
- **الاعتمادات المطابقة: 311**
- **المخالفات: 0**
- الحالة: **OK** (لا يوجد قفل يتيم، ولا اعتماد بلا قفل، ولا اعتماد مكرَّر، وكلها `production_db_approved=false`).

## 3. نتائج المحاكاة
| المقياس | القيمة |
|---|---|
| الأجهزة الجاهزة (READY_FOR_IMPORT_PREVIEW) | **17** |
| العقود المبنية | 17 |
| Insert (إدراج جديد) | **17** |
| Update | 0 |
| Skip (تكراري/idempotent) | 0 |
| Blocked | 0 |
| السجلات الحالية في الهدف | 15 |
| تعارضات القيمة الحقيقية | 0 |
| **الكتابات الملتزَمة الفعلية** | **0** |

جميع الأجهزة الـ17 = **Insert**؛ لأن معرّفات الهدف البحثية (`samsung-sm-…`) لا تتصادم مع معرّفات UUID الخمسة عشر القائمة.

## 4. الحتمية والـ Idempotency
- بصمة كل جهاز + مفتاح idempotency حتميان ومستقلان عن الترتيب.
- إعادة التشغيل على نفس المصدر تُنتج نفس البصمات ونفس النتائج.
- لو وُجد الهدف ببصمة مطابقة → `skip_idempotent`؛ وببصمة مختلفة → `update` مع `staleFingerprint`.

## 5. المخرجات (غير متتبَّعة)
`samsung_device_import_preview.csv` · `samsung_expected_mutations.csv` · `samsung_import_conflicts.csv` · `samsung_approval_lock_integrity.csv` · `samsung_reconciliation_preview.json`.

## 6. الإثبات
**DEV_DB_ZERO_WRITES_CONFIRMED** — عدّ صفوف `mobile_device_profiles` وباقي جداول `mk_`/`products` لم يتغيّر قبل وبعد التشغيل.
