# GMC — سامسونج V1: فروق الملفات القائمة (Existing Profile Diff)

الأجهزة الأربعة التي تطابق موديلات قائمة **ولها ملفات مُنسَّقة مسبقًا**:
Galaxy A55 5G · Galaxy A35 5G · Galaxy A25 5G · Galaxy A15 5G.

## القاعدة الحاكمة
لكل عمود محكوم: `unchanged` / `fill_empty` / `overwrite_existing` / `remove_value`.
- `unchanged` ⇒ تخطٍّ.
- `fill_empty` ⇒ مسموح بعد `human_fields_approved=true` فقط.
- `overwrite_existing` ⇒ يتطلب `human_fields_approved=true` **و** `human_overwrite_approvals[field]=true`.
- `remove_value` ⇒ **ممنوع** (لا NULL/قيمة فارغة فوق قيمة قائمة).

## نتيجة المعاينة الحقيقية
- إجمالي الحقول التي تتطلب اعتماد overwrite عبر الأربعة: **36**.
- عدة قيم مقترحة هي **تراجعات تنسيق/محتوى** مقابل البيانات المُنسَّقة القائمة، مثل:
  - `os`: «Android 14, One UI 6.1» → «Android» (تراجع).
  - `ram_options_json`: `["8","12"]` → `"8"` (مصفوفة ← قيمة مفردة، تراجع).
  - `storage_options_json`: `["128","256"]` → `"256"` (تراجع).
  - `display_size`: `6.6"` → `6.6 inch` (تنسيق مختلف).
  - `nfc_available`: `1` → `Yes` (نوع مختلف).
- الحقول الفارغة فعليًا (مثل `display_resolution` في بعضها) تُصنَّف `fill_empty` (إضافة آمنة).
- الحقول المتطابقة (مثل `display_type` = Super AMOLED) `unchanged` وتُتخطّى.

## الأثر الأمني
السياسة **تحمي البيانات المُنسَّقة**: افتراضيًا تُحجَب كل الـ36 تجاوزًا في انتظار اعتماد بشري صريح لكل حقل. المراجع البشري من المرجّح أن **يرفض** التراجعات التنسيقية ويقبل فقط `fill_empty` والإضافات الحقيقية. لا يحدث أي تحديث تلقائي ولا Last-Write-Wins.

التفاصيل الكاملة عمودًا-بعمود في المخرَج (غير المتتبَّع):
`data/mobile-catalog-research/samsung-governed-import-v1/samsung_existing_profile_diff.csv`.

## توصية
تقليص الأعمدة المقترحة للأجهزة الأربعة إلى `fill_empty` فقط، أو تطبيع قيم البحث لتطابق تنسيق البيانات القائمة قبل طلب اعتماد overwrite — حتى لا يُقترَح تراجع على بيانات أفضل قائمة.
