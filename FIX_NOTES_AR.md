# DAMAN POS - Phase 32 Integrated Fixed Build

تم إصلاح مشكلة تشغيل Electron:

- الخطأ كان بسبب أن سورس المشروع اتفرد في الجذر بدل `app/`.
- `tsconfig.electron.json` كان يبحث في `app/electron`, `app/server`, `app/shared` ولم يجد ملفات.
- تم نقل المجلدات التالية إلى هيكل المشروع الصحيح:
  - `app/electron`
  - `app/server`
  - `app/shared`
  - `app/ui`
  - `app/print`

## التشغيل

```bash
npm install
npm run dev
```

تحذير ffprobe غير قاتل. يخص فيديوهات المنتجات فقط.
