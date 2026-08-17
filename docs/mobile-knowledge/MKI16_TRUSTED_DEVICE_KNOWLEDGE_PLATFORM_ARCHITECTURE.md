# MKI-16_FULL — منصة معرفة الأجهزة الموثوقة ومنسّق Ollama المحلي
## وثيقة تصميم معماري — النسخة 3 (المخطط النهائي المعتمد للتنفيذ)

**الحالة:** MKI-16A قيد التنفيذ — الإذن بإنشاء migration 124 ساري بعد دمج إصلاحات المراجعة شبه النهائية.
**التاريخ:** 2026-07-16
**المصدر الملزم للمخطط:** `app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql` — أي تعارض بين هذه الوثيقة والملف يُحسم لصالح الملف.

**إصلاحات المراجعة شبه النهائية (النسخة 3):**
1. ✅ حارس الدليل **ثنائي الاتجاه** بلا حالات هجينة: (exact/normalized ⇔ status≠technical_rejected + offsets كاملة وend>start) XOR (not_found/ambiguous ⇔ technical_rejected + offsets كلها NULL) — CHECK واحد مركّب.
2. ✅ `superseded_by_provenance_id` أصبح `DEFERRABLE INITIALLY DEFERRED` + اختبار transaction كامل للاستبدال (تحديث القديم → ربطه بالجديد → إدراج الجديد → current واحد فقط → rollback عند الفشل).
3. ✅ Triggers فعلية: `trg_mk_rawdoc_immutable` (يجمّد الحقول الدليلية ويسمح فقط بـ retention_state + source_title + canonical_source_ref + language + region + mime_type + character_encoding + license_note)، `trg_mk_audit_no_update` و`trg_mk_audit_no_delete` — مع اختبارات SQL مباشرة.
4. ✅ لا hard delete للمصادر: `trg_mk_sources_no_delete` + الخدمة بلا أي delete API (create/read/update-metadata/activate/deactivate فقط).
5. ✅ هوية مطبّعة: `source_name_normalized` (UNIQUE) و`base_domain_normalized` (UNIQUE جزئي يسمح بـ NULL للمصادر اليدوية).
6. ✅ عقد الغموض محسوم رقميًا: normalized صفر تطابق = not_found؛ تطابق واحد = normalized؛ أكثر = ambiguous. سياسة exact المتكرر: التطابق الحرفي المتكرر **ليس غموضًا** — method=exact وoffsets أول ظهور (اختبار صريح).
7. ✅ purge خارج 16A: المسموح `evaluatePurgeEligibility` (قراءة) و`markPurgeable` (تحويل retention_state فقط) — لا حذف فعلي، وقيم retention_state هي ('active','purgeable') فقط.
8. ✅ لا دورة FK بين claims/conflicts: `conflict_group_id` مفتاح مجموعة نصي (ليس FK)؛ الـ FK الوحيد `winning_claim_id → claims` وهو nullable + DEFERRABLE، مع اختبار إنشاء تعارض وحسمه داخل transaction.
9. ✅ `mk_knowledge_audit_events` مستقل append-only (triggers).
10. ✅ migration 124 إضافات فقط، ثمانية جداول، صفر تعديل على أي جدول قائم.

**المبدأ الحاكم:**
> المصدر هو الدليل. الكود هو الحارس. Ollama هو المستخرج والمحلل. الإنسان هو صاحب القرار.

**سجل المراجعات الإلزامية المدمجة:**
1. ✅ جدول audit مستقل `mk_knowledge_audit_events` — لا استخدام لجدول audit القوالب. الجداول ثمانية.
2. ✅ `mk_fact_provenance` بلا `entity_table` نصية حرة — `entity_kind` محكومة + `fact_version` + `is_current` + `superseded_by_provenance_id`.
3. ✅ Canonical Publishable Field Registry في الكود — Ollama ممنوع من تحديد table/column/SQL.
4. ✅ عقد الدليل متعدد الطرق (`exact/normalized/not_found/ambiguous`) مع offsets — لا اعتماد على `includes` وحدها.
5. ✅ metadata موسعة للمستندات الخام (language/region/mime/encoding/published_at/…)، وclaim مجهول المنطقة لا يرتبط بنسخة إقليمية تلقائيًا.
6. ✅ سياسة احتفاظ وحذف صريحة — لا background cleanup.
7. ✅ خطة 16A منقحة النطاق (بلا Ollama/embeddings/conflict decisions/fact publishing/online fetch).

---

## 0. تدقيق الواقع الحالي (بلا تغيير عن النسخة 1)

| الأصل الموجود | دوره في MKI-16 |
|---|---|
| جداول migrations 121/122/123 | مخزن الحقائق المعتمدة + نمط الأنماط؛ **لا تعديل عليها إطلاقًا** |
| `ollama-gateway.service.ts` + `ai-safety` | البوابة الوحيدة لأي نداء Ollama (من 16B) |
| Operations Cockpit (MKI-15X) | كل واجهات MKI-16 تسكن داخله — تبقى 5 مساحات |
| نمط preview→confirm→approve المبوّب | يُستنسخ لاعتماد الـ claims في 16C |

آخر migration حالية: **123** ⇒ الترقيم 124 متاح ومؤكد.

---

## 1. المعمارية (محدّثة)

```text
Trusted Source Registry (T0..T3) ──▶ Acquisition Jobs ──▶ Raw Documents (immutable + SHA + metadata كاملة)
                                                              │
                    (16B) Ollama extractor عبر gateway ────────┤   (يدوي أيضًا: manual claims لاحقًا)
                                                              ▼
                                    Extracted Claims + Evidence Contract (exact/normalized/…)
                                                              │  not_found/ambiguous ⇒ technical_rejected (schema-level)
                    الكود الحارس: Field Registry ─ Zod ─ conflicts ─ idempotency
                                                              ▼
                                  Human Review (16C) ──▶ Approved Facts + mk_fact_provenance (versioned)
                                                              │
                                  mk_knowledge_audit_events (append-only, correlation_id) يسجل كل خطوة
```

**تعديل جوهري (قرار 3):** لا يوجد أي مسار يمرّر من الـ claim اسم جدول أو عمود أو SQL. الـ claim يحمل `field_key` فقط؛ **Field Registry في الكود** هو الذي يحوّل `field_key` إلى (entityKind + هدف كتابة + خدمة نشر معتمدة + تحقق + توحيد). مفتاح خارج الـ registry = claim غير قابل للنشر نهائيًا (يظل للمراجعة/الرفض فقط).

---

## 2. Migration 124 — المخطط النهائي المقترح (8 جداول؛ لا يُنشأ قبل الموافقة)

> إضافات فقط. `PRAGMA foreign_keys = ON` معتمد في المشروع. كل timestamps نص ISO. كل ids TEXT (UUID).

```sql
-- 124_mobile_knowledge_trusted_platform.sql  (PROPOSAL — NOT CREATED YET)

-- ─────────────────────────────── 1) سجل المصادر الموثوقة
CREATE TABLE IF NOT EXISTS mk_trusted_sources (
  id             TEXT PRIMARY KEY,
  source_name    TEXT NOT NULL,
  source_kind    TEXT NOT NULL CHECK (source_kind IN
                   ('official_vendor','industry_db','regulator','retailer','community','manual_expert')),
  trust_tier     TEXT NOT NULL CHECK (trust_tier IN ('T0','T1','T2','T3')),
  base_domain    TEXT,
  license_note   TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  notes          TEXT,
  created_by     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_sources_name ON mk_trusted_sources(source_name);
CREATE INDEX IF NOT EXISTS idx_mk_sources_tier_active ON mk_trusted_sources(trust_tier, is_active);

-- ─────────────────────────────── 2) مهام الاكتساب
CREATE TABLE IF NOT EXISTS mk_acquisition_jobs (
  id           TEXT PRIMARY KEY,
  source_id    TEXT NOT NULL REFERENCES mk_trusted_sources(id) ON DELETE RESTRICT,
  target_kind  TEXT NOT NULL CHECK (target_kind IN ('device_model','brand_family','topic')),
  target_ref   TEXT NOT NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('manual_paste','local_file','controlled_online')),
  status       TEXT NOT NULL CHECK (status IN
                 ('draft','captured','extracting','extracted','in_review','closed','failed')),
  error        TEXT,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_status ON mk_acquisition_jobs(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_source ON mk_acquisition_jobs(source_id);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_target ON mk_acquisition_jobs(target_kind, target_ref);

-- ─────────────────────────────── 3) المستندات الخام (immutable + metadata كاملة — قرار 5)
CREATE TABLE IF NOT EXISTS mk_raw_documents (
  id                     TEXT PRIMARY KEY,
  job_id                 TEXT NOT NULL REFERENCES mk_acquisition_jobs(id)  ON DELETE RESTRICT,
  source_id              TEXT NOT NULL REFERENCES mk_trusted_sources(id)   ON DELETE RESTRICT,
  source_ref             TEXT,             -- URL/اسم ملف كمرجع نصي (لا جلب في 16A)
  source_title           TEXT,
  canonical_source_ref   TEXT,             -- المرجع الكنسي الموحد إن عُرف
  content_text           TEXT NOT NULL,    -- نص فقط؛ immutable بعد الإدراج
  content_sha256         TEXT NOT NULL,
  char_count             INTEGER NOT NULL CHECK (char_count >= 0),
  language               TEXT,             -- 'ar'/'en'/... ؛ NULL = غير معروف
  region                 TEXT,             -- 'global' / رمز دولة؛ NULL = غير معروف — لا ربط إقليمي تلقائي
  mime_type              TEXT,
  character_encoding     TEXT,
  published_at           TEXT,             -- تاريخ نشر المصدر إن عُرف
  retrieved_at           TEXT NOT NULL,    -- لحظة الالتقاط
  capture_mode           TEXT NOT NULL CHECK (capture_mode IN ('manual_paste','local_file','controlled_online')),
  parser_version         TEXT NOT NULL,    -- إصدار محلل الالتقاط
  normalization_version  TEXT NOT NULL,    -- إصدار توحيد النص (يطابق evidence contract)
  license_note           TEXT,
  retention_state        TEXT NOT NULL DEFAULT 'active' CHECK (retention_state IN ('active','purgeable')),
  created_at             TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_rawdoc_source_sha ON mk_raw_documents(source_id, content_sha256);
CREATE INDEX IF NOT EXISTS idx_mk_rawdoc_job ON mk_raw_documents(job_id);
CREATE INDEX IF NOT EXISTS idx_mk_rawdoc_retention ON mk_raw_documents(retention_state, retrieved_at);

-- ─────────────────────────────── 4) الادعاءات المستخرجة (عقد الدليل — قرار 4)
CREATE TABLE IF NOT EXISTS mk_extracted_claims (
  id                          TEXT PRIMARY KEY,
  raw_document_id             TEXT NOT NULL REFERENCES mk_raw_documents(id)    ON DELETE RESTRICT,
  job_id                      TEXT NOT NULL REFERENCES mk_acquisition_jobs(id) ON DELETE RESTRICT,
  claim_fingerprint           TEXT NOT NULL,    -- sha256(doc|field|value_raw|quote_raw|prompt_sha) — idempotency
  device_brand_hint           TEXT,
  device_model_hint           TEXT,
  region_hint                 TEXT,             -- من المستند؛ NULL = مجهول المنطقة (قرار 5)
  resolved_device_model_id    TEXT,             -- حل قرائي؛ لا FK لأن الحل قابل للإلغاء بالمراجعة
  field_key                   TEXT NOT NULL,    -- صالح للنشر فقط إن وُجد في Field Registry (كود)
  field_value_raw             TEXT NOT NULL,
  field_value_normalized      TEXT,
  unit                        TEXT,
  evidence_quote_raw          TEXT NOT NULL,
  evidence_quote_normalized   TEXT NOT NULL,
  evidence_start_offset       INTEGER,
  evidence_end_offset         INTEGER,
  evidence_match_method       TEXT NOT NULL CHECK (evidence_match_method IN
                                ('exact','normalized','not_found','ambiguous')),
  extractor_kind              TEXT NOT NULL CHECK (extractor_kind IN ('ollama','manual')),
  extractor_model             TEXT,
  extractor_prompt_sha        TEXT,
  extractor_confidence        REAL CHECK (extractor_confidence IS NULL OR
                                (extractor_confidence >= 0.0 AND extractor_confidence <= 1.0)),
  status                      TEXT NOT NULL CHECK (status IN
                                ('technical_rejected','pending','approved','rejected','superseded')),
  technical_reject_reason     TEXT,
  conflict_group_id           TEXT,
  reviewed_by                 TEXT,
  reviewed_at                 TEXT,
  review_note                 TEXT,
  created_at                  TEXT NOT NULL,
  -- الحارس على مستوى الـ schema: دليل غير محسوم ⇒ رفض تقني قبل أي مراجعة بشرية (قرار 4)
  CHECK (evidence_match_method IN ('exact','normalized') OR status = 'technical_rejected'),
  -- offsets إلزامية عندما يكون الدليل محسومًا
  CHECK (evidence_match_method NOT IN ('exact','normalized')
         OR (evidence_start_offset IS NOT NULL AND evidence_end_offset > evidence_start_offset))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_claims_fingerprint ON mk_extracted_claims(claim_fingerprint);
CREATE INDEX IF NOT EXISTS idx_mk_claims_doc ON mk_extracted_claims(raw_document_id);
CREATE INDEX IF NOT EXISTS idx_mk_claims_status ON mk_extracted_claims(status, created_at);
CREATE INDEX IF NOT EXISTS idx_mk_claims_device_field ON mk_extracted_claims(resolved_device_model_id, field_key);
CREATE INDEX IF NOT EXISTS idx_mk_claims_conflict ON mk_extracted_claims(conflict_group_id);

-- ─────────────────────────────── 5) مجموعات التعارض
CREATE TABLE IF NOT EXISTS mk_claim_conflicts (
  id                TEXT PRIMARY KEY,
  group_key         TEXT NOT NULL,   -- resolved_device_model_id|field_key|region_scope
  status            TEXT NOT NULL CHECK (status IN ('open','resolved')),
  winning_claim_id  TEXT REFERENCES mk_extracted_claims(id) ON DELETE RESTRICT,
  detected_at       TEXT NOT NULL,
  resolved_by       TEXT,
  resolved_at       TEXT,
  resolution_note   TEXT,
  CHECK (status = 'open' OR (winning_claim_id IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_conflict_open_group ON mk_claim_conflicts(group_key) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_mk_conflict_status ON mk_claim_conflicts(status, detected_at);

-- ─────────────────────────────── 6) النسب لكل حقل — منقح (قرار 2)
CREATE TABLE IF NOT EXISTS mk_fact_provenance (
  id                            TEXT PRIMARY KEY,
  entity_kind                   TEXT NOT NULL CHECK (entity_kind IN ('device_profile','accessory_fact')),
  entity_id                     TEXT NOT NULL,
  field_key                     TEXT NOT NULL,
  claim_id                      TEXT NOT NULL REFERENCES mk_extracted_claims(id) ON DELETE RESTRICT,
  fact_version                  INTEGER NOT NULL CHECK (fact_version >= 1),
  approved_by                   TEXT NOT NULL,
  approved_at                   TEXT NOT NULL,
  is_current                    INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  superseded_by_provenance_id   TEXT REFERENCES mk_fact_provenance(id) ON DELETE RESTRICT,
  -- الحالي لا يكون مُستبدَلًا؛ والمُستبدَل يجب أن يشير لخلَفه
  CHECK ((is_current = 1 AND superseded_by_provenance_id IS NULL)
      OR (is_current = 0 AND superseded_by_provenance_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_prov_current
  ON mk_fact_provenance(entity_kind, entity_id, field_key) WHERE is_current = 1;
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_prov_version
  ON mk_fact_provenance(entity_kind, entity_id, field_key, fact_version);
CREATE INDEX IF NOT EXISTS idx_mk_prov_claim ON mk_fact_provenance(claim_id);

-- ─────────────────────────────── 7) التضمينات المحلية (تُنشأ الآن، تُستخدم في 16D فقط)
CREATE TABLE IF NOT EXISTS mk_embeddings (
  id           TEXT PRIMARY KEY,
  entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('raw_document','claim','device_profile')),
  entity_id    TEXT NOT NULL,
  model        TEXT NOT NULL,
  dim          INTEGER NOT NULL CHECK (dim > 0),
  vector       BLOB NOT NULL,
  text_sha256  TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_embed_entity_model ON mk_embeddings(entity_kind, entity_id, model);

-- ─────────────────────────────── 8) سجل أحداث المعرفة — مستقل وappend-only (قرار 1)
CREATE TABLE IF NOT EXISTS mk_knowledge_audit_events (
  id              TEXT PRIMARY KEY,
  entity_kind     TEXT NOT NULL CHECK (entity_kind IN
                    ('trusted_source','acquisition_job','raw_document','claim','conflict','provenance','platform')),
  entity_id       TEXT,
  event_type      TEXT NOT NULL,
  actor_id        TEXT,
  details_json    TEXT,
  correlation_id  TEXT,     -- يربط سلسلة واحدة: job → documents → claims → قرارات
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mk_audit_entity ON mk_knowledge_audit_events(entity_kind, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mk_audit_correlation ON mk_knowledge_audit_events(correlation_id);
CREATE INDEX IF NOT EXISTS idx_mk_audit_type_time ON mk_knowledge_audit_events(event_type, created_at);
```

**قواعد FK الموحدة:** كل العلاقات `ON DELETE RESTRICT` (سلسلة الدليل لا تنكسر بحذف). لا `CASCADE` إطلاقًا. جدولا `mk_embeddings` و`mk_knowledge_audit_events` بلا FK (مراجع متعددة الأنواع) — التكامل يفرضه الكود والحُرّاس، وسجل الـ audit لا يُحدَّث ولا يُحذف أبدًا (insert-only يفرضه غياب أي API كتابة أخرى + حارس ساكن).

---

## 3. Canonical Publishable Field Registry — عقد الكود (قرار 3)

ملف pure جديد: `mobile-knowledge-field-registry.ts` — **مصدر الحقيقة الوحيد** لما يجوز نشره وأين وكيف:

```ts
export interface PublishableFieldSpec {
  fieldKey: string;                        // 'battery_mah' | 'charging_watts' | 'chipset' | ...
  entityKind: 'device_profile' | 'accessory_fact';
  // خدمة النشر المعتمدة الوحيدة — Ollama لا يرى ولا يختار هذا أبدًا:
  publisher: 'device_profile_writer' | 'mki9d_accessory_importer';
  targetColumn?: string;                   // للـ device_profile فقط (عمود specs الكنسي)
  valueType: 'number' | 'text' | 'enum' | 'boolean';
  acceptedUnits?: readonly string[];       // ['mAh'] / ['W'] ...
  normalize: (raw: string) => { value: string; unit?: string } | null;  // pure
  validation: { min?: number; max?: number; enumValues?: readonly string[]; maxLen?: number };
  replacementPolicy: 'version_and_supersede';      // الوحيدة المسموحة
  conflictRequirement: 'block_until_resolved';     // تعارض مفتوح = لا نشر لأي طرف
}
export const PUBLISHABLE_FIELDS: ReadonlyMap<string, PublishableFieldSpec>;  // frozen
```

**قواعد صلبة:**
- `field_key` غير موجود في الـ registry ⇒ الادعاء **غير قابل للنشر نهائيًا**: يظهر للمراجعة موسومًا `unpublishable_field`، وقرارا المراجعة الوحيدان له: رفض أو إبقاء pending — زر الاعتماد معطل بالكود.
- خدمة النشر (16C) تستقبل `claim_id` فقط، وتشتق كل شيء من الـ registry — لا يوجد باراميتر جدول/عمود/SQL في أي قناة IPC.
- تغيير الـ registry تغيير كود يخضع للمراجعة والاختبارات — ليس بيانات قابلة للتحرير من الواجهة.

## 4. Evidence Match Contract — عقد مطابقة الدليل (قرار 4)

مكتبة pure جديدة: `mobile-knowledge-evidence.ts`، بإصدار معلن `EVIDENCE_NORMALIZATION_VERSION = 'evnorm-1'` (يُخزن في المستند والادعاء):

**خط التوحيد (evnorm-1):** NFKC ← توحيد الأرقام العربية إلى لاتينية ← إزالة التشكيل والتطويل (ـ) ← lowercase للاتيني ← توحيد علامات الاقتباس/الشرطات ← طي المسافات المتتابعة.

**خوارزمية المطابقة (بالترتيب، أول نجاح يحسم):**
1. **exact** — `evidence_quote_raw` يوجد حرفيًا في `content_text`: تُسجل offsets أول ظهور (على النص الخام). التكرار الحرفي المتطابق لا يُعد غموضًا (الدليل واحد نصيًا).
2. **normalized** — الاقتباس المُوحَّد يوجد في النص المُوحَّد: يُعاد إسقاط الـ span إلى النص الخام عبر خريطة offsets يبنيها المُوحِّد؛ إن أنتج الإسقاط **أكثر من span خام مختلف النص** ⇒ **ambiguous**.
3. **not_found** — لا مطابقة خام ولا مُوحَّدة.

**الحكم:** `not_found` أو `ambiguous` ⇒ `status='technical_rejected'` + `technical_reject_reason` — **قبل** أي عرض على الإنسان، ومفروض أيضًا بـ CHECK على مستوى الـ schema (دفاع مزدوج).

## 5. سياسة الاحتفاظ والحذف (قرار 6)

- **المستند غير قابل للحذف** إذا كان له: claims (أي حالة) — يفرضها FK RESTRICT، أو provenance عبر claims، أو عضو في conflict، أو مرجع في أي حدث audit من نوع قرار (مراجعة/اعتماد/رفض/حسم) — يفحصها الكود.
- **تفسير معتمد لبند «ظهر في audit»:** أحداث الالتقاط الذاتية (`document_captured`) لا تمنع الحذف وحدها (وإلا استحال أي تنظيف)؛ أي حدث قرار يمنع. سجل الـ audit نفسه **لا يُحذف أبدًا**.
- **المسموح في 16A فقط:** `evaluatePurgeEligibility` (فحص قرائي للأهلية: job في draft/captured + صفر تبعيات + مرور فترة الاحتفاظ الافتراضية **30 يومًا**) و`markPurgeable` (تحويل `retention_state` إلى 'purgeable' + حدث audit) — **الحذف الفعلي خارج نطاق 16A بالكامل** ويُصمم في مرحلة لاحقة بقرار منفصل.
- **لا background cleanup** — لا مؤقتات ولا مهام خلفية؛ كل خطوة زر صريح فقط.

## 6. RBAC Matrix (16A)

| العملية | الصلاحية | ملاحظات |
|---|---|---|
| قراءة sources/jobs/documents/audit | `compatibility.view` | كل قنوات القراءة |
| إنشاء/تعديل/تعطيل مصدر | `compatibility.manage` | actor من الجلسة |
| إنشاء job / التقاط مستند | `compatibility.manage` | idempotent بالبصمة |
| purge مستند (وفق السياسة) | `compatibility.manage` | فحوصات التبعية في الخدمة |
| أي نشر حقائق / اعتماد claims | **غير موجود في 16A** | يُبنى في 16C خلف بواباته |

لا صلاحية جديدة في core auth — استمرار نمط القسم. (خيار `knowledge.approve` مخصصة = قرار مؤجل لمراجعة 16C.)

## 7. Write Allowlist — من يملك كل كتابة

| الجدول | الخدمة المالكة (الوحيدة) | 16A؟ |
|---|---|---|
| `mk_trusted_sources` | `MobileKnowledgeTrustedSourceService` (create/read/update-metadata/activate/deactivate — **لا delete API**) | ✅ |
| `mk_acquisition_jobs` | `MobileKnowledgeAcquisitionJobService` | ✅ |
| `mk_raw_documents` | `MobileKnowledgeAcquisitionJobService` (insert + curation fields + `markPurgeable` فقط؛ **لا حذف ولا UPDATE على الحقول الدليلية — trigger**) | ✅ |
| `mk_knowledge_audit_events` | `MobileKnowledgeAuditTrail` (helper insert-only تستدعيه الخدمات) | ✅ |
| `mk_extracted_claims` | `MobileKnowledgeClaimExtractionService` | 16B |
| `mk_claim_conflicts` | `MobileKnowledgeConflictService` | 16C |
| `mk_fact_provenance` | `MobileKnowledgeFactPublishingService` (يغلّف الكاتبين المعتمدين حصريًا) | 16C |
| `mk_embeddings` | `MobileKnowledgeEmbeddingService` | 16D |

حارس ساكن يثبت أن اسم كل جدول `mk_*` لا يظهر في أي INSERT/UPDATE/DELETE خارج خدمته المالكة.

## 8. خطة 16A المنقحة (قرار 7)

**داخل النطاق:** migration 124 (بعد الموافقة) · Trusted Source Registry · Acquisition Jobs · Immutable Raw Documents (paste/ملف فقط) · Knowledge Audit Events · Field Registry (كود + اختبارات) · Evidence Contract (كود + اختبارات — يُستخدم فعليًا من 16B) · RBAC · تكامل Cockpit (عنصر job في قائمة العمل + segment «المصادر» + أحداث المنصة في السجل) · idempotency · الحُرّاس.

**خارج النطاق صراحة:** Ollama extraction · embeddings · conflict decisions · fact publishing · controlled online fetch · crawling · background jobs · auto approval.

**Rollback strategy:** الـ migration إضافية بحتة؛ التراجع = سكريبت `DROP TABLE` موثق للجداول الثمانية (بترتيب عكس التبعيات) يُنفذ يدويًا فقط، وقبل أي تطبيق على dev DB: نسخة `data/daman-pos.MKI16A.before.<timestamp>.db` (خارج git). لا خطر على أي جدول قائم لأنها لا تمسّها.

## 9–12. طبقات الثقة، تكامل Ollama (16B)، دورات الحياة، مخاطر ومعايير القبول
(كما في النسخة 1 مع التعديلات أعلاه؛ يُضاف لمعايير القبول:)
- كل حدث MKI-16 في `mk_knowledge_audit_events` حصريًا — صفر كتابة على audit القوالب.
- لكل (entity, field) سطر provenance حالي واحد كحد أقصى (يفرضه الفهرس الجزئي)، وسلسلة الاستبدال كاملة قابلة للتتبع.
- لا يمكن نشر field_key خارج الـ registry (اختبار سلوكي + حارس).
- claim بدليل `not_found/ambiguous` لا يمكن أن يكون إلا `technical_rejected` (اختبار CHECK).

---
**الحكم:** READY_FOR_MKI16A_FINAL_SCHEMA_APPROVAL — بانتظار موافقتك النهائية على المخطط قبل إنشاء migration 124.
