# المرحلة 11 — تفكيك CustomersPage داخليًا

## ما الذي تم
- تقسيم `CustomersPage` إلى وحدات lazy-loaded مستقلة بدل تحميل شاشة العملاء بالكامل دفعة واحدة.
- إضافة ملف shared مشترك لتوحيد helpers والأنواع المساعدة الخاصة بالشاشة.
- فصل الصفحة إلى 4 أقسام رئيسية:
  - `CustomerFormSection`
  - `CustomersListSection`
  - `CustomerProfileSection`
  - `CustomerActivitySection`

## الملفات المضافة
- `app/ui/modules/customers/shared.tsx`
- `app/ui/modules/customers/sections/CustomerFormSection.tsx`
- `app/ui/modules/customers/sections/CustomersListSection.tsx`
- `app/ui/modules/customers/sections/CustomerProfileSection.tsx`
- `app/ui/modules/customers/sections/CustomerActivitySection.tsx`

## الملفات المعدلة
- `app/ui/modules/customers/CustomersPage.tsx`

## الهدف الفني
- تقليل تضخم ملف الشاشة الأساسية.
- جعل تحميل أجزاء شاشة العملاء تدريجيًا بحسب الاستخدام.
- فصل orchestration عن العرض التفصيلي والحركات والبطاقة.
- تقليل احتمال رجوع الشاشة إلى ملف متخم يصعب صيانته.

## الملاحظات
- تم أيضًا إصلاح helper داخلي متعلق بنوع صف العميل بدل الاعتماد على type غير معرّف محليًا.
- هذه المرحلة تنظف البنية الأمامية للشاشة، لكنها لا تعني وحدها تحسينًا كاملًا لكل وزن البيانات القادمة من backend.
