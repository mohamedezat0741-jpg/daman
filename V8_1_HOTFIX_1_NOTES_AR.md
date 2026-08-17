# V8.1 Hotfix 1 — IPC Duplicate Handler Fix

## المشكلة
كان فيه تسجيل مزدوج لنفس قناة IPC:

- `sales-staff:list` داخل `register-catalog.ts` بالمسار القديم `queryService.listSalesStaff()`
- `sales-staff:list` داخل `register-operations.ts` بالمسار الجديد `salesStaffService.listStaff()`

Electron يمنع تسجيل handler مرتين لنفس القناة، لذلك التشغيل كان يقف على:

`Attempted to register a second handler for 'sales-staff:list'`

## الحل
تم حذف التسجيل القديم من `register-catalog.ts` والإبقاء فقط على التسجيل الجديد داخل `register-operations.ts` لأنه مربوط بـ Staff Core service layer.

## الملفات المعدلة
- `app/electron/ipc/handlers/register-catalog.ts`

## النتيجة المتوقعة
`npm run dev` لن يتوقف على خطأ duplicate handler.
