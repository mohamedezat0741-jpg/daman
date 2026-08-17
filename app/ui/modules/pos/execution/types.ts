export type ExecutionStep = 'mode' | 'channel' | 'details' | 'review';
export type ExecutionMode = 'payment' | 'machine_service' | 'wallet_operation';

export type ExecutionChannelOption = {
  id: string;
  label: string;
  description?: string;
  kind: 'terminal' | 'service_machine' | 'wallet_provider' | 'manual';
  status?: 'ready' | 'warning' | 'offline';
  provider?: string | null;
  balance?: number;
  systemBalance?: number;
  commissionRate?: number;
};

export type PaymentOperationType = 'cash' | 'card_terminal' | 'wallet_prepare';
export type MachineOperationType = 'sell_service' | 'recharge' | 'settlement' | 'prepare_payment';
export type WalletOperationType = 'collect' | 'withdraw' | 'inquiry' | 'prepare_payment';

export type ExecutionSheetState = {
  step: ExecutionStep;
  mode: ExecutionMode | null;
  channelId: string | null;
  paymentType: PaymentOperationType;
  machineType: MachineOperationType;
  walletType: WalletOperationType;
  amount: number;
  commission: number;
  reference: string;
  notes: string;
  phoneOrAccount: string;
};

export type ExecutionPayload =
  | {
      mode: 'payment';
      channelId: string;
      operationType: PaymentOperationType;
      amount: number;
      reference?: string;
      notes?: string;
    }
  | {
      mode: 'machine_service';
      channelId: string;
      operationType: MachineOperationType;
      amount: number;
      commission: number;
      reference?: string;
      notes?: string;
      actualBalance?: number;
      systemBalance?: number;
      difference?: number;
    }
  | {
      mode: 'wallet_operation';
      channelId: string;
      operationType: WalletOperationType;
      amount: number;
      commission: number;
      phoneOrAccount?: string;
      reference?: string;
      notes?: string;
    };

export const INITIAL_EXECUTION_STATE: ExecutionSheetState = {
  step: 'mode',
  mode: null,
  channelId: null,
  paymentType: 'cash',
  machineType: 'sell_service',
  walletType: 'collect',
  amount: 0,
  commission: 0,
  reference: '',
  notes: '',
  phoneOrAccount: '',
};
