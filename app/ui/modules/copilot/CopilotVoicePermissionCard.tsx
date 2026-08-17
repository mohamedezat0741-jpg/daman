import type { CopilotVoicePermissionState } from './useCopilotVoicePermission';

// Phase 117G: DAMAN Copilot voice permission card — pure presentational. Grant/revoke set LOCAL UI state
// only (no OS/browser mic permission). STT stays disabled.
interface CopilotVoicePermissionCardProps {
  permissionState: CopilotVoicePermissionState;
  onGrant: () => void;
  onRevoke: () => void;
}

export function CopilotVoicePermissionCard({ permissionState, onGrant, onRevoke }: CopilotVoicePermissionCardProps) {
  const granted = permissionState === 'granted_local';
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">إذن الصوت</span>
        <span className="rounded-full border border-slate-600 px-1.5 py-0.5 text-[9px] text-slate-400">STT غير مفعل</span>
      </div>
      <div className="mt-1 text-[10px] text-slate-500">لن يتم تسجيل الصوت في هذه المرحلة</div>
      <div className="mt-2">
        {!granted ? (
          <button type="button" onClick={onGrant} className="rounded-lg border border-cyan-700/50 bg-cyan-900/40 px-2 py-1 text-[10px] text-cyan-100 hover:bg-cyan-800">تفعيل تجربة الصوت</button>
        ) : (
          <button type="button" onClick={onRevoke} className="rounded-lg border border-rose-700/40 px-2 py-1 text-[10px] text-rose-200 hover:bg-rose-950/30">إلغاء إذن الصوت</button>
        )}
      </div>
    </div>
  );
}
