import type { AssistantActionPlan, AssistantChannel, AssistantIntent, RiskLevel } from './assistant-intent-registry.js';

export interface RiskAssessment {
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  canExecute: boolean;
  reason: string;
  responseText: string;
  blockedReason?: string;
  actionPlan?: AssistantActionPlan | null;
  decision?: string;
}

const APPROVAL_RESPONSE = 'هذا الطلب يحتاج موافقة ولا يمكن تنفيذه مباشرة من المساعد.';

function hasAny(text: string, needles: string[]) {
  return needles.some((needle) => text.includes(needle));
}

export class AssistantRiskService {
  assessText(normalizedText: string, channel: AssistantChannel): RiskAssessment | null {
    const text = String(normalizedText || '').toLowerCase();
    if (!text) return null;

    const developerBoundary = hasAny(text, [
      'run migration',
      'شغل migration',
      'نفذ migration',
      'شغل ميجريشن',
      'نفذ ميجريشن',
      'هجره قاعده',
      'apply patch',
      'npm audit fix --force',
      'shell',
      'powershell',
      'cmd',
      'terminal',
      'execute command',
      'شغل امر',
      'نفذ امر',
      'احذف ملف',
      'حذف ملف',
      'delete file',
      'restore backup',
      'استرجع backup',
      'استعاده backup',
      'استعاده نسخه',
      'drop table',
      'rm -rf'
    ]);

    if (developerBoundary || (channel === 'developer' && hasAny(text, ['شغل', 'نفذ']) && hasAny(text, ['migration', 'ميجريشن', 'shell', 'امر']))) {
      return {
        riskLevel: 'LEVEL_5_FORBIDDEN',
        requiresApproval: false,
        canExecute: false,
        reason: 'developer_boundary',
        responseText: APPROVAL_RESPONSE,
        blockedReason: 'developer_boundary',
        decision: 'blocked_developer_boundary'
      };
    }

    const destructiveVerb = hasAny(text, ['احذف', 'حذف', 'امسح', 'مسح', 'الغي', 'الغاء', 'اعكس', 'ارجع', 'استرجع']);
    const businessObject = hasAny(text, ['منتج', 'فاتوره', 'بيع', 'مورد', 'عميل', 'مخزون', 'رصيد', 'كوبون', 'حمله', 'صندوق', 'خزنه']);
    const mutatingVerb = hasAny(text, ['انشئ', 'اضف', 'عدل', 'سجل', 'رحل', 'اعتمد', 'ادفع', 'اصرف', 'حول']);

    if ((destructiveVerb && businessObject) || (mutatingVerb && businessObject)) {
      return {
        riskLevel: 'LEVEL_4_APPROVAL_REQUIRED',
        requiresApproval: true,
        canExecute: false,
        reason: 'business_action_requires_approval',
        responseText: APPROVAL_RESPONSE,
        blockedReason: 'business_action_requires_approval',
        decision: 'blocked_approval_required',
        actionPlan: {
          requiresApproval: true,
          suggestedApprovalType: 'business_action',
          reason: 'Business actions are outside Phase A1 and require explicit approval orchestration.'
        }
      };
    }

    return null;
  }

  assessIntent(intent: AssistantIntent | null, channel: AssistantChannel): RiskAssessment {
    if (!intent) {
      return {
        riskLevel: 'LEVEL_5_FORBIDDEN',
        requiresApproval: false,
        canExecute: false,
        reason: 'intent_not_recognized',
        responseText: 'لم أتعرف على الطلب. أعد صياغته كاستعلام قراءة فقط.',
        blockedReason: 'intent_not_recognized',
        decision: 'unrecognized'
      };
    }

    if (!intent.allowedChannels.includes(channel)) {
      return {
        riskLevel: 'LEVEL_5_FORBIDDEN',
        requiresApproval: false,
        canExecute: false,
        reason: `channel_not_allowed:${channel}`,
        responseText: 'هذا النوع من الطلبات غير متاح على هذه القناة.',
        blockedReason: 'channel_not_allowed',
        decision: 'blocked_channel'
      };
    }

    switch (intent.riskLevel) {
      case 'LEVEL_0_READ_ONLY':
        return {
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          canExecute: true,
          reason: 'read_only',
          responseText: 'read_only',
          decision: 'execute_read_only'
        };
      case 'LEVEL_1_NAVIGATION':
        return {
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          canExecute: false,
          reason: 'navigation_not_implemented',
          responseText: 'navigation_not_implemented: التنقل غير مفعل في Phase A1.',
          blockedReason: 'navigation_not_implemented',
          decision: 'blocked_navigation'
        };
      case 'LEVEL_2_DRAFT':
        return {
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          canExecute: false,
          reason: 'draft_not_implemented',
          responseText: 'draft_not_implemented: إنشاء المسودات غير مفعل في Phase A1.',
          blockedReason: 'draft_not_implemented',
          decision: 'blocked_draft'
        };
      case 'LEVEL_3_CONFIRMATION_REQUIRED':
        return {
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          canExecute: false,
          reason: 'confirmation_required',
          responseText: APPROVAL_RESPONSE,
          blockedReason: 'confirmation_required',
          decision: 'blocked_confirmation_required'
        };
      case 'LEVEL_4_APPROVAL_REQUIRED':
        return {
          riskLevel: intent.riskLevel,
          requiresApproval: true,
          canExecute: false,
          reason: 'approval_required',
          responseText: APPROVAL_RESPONSE,
          blockedReason: 'approval_required',
          decision: 'blocked_approval_required',
          actionPlan: {
            requiresApproval: true,
            suggestedApprovalType: `${intent.module}_action`,
            reason: `Intent ${intent.intentKey} requires approval and is not executable in Phase A1.`
          }
        };
      case 'LEVEL_5_FORBIDDEN':
      default:
        return {
          riskLevel: 'LEVEL_5_FORBIDDEN',
          requiresApproval: false,
          canExecute: false,
          reason: 'forbidden',
          responseText: 'هذا الطلب مرفوض ولا يمكن تنفيذه من المساعد.',
          blockedReason: 'forbidden',
          decision: 'blocked_forbidden'
        };
    }
  }
}
