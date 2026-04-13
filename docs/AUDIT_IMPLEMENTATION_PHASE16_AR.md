# المرحلة 16 — Ledger-Based Finance Overview & Consistency Hardening

## الذي تم
- إضافة طبقة استعلامات جديدة للدفتر المالي المركزي:
  - `app/server/services/query/ledger-overview.ts`
- تحديث `finance-overview.ts` ليستخدم أرصدة الخزن/المحافظ المفضلة من الدفتر المركزي مع fallback على الدفاتر القديمة عند عدم وجود تغطية.
- تحديث `financial-consistency.ts` لإضافة buckets جديدة تقارن بين:
  - دفاتر الخزن القديمة
  - والدفتر المالي المركزي
- إزالة الملف غير النظيف:
  - `app/server/services/query.service.ts.bak`

## المكسب الحقيقي
- التقارير لم تعد تعتمد فقط على التجميعات القديمة المبعثرة.
- صار عندنا قياس واضح لـ:
  - تغطية الدفتر المركزي
  - وفروقاته مقابل الدفاتر القديمة
- مراجعة الاتساق المالي صارت تكشف mismatch بين ledger والدفاتر التشغيلية، بدل ما تتجاهله.

## ما لم يكتمل بعد
- النظام لم يتحول بالكامل إلى ledger-only.
- ما زالت بعض التقارير تعتمد على الجداول القديمة كمصدر رئيسي للأحداث المالية التفصيلية.
- ما زال يلزم سحب مسارات أخرى مثل:
  - sales settlements
  - purchase payments
  - expense postings
  إلى الدفتر المركزي تدريجيًا.

## النتيجة
هذه المرحلة ليست تجميلًا. هذه أول مرة يصبح عندنا:
- treasury balances preferred from ledger
- ledger coverage snapshot
- ledger-vs-legacy consistency buckets

وده يرفع المشروع من "عندنا جدول ledger" إلى "عندنا بداية قراءة مالية حقيقية مبنية عليه".
