# DAMAN POS — نسخة مدمج عليها Phase 32

تم تجهيز هذه النسخة على أساس المشروع الموجود في `DAMAN_POS_READY_WITH_PATCHES_APPLIED.tar` مع دمج طبقة:

- Phase 30: Intelligence Runtime
- Phase 31: Pre-Execution Enforcement
- Phase 32: Service Boundary Enforcement

## المهم
هذه النسخة لا تعتمد على فولدر patch خارجي. الملفات مدموجة داخل مسارات المشروع:

- `server/services/intelligence-runtime.service.ts`
- `server/services/intelligence-events.ts`
- `server/services/intelligence-service-guards.ts`
- `server/services/fraud-detection.service.ts`
- `server/services/service-registry.ts`
- `server/db/migrations/048_intelligence_runtime.sql`
- `electron/ipc/context.ts`
- `electron/ipc/handlers/register-operations.ts`

## التشغيل

```bash
npm install
npm run build
npm run dev
```

## اختبار سريع بعد التشغيل

- Sale عادي لازم يعدي.
- Return/expense/cashbox transfer/reconciliation/drawer close المشبوه لازم يرجع review أو block.
- أي عملية blocked لازم يكون لها `approvalLogId`.
- لا تضيف patches جديدة قبل التأكد من build + smoke.
