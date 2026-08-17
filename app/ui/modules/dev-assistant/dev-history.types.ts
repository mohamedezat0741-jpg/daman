// Session-local Result History + Audit types for the Development Assistant.
// Phase 3.1: types + UI shell only. These describe entries that LATER phases will
// append from existing mutation callbacks. Nothing here persists, writes, or executes —
// history lives in component state for the current session and is lost on reload.

import type { DevToolRisk } from './dev-tools.catalog';

export type DevHistoryStatus = 'pass' | 'fail' | 'warning' | 'info';

export type DevHistoryKind =
  | 'build_check'
  | 'git_status'
  | 'run_task'
  | 'root_detect'
  | 'discover_files'
  | 'pick_files'
  | 'tool_availability'
  | 'save_config';

export interface DevHistoryItem {
  id: string;
  timestamp: string;          // ISO, stamped when the entry is appended
  kind: DevHistoryKind;
  label: string;              // human-readable action label (Arabic)
  command?: string;           // e.g. "npm run build:electron" / "git status" when applicable
  status: DevHistoryStatus;
  riskLevel: DevToolRisk;     // reused from the static catalog
  approvalRequired: boolean;  // false for all current read-only actions
  filesChanged: boolean;      // false in this phase — no write tools exist
  summary: string;
  output?: string;            // full output, shown expandable in the viewer
  nextAction?: string;
  durationMs?: number;
}
