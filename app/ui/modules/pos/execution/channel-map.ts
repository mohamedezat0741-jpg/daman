import type { PosPaymentMethod } from '../../../../shared/types/pos';
import type { MachineOperationType } from './types';

// Pure POS channel/method mapping. No React, no window, no side effects.
// Behavior is a 1:1 extraction of the inline logic previously held in PosPage.tsx.

export type ExecutionChannel = 'cash' | 'card_terminal' | 'wallet' | 'credit' | 'split';

export type MachineExecutionAction = 'sell_balance' | 'cash_in' | 'cash_out' | 'prepare_payment';

export type ServerPaymentMethod = 'cash' | 'card' | 'wallet' | 'credit';

/**
 * Maps an execution-sheet machine operation to the backend machine action.
 * Mirrors the inline mapping in PosPage.handleExecutionPayload (settlement falls through to cash_out).
 */
export function resolveMachineAction(operationType: MachineOperationType): MachineExecutionAction {
  return operationType === 'sell_service'
    ? 'sell_balance'
    : operationType === 'recharge'
      ? 'cash_in'
      : operationType === 'prepare_payment'
        ? 'prepare_payment'
        : 'cash_out';
}

/**
 * Maps a POS payment method to the server payment method.
 * Mirrors the inline `row.method === 'machine' ? 'card' : row.method` normalization in buildSaleSubmissionPayload.
 */
export function mapPaymentMethodToServer(method: PosPaymentMethod): ServerPaymentMethod {
  return method === 'machine' ? 'card' : method;
}

/**
 * Resolves the logical execution channel for a payment method.
 * Recreated (behavior-identical) from the previously removed core/execution-engine.ts.
 * Currently unused — provided for upcoming engine wiring without changing current behavior.
 */
export function resolveExecutionChannel(method: PosPaymentMethod, splitEnabled = false): ExecutionChannel {
  if (splitEnabled) return 'split';
  switch (method) {
    case 'cash':
      return 'cash';
    case 'card':
    case 'machine':
      return 'card_terminal';
    case 'wallet':
      return 'wallet';
    case 'credit':
      return 'credit';
    default:
      return 'cash';
  }
}
