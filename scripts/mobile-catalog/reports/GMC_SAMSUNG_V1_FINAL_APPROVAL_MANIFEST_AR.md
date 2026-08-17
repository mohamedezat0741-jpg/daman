# GMC — سامسونج V1: بيان الاعتماد النهائي (Final Approval Manifest)

الحالة: **بانتظار قرار بشري نهائي. لم يُنفَّذ Import فعلي.** كل الأعلام false.

## بنية البيان (لكل جهاز)
| الحقل | المعنى |
|---|---|
| `sourceDeviceId` | معرّف جهاز البحث |
| `reviewedDatasetFingerprint` | بصمة مجموعة البيانات المحسوبة داخليًا وقت المراجعة |
| `reviewedDeviceFingerprint` | بصمة أعمدة الجهاز |
| `reviewedTargetFingerprint` | بصمة حالة سجل الهدف |
| `reviewedTargetModelId` | UUID الهدف القانوني (أو null للإنشاء) |
| `reviewedExpectedAction` | الإجراء المتوقّع |
| `reviewedFieldKeys` | حقول البحث المعتمدة |
| `reviewedEvidenceHashes` | بصمات الأدلة |
| `human_identity_approved` | اعتماد الهوية القانونية |
| `human_fields_approved` | اعتماد الحقول |
| `human_import_approved` | اعتماد الاستيراد |
| `human_overwrite_approvals` | `{ fieldKey: boolean }` لكل تجاوز |
| `approvedByActorId` | منفّذ الاعتماد (يجب أن يطابق منفّذ التطبيق) |
| `approvedAtIso` | وقت الاعتماد |

## الربط بالمحتوى (قبل التطبيق)
تُقارَن كل قيمة `reviewed*` حرفيًا بالـpreview الحالي. أي انحراف في: بصمة البيانات، بصمة الجهاز، بصمة الهدف، UUID الهدف، الإجراء المتوقّع، قائمة الحقول، أو بصمات الأدلة ⇒ **`human_approval_manifest_stale`**. البيان الذي يحوي Booleans فقط أو ناقصًا يُرفض.

## البوابات المتسلسلة في `applySamsungImport` (غير منفَّذ)
1. `approve===true`.
2. المنفّذ: موجود + نشط + صلاحية `mobile_knowledge.import_apply` + مطابقة `approvedByActorId`.
3. `stale_dataset_fingerprint` (إعادة حساب داخلي).
4. سلامة الاعتماد/القفل الداخلية لكل جهاز.
5. الربط بالمحتوى (أعلاه).
6. سياسة الحقل: overwrite يتطلب اعتماد الحقل؛ removal ممنوع.
7. معاملة واحدة + مصالحة + ROLLBACK كامل (لا استيراد جزئي).

## الملخّص
| المقياس | القيمة |
|---|---|
| أجهزة جاهزة | 17 |
| create_model + insert_profile | 13 |
| update_profile | 4 |
| family creates | 3 |
| blocked | 0 |
| حقول تتطلب اعتماد overwrite | 36 |
| مستبعَد (هوية فقط) | Galaxy S24 Ultra |
| committedWrites | 0 |
| كل أعلام الاعتماد | false |

## الحواجز المتبقّية قبل الاستيراد الفعلي
1. **قرار بشري صريح** يملأ البيان (بما فيه `human_overwrite_approvals` لكل حقل مطلوب) بمنفّذ نشط مصرَّح.
2. **أمر بشري جديد صريح** لاستدعاء `applySamsungImport({approve:true,…})` ببصمات مطابقة.
3. **جدول ledger دائم مخصّص** (مؤجَّل؛ حاليًا يُستخدم `mk_knowledge_audit_events` INSERT-only).

الحالة النهائية: `SAMSUNG_V1_APPLY_SECURITY_HARDENED_READY_FOR_FINAL_HUMAN_DECISION`.
