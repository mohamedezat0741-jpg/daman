# مرحلة 21 — Central Reversal / Reconciliation Engine

## الهدف
منع استمرار العكس والتسوية كعمليات منفصلة ومبعثرة داخل الخدمات المختلفة، وبناء نواة موحدة تسجل:
- ما الذي تم عكسه
- ما الذي تمّت تسويته
- من نفذ العملية
- وما إذا كانت العملية نُفذت أو تم تجاوزها لأنها غير لازمة

## ما تم تنفيذه

### 1) إضافة سجل مركزي لعمليات التحكم المالي
- Migration جديدة: `015_financial_control_actions.sql`
- جدول: `financial_control_actions`
- يغطي:
  - action kind (`reversal` / `reconciliation`)
  - rule key
  - target entity / ref
  - status (`executed` / `skipped` / `failed`)
  - metadata / note / actor / timestamp

### 2) إضافة محرك عكس مركزي
- خدمة جديدة: `financial-control.service.ts`
- التشغيل المركزي الحالي يغطي:
  - عكس تحويلات المحافظ
  - عكس حركات ماكينات الخدمات
- المحرك يوحّد:
  - lookup
  - validation
  - execution
  - logging
  - audit

### 3) توحيد نقاط الدخول IPC
تم توصيل عكس وتحكم هذه العمليات عبر `financialControlService` بدل استدعاء الخدمات مباشرة، مع استكمال handlers التي كانت الواجهة تعتمد عليها.

### 4) تسجيل عمليات التسوية أيضًا في نفس السجل المركزي
- `ReconciliationService` صار يسجل:
  - safe reconciliation
  - issue reconciliation action
  - batch reconciliation

### 5) إضافة snapshot للمتابعة
تمت إضافة `financialControlSnapshot` في القراءة المالية/الاتساق ليعرض:
- عدد قواعد العكس المدعومة
- عدد عمليات العكس المنفذة والمتجاوزة
- عدد التسويات المنفذة والمتجاوزة
- حالة تحويلات المحافظ وماكينات الخدمات (posted/reversed)

## النتيجة
- لم يعد العكس مجرد استدعاءات متناثرة.
- أصبحت عمليات العكس والتسوية لها audit trail موحد وقابل للمراجعة.
- تم إغلاق ثغرة حقيقية: الواجهة كانت تحتوي preload methods لعمليات المحافظ وماكينات الخدمات بدون handlers مكافئة مسجلة في IPC.

## ما لم يكتمل بعد
- المحرك الحالي لا يزال يغطي العكس المركزي الفعلي لعمليات محددة فقط.
- لم يتم بعد إدخال:
  - customer/supplier settlement reversals
  - expense correction engine
  - purchase/sale reversal workflows العامة

## الخطوة التالية المقترحة
Phase 22:
**Correction Workflows / Adjustment Engine**
- إنشاء تسويات تصحيحية موحدة للمصروفات والمدفوعات
- تعريف correction templates بدل التعديل اليدوي المباشر
