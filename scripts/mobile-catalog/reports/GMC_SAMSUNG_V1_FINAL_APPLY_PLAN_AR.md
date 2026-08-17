# GMC — سامسونج V1: خطة التنفيذ النهائية (Final Apply Plan)

الحالة: **خطة فقط — لا تُنفَّذ على Dev DB. لم يُنفَّذ Import فعلي.**
**17 مرشّح قرار بشري · 0 اعتماد بشري فعلي · 0 استيراد فعلي.** كل الأعلام البشرية `false`؛ `approvedByActorId=null`؛ `approvedAtIso=null`.

## 1. المدخلات المتوقعة (المحافظة)
| المقياس | القيمة |
|---|---|
| موديلات جديدة | **13** |
| Profiles جديدة | **13** |
| عائلات جديدة (Galaxy S / M / F) | **3** |
| أجهزة قائمة تحصل على fill_empty | **4** |
| حقول overwrite مرفوضة | 9 لكل جهاز قائم (36 إجمالًا) |
| حقول remove | 0 |
| blocked | 0 |

## 2. حقول fill_empty لكل جهاز قائم
- Galaxy A55 5G → `display_resolution`
- Galaxy A35 5G → `display_resolution`
- Galaxy A25 5G → `display_resolution`
- Galaxy A15 5G → `display_resolution`

(كل جهاز قائم: عمود واحد آمن فقط؛ باقي الأعمدة overwrite مرفوضة أو unchanged.)

## 3. حقول overwrite المرفوضة (لكل جهاز قائم)
`display_size` · `display_refresh_rate` · `front_camera_summary` · `ram_options_json` · `storage_options_json` · `nfc_available` · `os` · `battery_capacity` · `raw_specs_json` — كلها `human_overwrite_approvals=false` (حماية البيانات المنسقة).

## 4. البصمات والتدقيق
- `datasetFingerprint` و`targetFingerprint`: في `samsung_final_apply_plan.json`.
- أحداث تدقيق متوقعة: **18** (17 جهازًا + حدث run ledger).
- كل حدث جهاز يحمل: dataset/target/device fingerprints، idempotencyKey، oldValuesHash، newValuesHash، approvedFieldKeys، evidenceHashes، humanApprovalManifestHash، expectedAction، actorUserId.

## 5. المتطلبات قبل التنفيذ
- **الصلاحية**: `mobile_knowledge.import_apply` على مستخدم نشط، و`approvedByActorId` = منفّذ التطبيق.
- **النسخ الاحتياطي**: لقطة احتياطية لـDev DB قبل أي تطبيق فعلي.
- **run-ledger**: `mk_knowledge_audit_events` (INSERT-only) لهذه الدفعة؛ جدول ledger مخصّص **تحسين لاحق وليس مانعًا**.

## 6. أوامر التراجع والمصالحة
- التطبيق داخل `runInTransaction` واحد؛ المصالحة `applied===expected` داخل المعاملة، وROLLBACK عند أي throw (لا استيراد جزئي).
- بعد التطبيق: قارن العدّادات بالخطة؛ عند أي فرق ⇒ استرجع من النسخة الاحتياطية.
- التدريب أثبت السلوك كاملًا على نسخة in-memory (14/14).

## 7. الحواجز المتبقّية قبل التنفيذ الفعلي
1. قرار بشري صريح يربط `approvedByActorId` بمستخدم نشط مصرَّح ويملأ `approvedAtIso`.
2. أمر بشري جديد صريح يستدعي `applySamsungImport({approve:true,…})` بالبصمات الحالية.
3. أخذ نسخة احتياطية لـDev DB.

**لا تُنفَّذ هذه الخطة على Dev DB.** الحالة: `SAMSUNG_V1_CONSERVATIVE_APPLY_PLAN_READY_FOR_EXPLICIT_EXECUTION`.
