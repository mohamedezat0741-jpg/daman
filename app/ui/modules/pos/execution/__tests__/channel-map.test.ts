import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPaymentMethodToServer, resolveExecutionChannel, resolveMachineAction } from '../channel-map';

test('resolveMachineAction maps each operation type (settlement falls through to cash_out)', () => {
  assert.equal(resolveMachineAction('sell_service'), 'sell_balance');
  assert.equal(resolveMachineAction('recharge'), 'cash_in');
  assert.equal(resolveMachineAction('prepare_payment'), 'prepare_payment');
  assert.equal(resolveMachineAction('settlement'), 'cash_out');
});

test('mapPaymentMethodToServer normalizes machine to card and keeps the rest', () => {
  assert.equal(mapPaymentMethodToServer('machine'), 'card');
  assert.equal(mapPaymentMethodToServer('cash'), 'cash');
  assert.equal(mapPaymentMethodToServer('card'), 'card');
  assert.equal(mapPaymentMethodToServer('wallet'), 'wallet');
  assert.equal(mapPaymentMethodToServer('credit'), 'credit');
});

test('resolveExecutionChannel honors split precedence then per-method mapping', () => {
  assert.equal(resolveExecutionChannel('cash', true), 'split');
  assert.equal(resolveExecutionChannel('wallet', true), 'split');
  assert.equal(resolveExecutionChannel('cash'), 'cash');
  assert.equal(resolveExecutionChannel('card'), 'card_terminal');
  assert.equal(resolveExecutionChannel('machine'), 'card_terminal');
  assert.equal(resolveExecutionChannel('wallet'), 'wallet');
  assert.equal(resolveExecutionChannel('credit'), 'credit');
});
