export type ApprovalActionKey = string;

export interface ApprovalActionSpecification {
  actionType: ApprovalActionKey;
  label: string;
  description: string;
  executeAutomaticallyOnApproval: boolean;
  allowedByDefault: boolean;
}

const actionRegistry: Record<ApprovalActionKey, ApprovalActionSpecification> = {
  'backup.restore': {
    actionType: 'backup.restore',
    label: 'Restore backup',
    description: 'Restore a backup after explicit approval and execution.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  },
  'backup.delete': {
    actionType: 'backup.delete',
    label: 'Delete backup',
    description: 'Delete a backup record after explicit approval and execution.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  },
  'maintenance.enable': {
    actionType: 'maintenance.enable',
    label: 'Enable maintenance mode',
    description: 'Put the runtime into maintenance mode after approval and execution.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  },
  'maintenance.disable': {
    actionType: 'maintenance.disable',
    label: 'Disable maintenance mode',
    description: 'Bring the runtime out of maintenance mode after approval and execution.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  },
  'compatibility.rebuildGraph': {
    actionType: 'compatibility.rebuildGraph',
    label: 'Rebuild compatibility graph',
    description: 'Rebuild compatibility relationships when an approval action is executed.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  },
  'compatibility.resolveCycle': {
    actionType: 'compatibility.resolveCycle',
    label: 'Resolve compatibility cycle',
    description: 'Resolve a detected compatibility cycle after explicit approval and execution.',
    executeAutomaticallyOnApproval: false,
    allowedByDefault: true
  }
};

export class ApprovalActionRegistry {
  static getAction(actionType: string): ApprovalActionSpecification | null {
    return actionRegistry[actionType] ?? null;
  }

  static listAvailableActions(): ApprovalActionSpecification[] {
    return Object.values(actionRegistry);
  }

  static isAuthorizedAction(actionType: string): boolean {
    return Boolean(actionRegistry[actionType]);
  }
}
