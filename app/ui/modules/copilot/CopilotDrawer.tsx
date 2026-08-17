import { CopilotContextProvider } from './CopilotContextProvider';
import { CopilotExperienceShell } from './CopilotExperienceShell';
import { CopilotUploadPlaceholder } from './CopilotUploadPlaceholder';
import { CopilotDraftPreview } from './CopilotDraftPreview';
import { CopilotApprovalPanel } from './CopilotApprovalPanel';

// Phase 117B: DAMAN Copilot drawer — AI-first. The center is the assistant experience (CopilotExperience
// Shell). The existing functional panels (import preview + image attach via CopilotUploadPlaceholder,
// draft preview, approval panel) are hosted inside the smart workspace so they stay reachable but are not
// the visual center. UI-only — no AI, no STT, no bridge calls here, no execution.
interface CopilotDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function CopilotDrawer({ open, onClose }: CopilotDrawerProps) {
  if (!open) return null;
  return (
    <CopilotContextProvider>
      <div className="fixed inset-0 z-[60] flex" dir="rtl">
        <button type="button" aria-label="إغلاق المساعد" onClick={onClose} className="flex-1 bg-black/50" />
        <CopilotExperienceShell onClose={onClose}>
          <CopilotUploadPlaceholder />
          <CopilotDraftPreview />
          <CopilotApprovalPanel />
        </CopilotExperienceShell>
      </div>
    </CopilotContextProvider>
  );
}
