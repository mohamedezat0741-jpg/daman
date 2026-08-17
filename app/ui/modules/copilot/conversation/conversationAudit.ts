import type {
  CopilotConversationInputMode,
  CopilotConversationModule,
  CopilotEntityKind,
  CopilotResponseMode,
} from './conversationTypes';

// §30 — structured conversation audit.
//
// What is recorded: who/when, which intent was resolved, which module/entity context was in play, whether
// a clarification happened, whether the turn was read-only or a write REQUEST, whether approval is
// required, and which provider answered (or fell back).
//
// What is deliberately NOT recorded: the user's raw sentence, the assistant's prose, any model reasoning,
// any credential or connection detail. Identifiers only — the same discipline the AI request log uses.

export interface CopilotConversationAuditRecord {
  sessionId: string;
  userId: string | null;
  timestamp: string;
  turn: number;
  inputMode: CopilotConversationInputMode;
  resolvedIntent: string;
  module: CopilotConversationModule;
  entityKind: CopilotEntityKind | null;
  entityId: string | null;
  dateRangeKey: string | null;
  responseMode: CopilotResponseMode;
  clarificationRequested: boolean;
  clarificationResolved: boolean;
  accessType: 'read_only' | 'write_request' | 'conversational';
  approvalRequired: boolean;
  /** always false for a conversation turn — a reply is never an authorization (§28) */
  authorizedByConversation: false;
  providerUsed: string | null;
  providerFallback: boolean;
  providerFallbackReason: string | null;
  factCount: number;
}

export type CopilotConversationAuditInput = Omit<CopilotConversationAuditRecord, 'authorizedByConversation'>;

export function buildConversationAuditRecord(input: CopilotConversationAuditInput): CopilotConversationAuditRecord {
  return { ...input, authorizedByConversation: false };
}

const MAX_AUDIT_RECORDS = 100;

/** Bounded in-memory audit trail. A sink can forward records to the existing DAMAN audit channel. */
export class CopilotConversationAuditTrail {
  private records: CopilotConversationAuditRecord[] = [];

  constructor(private readonly sink?: (record: CopilotConversationAuditRecord) => void) {}

  record(input: CopilotConversationAuditInput): CopilotConversationAuditRecord {
    const entry = buildConversationAuditRecord(input);
    this.records = [...this.records, entry].slice(-MAX_AUDIT_RECORDS);
    if (this.sink) {
      try {
        this.sink(entry);
      } catch {
        // an audit sink failure must never break the conversation
      }
    }
    return entry;
  }

  list(): CopilotConversationAuditRecord[] {
    return [...this.records];
  }

  clear(): void {
    this.records = [];
  }
}
