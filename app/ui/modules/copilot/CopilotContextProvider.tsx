import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { CopilotContext, type CopilotContextValue, type CopilotEntityType } from './useCopilotContext';

// Phase 115C: DAMAN Copilot read-only context provider. Derives page context SOLELY from the router
// pathname via a static map. No store reads, no service/DB reads, no bridge, no fetch, no mutation.
const ROUTE_MAP: Array<{ prefix: string; module: string; label: string; entityType: CopilotEntityType }> = [
  { prefix: '/pos', module: 'pos', label: 'نقطة البيع', entityType: 'sale' },
  { prefix: '/products', module: 'products', label: 'المنتجات', entityType: 'product' },
  { prefix: '/inventory', module: 'inventory', label: 'المخزون', entityType: 'product' },
  { prefix: '/customers', module: 'customers', label: 'العملاء', entityType: 'customer' },
  { prefix: '/repairs', module: 'repairs', label: 'الصيانة', entityType: 'repair' },
  { prefix: '/followup-center', module: 'followup', label: 'المتابعات', entityType: 'followup' },
  { prefix: '/whatsapp', module: 'whatsapp', label: 'واتساب', entityType: 'unknown' },
  { prefix: '/reports', module: 'reports', label: 'التقارير', entityType: 'invoice' },
  { prefix: '/assistant-command-center', module: 'assistant', label: 'المساعد', entityType: 'unknown' },
];

function resolveCopilotContext(pathname: string): CopilotContextValue {
  const match = ROUTE_MAP.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (!match) {
    return { currentRoute: pathname, currentModule: 'unknown', pageLabel: 'غير محدد', entityType: 'unknown', selectedEntityId: null, hints: ['الصفحة غير معروفة للمساعد'], isReadOnly: true };
  }
  const rest = pathname.slice(match.prefix.length).replace(/^\//, '');
  const selectedEntityId = rest && /^[A-Za-z0-9_-]{1,64}$/.test(rest) ? rest : null;
  return {
    currentRoute: pathname,
    currentModule: match.module,
    pageLabel: match.label,
    entityType: match.entityType,
    selectedEntityId,
    hints: [`أنت في صفحة ${match.label}`, 'المساعد يحلّل ويقترح فقط في هذه المرحلة'],
    isReadOnly: true,
  };
}

export function CopilotContextProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const value = resolveCopilotContext(location.pathname);
  return <CopilotContext.Provider value={value}>{children}</CopilotContext.Provider>;
}
