import type { ProductImportAnalysis } from '@shared/types/ipc';

export function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value || 0);
}

export function formatCount(value: number) {
  return new Intl.NumberFormat('ar-EG').format(value || 0);
}

export function getIssueCount(analysis: ProductImportAnalysis | null) {
  if (!analysis) return 0;
  return (analysis.issuesPreview?.length ?? 0)
    + (analysis.duplicatesPreview?.sku?.length ?? 0)
    + (analysis.duplicatesPreview?.barcode?.length ?? 0)
    + (analysis.conflictsPreview?.skuWithDifferentBarcode?.length ?? 0)
    + (analysis.conflictsPreview?.barcodeOwnedByAnotherSku?.length ?? 0);
}

export function ProductsSectionFallback({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 px-4 py-6 text-center text-sm text-slate-400">
      {children}
    </div>
  );
}
