# GMC — سامسونج V1: Hotfix دلالات الاعتماد البشري

## المشكلة
كان المخرَج الآلي `samsung_conservative_human_decision_manifest.json` يُولَّد بأعلام:
`human_identity_approved=true` · `human_fields_approved=true` · `human_import_approved=true`
رغم غياب قرار بشري صريح (`approvedByActorId=null`، `approvedAtIso=null`). هذا يخالف مبدأ: **الاعتماد البشري لا يُنشأ آليًا**.

## الإصلاح
### 1) فصل المرشّح عن الاعتماد
المخرَج الآلي صار **مرشّح أهلية** فقط: `samsung_conservative_human_decision_candidate.json`، لكل جهاز:
- `candidate_identity_eligible` / `candidate_fields_eligible` / `candidate_import_eligible` = true (أهلية تقنية).
- كل `reviewed*` (البصمات، الهدف، الإجراء، الحقول، الأدلة).
- `human_identity_approved` / `human_fields_approved` / `human_import_approved` = **false**.
- `human_overwrite_approvals` كلها false · `overwrite_candidates={}`.
- `approvedByActorId=null` · `approvedAtIso=null`.
لا Runner ولا Projection يحوّل أيًّا منها إلى true.

### 2) بوابة apply جديدة
`applySamsungImport` يرفض قبل أي كتابة أي manifest بلا منفّذ أو بلا وقت قرار:
`approvedByActorId==null || approvedAtIso==null` ⇒ **`human_approval_manifest_unbound`**.

### 3) رابط صريح للمستقبل
`bindHumanDecisionCandidate(candidates, decision)` (نقي، بلا استدعاء فعلي) هو المسار **الوحيد** لتحويل مرشّح إلى manifest قابل للتطبيق، ويشترط: `actorUserId` غير فارغ، `approvedAtIso` غير فارغ، وقرارات صريحة لكل جهاز/حقل. جهاز بلا قرار صريح يُحذَف (لا اعتماد ضمني). لا defaults، ولا اشتقاق من الأهلية/الأدلة/الاختبارات/التدريب.

## المصطلحات المصحّحة
- 311 = **research approval records** (مقفولة بالأدلة) — ليست اعتمادات بشرية.
- 17 = **مرشّحات قرار بشري** — مؤهّلة للمراجعة البشرية.
- **0** اعتماد بشري فعلي · **0** استيراد فعلي.

## سلامة الإسقاط (بلا تغيير)
13 create_model+insert_profile · 4 update_profile (`display_resolution` فقط) · 0 overwrite · 0 removal · 0 blocked.
الأهلية التقنية منفصلة عن حالة الاعتماد البشري؛ نجاح Preview/Drill لا يغيّر الاعتماد.

## التحقق
مرشّحات=17 · اعتمادات بشرية=0 · تدريب التراجع=14/14 · اختبارات الخدمة=50 · الحارس=11 · Dev DB بلا تغيير.
**التنفيذ محجوب في انتظار قرار بشري صريح.**
