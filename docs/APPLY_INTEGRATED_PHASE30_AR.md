# DAMAN POS - Integrated Phase 30 Patch

This patch applies Phase 30 inside the project paths, not as a detached runtime file.

Affected paths:
- server/services/intelligence-runtime.service.ts
- server/services/fraud-detection.service.ts
- server/services/service-registry.ts
- server/db/migrations/048_intelligence_runtime.sql
- electron/ipc/context.ts
- electron/ipc/handlers/register-operations.ts

The same files are also included under app/ because the previous patch contains both layouts.

Apply over the DAMAN POS project root, then run:

npm run migrate
npm run typecheck
npm run smoke

Hard truth: this links Fraud/Risk to Intelligence Runtime and adds storage, registry, and IPC. Full pre-execution blocking still needs SystemEvent injection in sales, cashbox, wallet, and service-machine execution points.
