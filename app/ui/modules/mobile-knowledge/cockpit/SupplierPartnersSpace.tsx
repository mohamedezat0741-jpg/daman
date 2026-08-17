import { useState } from 'react';
import type { AcceptanceFlowState } from '../workspace/acceptance-flow';
import { GhostButton, type OpsData } from './cockpit-shared';
import { Supplier360View } from './Supplier360View';
import { SupplierTemplateStudio } from './SupplierTemplateStudio';
import { TrustedSourceRegistry } from './TrustedSourceRegistry';

// MKI-15X «الموردون والقوالب»: one operations space with a LIGHT segment switch between the supplier 360 profile
// and the template studio (no second heavy navigation). Drill-down from a supplier lands directly in his templates.

export function SupplierPartnersSpace({ ops, opsBusy, onRefresh, flow, onOpenProcessing, onOpenExtraction }: {
  ops: OpsData | null; opsBusy: boolean; onRefresh: () => void;
  flow: AcceptanceFlowState; onOpenProcessing: (atStep?: number) => void;
  onOpenExtraction: (documentId: string) => void;
}) {
  const [segment, setSegment] = useState<'suppliers' | 'templates' | 'sources'>('suppliers');
  const [focusSupplierId, setFocusSupplierId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-section="partners-segment" className="inline-flex rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
          <button type="button" onClick={() => setSegment('suppliers')}
            className={`rounded-xl px-5 py-2 text-sm font-black ${segment === 'suppliers' ? 'bg-cyan-950/80 text-cyan-100' : 'text-slate-400 hover:text-slate-200'}`}>الموردون (360)</button>
          <button type="button" onClick={() => setSegment('templates')}
            className={`rounded-xl px-5 py-2 text-sm font-black ${segment === 'templates' ? 'bg-cyan-950/80 text-cyan-100' : 'text-slate-400 hover:text-slate-200'}`}>استوديو القوالب</button>
          <button type="button" onClick={() => setSegment('sources')}
            className={`rounded-xl px-5 py-2 text-sm font-black ${segment === 'sources' ? 'bg-cyan-950/80 text-cyan-100' : 'text-slate-400 hover:text-slate-200'}`}>المصادر الموثوقة</button>
        </div>
        <GhostButton label={opsBusy ? 'جارٍ التحديث…' : 'تحديث'} onClick={onRefresh} disabled={opsBusy} />
      </div>

      {segment === 'suppliers' ? (
        <Supplier360View ops={ops} onOpenProcessing={() => onOpenProcessing(1)} onOpenTemplates={(sid) => { setFocusSupplierId(sid); setSegment('templates'); }} />
      ) : segment === 'templates' ? (
        <SupplierTemplateStudio ops={ops} flow={flow} focusSupplierId={focusSupplierId} />
      ) : (
        <TrustedSourceRegistry onOpenExtraction={onOpenExtraction} />
      )}
    </div>
  );
}
