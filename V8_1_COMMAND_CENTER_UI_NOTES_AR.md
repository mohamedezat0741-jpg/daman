# V8.1 Command Center UI Rebuild

تم استبدال شاشة Staff Management القديمة بمنطق Command Center:

- Live Command Board بدل dashboard مزدحم.
- Command Panel يمين مرتبط بالموظف المختار فقط.
- Staff cards بحالات تشغيل واضحة: ready / risk / idle / blocked.
- التحذيرات الخطرة تظهر داخل الكارت وفي لوحة القرار.
- Roster Index تحول لفهرس سريع وليس مركز تشغيل.
- الإضافة والتعديل أصبحت contextual داخل Command Panel.
- التشغيل يفضل shift-first ثم cashbox fallback، بدون فرض user link.

تم فحص Syntax للملف عبر TypeScript transpileModule. لم يتم تشغيل build كامل داخل الحاوية بسبب عدم وجود node_modules.
