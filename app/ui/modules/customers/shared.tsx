import type { ReactNode } from 'react';
import type { CustomersListResponse } from '@shared/types/ipc';

export type CustomerRow = CustomersListResponse['items'][number];
export type StatusTone = 'success' | 'warning' | 'error' | 'neutral';
export type StatusState = { tone: StatusTone; text: string } | null;

export function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

export function parseTagsText(tagsJson: unknown) {
  try {
    const parsed = JSON.parse(String(tagsJson ?? '[]'));
    return Array.isArray(parsed) ? parsed.join('، ') : '';
  } catch {
    return '';
  }
}

export function normalizeTags(tagsText: string) {
  return tagsText.split(/[،,]/).map((item) => item.trim()).filter(Boolean);
}

export function CustomerSectionFallback({ children }: { children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/80 p-6 text-sm text-slate-400">
      {children ?? 'جارٍ تحميل جزء من شاشة العملاء...'}
    </div>
  );
}
