export type ID = string;

export type RoleKey =
  | 'admin'
  | 'manager'
  | 'supervisor'
  | 'cashier'
  | 'accountant'
  | 'technician'
  | 'sales';

export interface MoneyMovement {
  id: ID;
  amount: number;
  sourceType: string;
  sourceId: string;
  note?: string;
  createdAt: string;
  createdBy: ID;
}

export interface SaleLineInput {
  productId: ID;
  sku: string;
  name: string;
  qty: number;
  price: number;
  discount?: number;
}

export interface SalePaymentInput {
  method: 'cash' | 'card' | 'wallet' | 'transfer' | 'credit' | 'mixed';
  amount: number;
  walletId?: ID;
  terminalId?: ID;
  reference?: string;
}

export interface CreateSaleInput {
  customerId?: ID;
  userId: ID;
  terminalId?: ID;
  salesStaffId?: ID;
  heldCartId?: ID;
  lines: SaleLineInput[];
  payments: SalePaymentInput[];
  notes?: string;
}
