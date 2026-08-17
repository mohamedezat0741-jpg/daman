import { useEffect, useMemo, useState } from 'react';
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

export function resolveAssetPreviewSrc(assetPath: string | null | undefined) {
  const raw = String(assetPath ?? '').trim();
  if (!raw) return '';
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  return raw;
}

function useResolvedMediaPreview(assetPath: string | null | undefined) {
  const normalizedPath = useMemo(() => resolveAssetPreviewSrc(assetPath), [assetPath]);
  const [resolvedSrc, setResolvedSrc] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!normalizedPath) {
        setResolvedSrc('');
        setLoading(false);
        return;
      }
      if (/^(https?:|data:|blob:)/i.test(normalizedPath)) {
        setResolvedSrc(normalizedPath);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const dataUrl = await window.daman.readMediaFileDataUrl(normalizedPath);
        if (!cancelled) {
          setResolvedSrc(dataUrl || '');
        }
      } catch {
        if (!cancelled) setResolvedSrc('');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [normalizedPath]);

  return { resolvedSrc, loading };
}

function MediaBrokenState({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-900/80 p-3 text-center text-xs text-slate-500">
      {label}
    </div>
  );
}

export function ProductMediaPreview({
  assetPath,
  alt,
  mediaKind,
  className
}: {
  assetPath: string | null | undefined;
  alt: string;
  mediaKind: 'image' | 'video';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const { resolvedSrc, loading } = useResolvedMediaPreview(assetPath);

  useEffect(() => {
    setFailed(false);
  }, [assetPath]);

  if (loading && !resolvedSrc) {
    return <MediaBrokenState label={mediaKind === 'video' ? 'جار تحميل الفيديو...' : 'جار تحميل الصورة...'} />;
  }

  if (!resolvedSrc || failed) {
    return <MediaBrokenState label={mediaKind === 'video' ? 'تعذر عرض الفيديو' : 'تعذر عرض الصورة'} />;
  }

  if (mediaKind === 'video') {
    return (
      <video
        src={resolvedSrc}
        className={className ?? 'h-full w-full rounded-xl bg-slate-950 object-contain'}
        controls
        preload="metadata"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className ?? 'h-full w-full rounded-xl bg-slate-950 object-contain'}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
