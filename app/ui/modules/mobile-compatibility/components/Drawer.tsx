import { useEffect, type ReactNode } from 'react';

// Right-side (RTL) slide-over used for detail-heavy content to keep the main page clean.
export function Drawer({ open, onClose, title, children, widthClass = 'max-w-md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; widthClass?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className={`absolute inset-y-0 left-0 flex w-full ${widthClass} flex-col border-e border-slate-800 bg-slate-900 shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h3 className="text-base font-bold text-slate-100">{title}</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100">✕</button>
        </div>
        <div className="flex-1 overflow-auto p-5">{children}</div>
      </div>
    </div>
  );
}
