import type { ReactNode } from 'react';
import type { PurchaseDetailsPayload, PurchasesOverview } from '@shared/types/ipc';

export type DraftLine = { productId: string; sku: string; name: string; qty: number; cost: number };
export type StatusState = { tone: 'success' | 'warning' | 'error' | 'neutral'; message: string } | null;
export type PurchaseRow = PurchasesOverview['purchases'][number];
export type SupplierRow = PurchasesOverview['suppliers'][number];
export type ProductRow = PurchasesOverview['products'][number];
export type PurchaseDetails = PurchaseDetailsPayload;

export function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

export function PurchaseSectionFallback({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-400">
      {children}
    </div>
  );
}
