# GMC — سامسونج V1: سطح الاستيراد المحكوم (Governed Import Surface)

## 1. القرار المعماري
يوجد سطح آمن قائم (`MobileKnowledgeImportService` + `MobileKnowledgeRepository`) لكنه يفتقر إلى حوكمة سامسونج (البصمات، مطابقة القفل الدقيقة، manifest، التدقيق لكل جهاز). لذلك أضفنا خدمة محكومة رفيعة **تعيد استخدام** المستودع (find-or-create + معاملة) دون كتابة SQL من السكربتات:

- **`app/server/services/mobile-knowledge/samsung-import.service.ts`** — `previewSamsungImport` + `applySamsungImport`.
- إضافات مستودع دنيا: `findFamilyIdByBrandNormalized` (قراءة)، `readGovernedProfile` (قراءة)، `writeGovernedProfile` (كتابة أعمدة ضمن قائمة بيضاء مغلقة).

## 2. الحل القانوني للهوية (Canonical Resolution)
- حتمي على **normalized brand + normalized commercial model** عبر `device_models(brand_id, normalized_name)` الفريد.
- لا slug، لا fuzzy، لا اسم تجاري وحده، لا Last-Write-Wins.
- التصنيفات: `MATCH_EXISTING_DEVICE_MODEL` / `CREATE_DEVICE_MODEL_REQUIRED` / `AMBIGUOUS_TARGET_MATCH` (محجوب) / `BLOCKED_IDENTITY_COLLISION` (محجوب).

## 3. `previewSamsungImport` — قراءة فقط
- يحل كل جهاز، يصنّف الإجراء، يحسب إدراجات الأب المتوقعة (عائلة/موديل) وإدراج/تحديث/تخطي الملف، ويعيد بصمة الهدف.
- **لا معاملة، لا كتابة، لا findOrCreate** (محروس).

## 4. `applySamsungImport` — الكاتب الوحيد، مُقيَّد بالكامل (لا يُنفَّذ هذه المرحلة)
الشروط قبل أي كتابة:
1. `approve === true` صريح.
2. `actorUserId` صالح.
3. `expectedDatasetFingerprint` مطابق (وإلا `stale_dataset_fingerprint`).
4. `expectedTargetFingerprint` مطابق لحالة السجل الحالية (وإلا `stale_target_fingerprint`).
5. **manifest اعتماد بشري كامل**: كل جهاز `human_import_approved` (و`human_fields_approved` لأي `update_profile`)، وإلا `human_approval_incomplete`.
6. **سلامة قفل الاعتماد لكل جهاز** (`approvalLockOk`)، وإلا `approval_lock_integrity_failed`.
7. أعمدة ضمن القائمة البيضاء فقط (`GOVERNED_PROFILE_COLUMNS`)؛ أي عمود آخر ⇒ `governed_column_not_allowed`.

التنفيذ داخل **معاملة واحدة**: find-or-create (brand→family→model) ثم `writeGovernedProfile`، تدقيق لكل جهاز، **مصالحة قبل الالتزام**، و**ROLLBACK كامل عند أي فشل — لا استيراد جزئي**. Idempotency: بصمة الأعمدة تُطابَق مع الملف القائم ⇒ `skip_idempotent`.

## 5. الحدود
لا منتجات/مخزون/أسعار/صندوق/مبيعات، لا claims/provenance/embeddings، لا شبكة، لا IPC/UI. مثبَّت بحارس أمان مصدري (`samsung-import-safety-guard.test.ts`).
