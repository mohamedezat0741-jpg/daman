import { useState } from 'react';
import { CopilotDrawer } from './CopilotDrawer';

// Phase 115B: DAMAN Copilot floating button — UI-only. Mounted once in AppLayout so it appears on every
// page. It only toggles a local open state and renders the drawer SHELL. No permissions added in this
// phase, no service calls, no bridge, no execution.
export function CopilotFloatingButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="فتح DAMAN Copilot"
        dir="rtl"
        className="fixed bottom-5 left-5 z-50 flex items-center gap-2 rounded-full border border-cyan-700/50 bg-cyan-900/80 px-4 py-2 text-right shadow-2xl shadow-black/40 backdrop-blur hover:bg-cyan-800"
      >
        <span className="flex flex-col leading-tight">
          <span className="text-[12px] font-black text-cyan-50">DAMAN Copilot</span>
          <span className="text-[9px] text-cyan-200/80">مساعد ذكي آمن</span>
        </span>
        <span aria-hidden="true" className="text-lg">🤖</span>
      </button>
      <CopilotDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}
