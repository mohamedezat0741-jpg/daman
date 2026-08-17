# DAMAN — دليل المُشغِّل لإسقاط الدفعات الكبيرة (Bulk Drop) — عربي

خطوات معالجة أي دفعة مصدر حقيقية. لا تحذف الملف الأصلي أبدًا؛ التقدّم الجزئي محفوظ، وفشل دفعة لا يُلغي الدفعات الناجحة المستقلة.

1. **ضع الدفعة** في مجلّد الـinbox الصحيح تحت `data/mobile-catalog-inbox/`:
   - display → `supplier-display-catalogs/` · hydrogel → `hydrogel-template-lists/` · protector → `protector-catalogs/`
   - case → `supplier-case-catalogs/` · spare parts → `spare-parts-catalogs/` · device evidence → `official-device-evidence/`
   - saved HTML → `saved-html/` · PDF → `pdf-catalogs/`
2. **أضِف/راجع بيان المصدر** من `SOURCE_PACK_MANIFEST_TEMPLATE.json` (المؤسسة، الطبقة، الحقوق). لا ترفع الطبقة بلا مبرّر.
3. **شغّل التحقّق:** `python scripts/mobile-catalog/inbox/verify_source_pack.py <path>` — يخرج بقيمة غير صفرية عند وجود عائق.
4. **راجع الكميات المتوقّعة** (claims / parts / edges) والحقول الناقصة قبل الاستيراد.
5. **شغّل مصنع الاستحواذ:** `python scripts/mobile-catalog/inbox/run_acquisition.py`.
6. **افحص الصفوف المعزولة** (quarantine) وأسباب الرفض.
7. **أعد التشغيل (replay)** للدفعات الصالحة والتحقّق من ثبات الأساس (263/52/… وDev DB 15/15).
8. **اقرأ تقرير البوّابات** والكميات الناقصة الدقيقة.
9. **احفظ التقدّم الجزئي** — لا تُرجِع الدفعات الناجحة.
10. **لا تحذف الدفعة الأصلية** إطلاقًا.
