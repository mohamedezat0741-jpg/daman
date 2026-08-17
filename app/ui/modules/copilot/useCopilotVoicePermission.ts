import { useState } from 'react';

// Phase 117G: DAMAN Copilot voice permission — LOCAL UI state only. It does NOT call navigator.permissions,
// navigator.mediaDevices, or getUserMedia, and requests NO OS/browser microphone permission. It only
// tracks a local toggle to prepare the future (gated) real voice flow.
export type CopilotVoicePermissionState = 'not_requested' | 'granted_local' | 'denied_local' | 'revoked';

export function useCopilotVoicePermission() {
  const [permissionState, setPermissionState] = useState<CopilotVoicePermissionState>('not_requested');

  const grantLocal = () => setPermissionState('granted_local');
  const denyLocal = () => setPermissionState('denied_local');
  const revoke = () => setPermissionState('revoked');

  const isGranted = permissionState === 'granted_local';

  return { permissionState, isGranted, grantLocal, denyLocal, revoke };
}
