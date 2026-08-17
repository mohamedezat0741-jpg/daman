# المرحلة 8 — تقسيم داخلي لصفحة الإعدادات

## ما تم
- تقسيم صفحة `SettingsPage` داخليًا إلى أقسام مستقلة lazy-loaded بدل تحميل كل أقسام الإعدادات دفعة واحدة داخل نفس chunk.
- إضافة المكونات التالية:
  - `app/ui/modules/settings/sections/GeneralSettingsSection.tsx`
  - `app/ui/modules/settings/sections/PrintSettingsSection.tsx`
  - `app/ui/modules/settings/sections/WhatsAppSettingsSection.tsx`
- تحويل الصفحة الأم إلى shell أخف يحتوي فقط على:
  - state/query/mutation orchestration
  - tab navigation
  - `Suspense` fallback

## الهدف
تقليل وزن صفحة الإعدادات نفسها بعد تفعيل route-based lazy loading، لأن الصفحة كانت ما تزال ضخمة ومليئة بأقسام لا يحتاجها المستخدم كلها في أول تحميل.

## الملاحظة
لم أتحقق من البناء الكامل داخل هذه المرحلة لأن الحزمة الحالية لا تحتوي `node_modules`، وبالتالي التحقق الكامل يحتاج تثبيت الاعتمادات أولًا.
