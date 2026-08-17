import type { AssistantIntent, AssistantRequest } from './assistant-intent-registry.js';

export class AssistantPermissionService {
  canAccessIntent(intent: AssistantIntent | null, request: AssistantRequest): boolean {
    if (!intent) return false;
    if (!intent.allowedChannels.includes(request.channel)) return false;

    if (request.channel === 'telegram') {
      if (intent.intentKey === 'developer.codex_prompt_draft') return true;
      if (intent.intentKey === 'developer.plan_codex_fix') return true;
      return intent.module !== 'developer';
    }

    if (request.channel === 'developer') {
      return intent.module === 'developer' || intent.module === 'runtime';
    }

    if (request.channel === 'voice' || request.channel === 'in_app') {
      return intent.module !== 'developer';
    }

    return false;
  }

  getDeniedReason(intent: AssistantIntent | null, request: AssistantRequest): string {
    if (!intent) return 'intent_not_recognized';
    if (!intent.allowedChannels.includes(request.channel)) return 'channel_not_allowed';
    if (intent.module === 'developer' && request.channel !== 'developer') return 'developer_intent_not_allowed';
    if (request.channel === 'developer' && intent.module !== 'developer' && intent.module !== 'runtime') {
      return 'developer_channel_read_boundary';
    }
    return 'permission_denied';
  }
}
