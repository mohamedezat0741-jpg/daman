# GMC — سامسونج V1: تحصين أمان التطبيق (Apply Security Hardening)

الحالة: **تحصين فقط — لم يُنفَّذ Import فعلي، ولا كتابة على قاعدة بيانات التطوير.**

## القضايا الست

### 1) سلامة الاعتماد داخليًا (لا Boolean موثوق)
حُذف `approvalLockOk`. الخدمة تستقبل الحزمة الخام (`approvals` + `evidenceLocks` + `evidenceRows`) وتتحقق داخليًا بالمطابقة الدقيقة لكل جهاز:
- كل اعتماد له قفل واحد بالضبط + دليل مطابق (deviceId/fieldKey/evidenceHash/fieldValueHash)، و`productionDbApproved=false`.
- يُكشف: `duplicate_approval` · `approval_without_matching_lock` · `orphan_lock` · `no_evidence_row` · `evidence_hash_mismatch` · `field_value_hash_mismatch` · `production_db_approved_not_false` · `approval_field_not_imported` · `imported_field_without_approval`.
- أي مخالفة ⇒ **BLOCKED_APPROVAL_LOCK_INTEGRITY**. لا bypass من المستدعي.

### 2) بصمة مجموعة البيانات محسوبة داخليًا
`computeSamsungDatasetFingerprint(input)` تُحسب من التمثيل القانوني المرتب (deviceId، الموديل التجاري، brand/model المُطبَّع، رمز العائلة، الشبكة، الإقليم، الهدف القانوني أو علامة الإنشاء، الإجراء المتوقّع، الأعمدة المحكومة وقيمها، الحقول المستبعدة، approvalIds، evidenceHashes، fieldValueHashes، بصمة الجهاز، مفتاح idempotency). `preview` يعيد `computedDatasetFingerprint`؛ و`apply` يعيد حسابها ويقارنها ⇒ أي اختلاف `stale_dataset_fingerprint`. المستدعي لا يمرّر بصمة مصدر موثوقة.

### 3) اعتماد بشري مربوط بالمحتوى
استُبدل الـBoolean بـmanifest لكل جهاز يحوي: `reviewedDatasetFingerprint`، `reviewedDeviceFingerprint`، `reviewedTargetFingerprint`، `reviewedTargetModelId`، `reviewedExpectedAction`، `reviewedFieldKeys`، `reviewedEvidenceHashes`، الأعلام الثلاثة، `human_overwrite_approvals`، `approvedByActorId`، `approvedAtIso`. قبل التطبيق تُقارَن كل قيمة حرفيًا بالـpreview الحالي ⇒ أي انحراف `human_approval_manifest_stale`؛ ويجب أن يطابق `approvedByActorId` منفّذ التطبيق (`actor_manifest_mismatch`).

### 4) تفويض المنفّذ (Actor)
`applySamsungImport` يستقبل `AuthorizationContext`. يتحقق: المستخدم موجود في `users` و`is_active=1`، وله صلاحية `mobile_knowledge.import_apply` (أُضيفت للسجل: administration/critical/impliedBy `admin.manage`). الأخطاء: `actor_not_found` · `actor_inactive` · `actor_unauthorized` · `actor_manifest_mismatch`. المنفّذ النظامي غير المدعوم بمستخدم نشط مصرَّح يُرفض.

### 5) سياسة تحديث آمنة على مستوى الحقل
للأجهزة القائمة يُنتَج diff لكل عمود: `unchanged` (تخطٍّ) · `fill_empty` (بعد `human_fields_approved`) · `overwrite_existing` (يتطلب `human_overwrite_approvals[field]=true`) · `remove_value` (**ممنوع**). لا NULL فوق قيمة، لا Last-Write-Wins. أي تجاوز غير معتمد ⇒ `BLOCKED_EXISTING_VALUE_OVERWRITE`؛ أي إزالة ⇒ `BLOCKED_EXISTING_VALUE_REMOVAL`. التطبيق يمرّر لـ`writeGovernedProfile` الأعمدة المعتمَدة المتغيّرة فقط.

### 6) Idempotency وتدقيق داخليان
`deviceFingerprint` و`idempotencyKey` يُحسبان داخليًا فقط (لا قيمة موثوقة من المستدعي). حدث تدقيق لكل جهاز يحوي: datasetFingerprint، targetFingerprint، deviceFingerprint، idempotencyKey، oldValuesHash، newValuesHash، approvedFieldKeys، evidenceHashes، humanApprovalManifestHash، expectedAction، actorUserId. **السجل الدائم:** لا يوجد جدول ledger مخصّص؛ سُجّل الحدث + ملخّص التشغيل في `mk_knowledge_audit_events` (INSERT-only). جدول ledger مخصّص **مؤجَّل كـBlocker موثَّق** (لا Migration هذه المرحلة).

## المعاينة
عبر الخدمة الحقيقية (Dev DB للقراءة فقط): 13 create_model+insert_profile · 4 update_profile · 3 family creates · 0 blocked · 36 حقل يتطلب اعتماد overwrite · committedWrites=0 · **DEV_DB_ZERO_WRITES_CONFIRMED**. كل قيم الاعتماد تظل false.
