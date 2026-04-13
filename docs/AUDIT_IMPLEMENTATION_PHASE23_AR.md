# Phase 23 — Admin Correction Workflows + Permission Gates

## ما تم
- إضافة بوابات صلاحيات صريحة إلى:
  - `FinancialControlService`
  - `FinancialAdjustmentService`
- إضافة صلاحيات جديدة في seed:
  - `FINANCIAL_CONTROL.MANAGE`
  - `FINANCIAL_CONTROL.ADJUST`
- توصيل خدمات التصحيح المالي إلى طبقة IPC عبر:
  - `admin:create-treasury-adjustment`
  - `admin:create-partner-adjustment`
- إضافة واجهات تشغيل فعلية داخل `AdminPage` لتصحيح:
  - الخزن والمحافظ
  - أرصدة العملاء والموردين

## الهدف
منع تشغيل محرك العكس والتصحيحات من غير صلاحية صريحة، وتحويل محرك التصحيح من foundation خفي إلى workflow إداري فعلي قابل للاستخدام مع أثر تدقيقي واضح.
