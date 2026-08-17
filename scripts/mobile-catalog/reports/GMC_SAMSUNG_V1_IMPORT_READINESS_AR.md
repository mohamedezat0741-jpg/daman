# GMC — Samsung V1 Import Readiness Preview

> **Preview فقط — لا Import فعلي.** `production_db_approved=false`. المخرجات غير متتبَّعة تحت `data/…/samsung-unified-v1/`.

## معيار الجاهزية (READY_FOR_IMPORT_PREVIEW)
جهاز يُعتبر جاهزًا للـPreview فقط إذا: الهوية مؤكدة · لديه Evidence · ≥1 حقل معتمد · لا Conflict · كل Approval له Evidence-lock · deviceId والعائلة متسقان · `production_db_approved=false`.

## الأجهزة الجاهزة (17)
Galaxy A56 5G (SM-A566B) · A55 5G (SM-A556E) · A36 5G (SM-A366B) · A35 5G (SM-A356E) · A26 5G (SM-A266B) · A25 5G (SM-A256E) · A16 5G (SM-A166E) · A15 5G (SM-A156E) · A06 5G (SM-A066E) · A05s (SM-A057F) · A05 (SM-A055F) · A14 5G (SM-A146P, UAE) · Galaxy S24 FE (SM-S721B) · Galaxy M35 5G (SM-M356B) · M33 5G (SM-M336B) · Galaxy F55 5G (SM-E556B) · F15 5G (SM-E156B).
كلٌّ منها: 16–20 حقلًا معتمدًا آمنًا (battery/weight/display/connector/usb/storage/ram/camera…)، evidence-locked، device-scoped.

## غير الجاهز (1)
- **Galaxy S24 Ultra (SM-S928B):** `IDENTITY_ONLY` — هوية مؤكدة لكن بلا Evidence/حقل معتمد (صفحة مواصفات متعددة الموديلات). blockers: no_evidence, no_approved_field.

## ما لا يشمله الـPreview
61 documented gap (Galaxy S base/+/Ultra عبر صفحات المقارنة · Galaxy Z كامل · A54/A34/A24/A14 4G · M/F المتوقفة) — هويات معروفة، استخراج مؤجَّل.

## الخطوة التالية (خارج هذه المرحلة)
مراجعة بشرية للـ17 جهازًا الجاهزًا ثم قرار Import محكوم إلى DAMAN POS (لم يُنفَّذ هنا). لا Products/Claims/Provenance/Embeddings في هذه المرحلة.
