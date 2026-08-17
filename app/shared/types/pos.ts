export type PosPaymentMethod = 'cash' | 'card' | 'wallet' | 'machine' | 'credit';

export type PosChannelAvailability = {
  cash: boolean;
  card: boolean;
  wallet: boolean;
  machine: boolean;
  credit: boolean;
};

export type PosSessionBlockReason =
  | 'drawer_required'
  | 'cashbox_missing'
  | 'warehouse_missing'
  | 'store_missing'
  | 'user_not_allowed'
  | 'session_inactive';

export type PosSessionContext = {
  userId: string;
  cashierName: string;
  storeId: string | null;
  storeName: string | null;
  warehouseId: string | null;
  warehouseName: string | null;
  cashboxId: string | null;
  cashboxName: string | null;
  drawerSessionId: string | null;
  drawerStatus: 'open' | 'closed' | 'unknown';
  allowedChannels: PosChannelAvailability;
  blockedReasons: PosSessionBlockReason[];
  canSell: boolean;
};

export type SaleDraftStatus =
  | 'draft'
  | 'invalid'
  | 'ready_for_payment'
  | 'payment_pending'
  | 'posting'
  | 'completed'
  | 'failed';

export type SaleDraftLine = {
  lineId: string;
  productId: string;
  sku: string;
  name: string;
  barcode?: string | null;
  qty: number;
  unitPrice: number;
  qtyOnHand: number;
  lineDiscount: number;
  maxDiscount: number;
  bestPickLocationCode?: string | null;
  bestPickLocationName?: string | null;
};

export type SaleDraftPricing = {
  subtotal: number;
  lineDiscountTotal: number;
  orderDiscountTotal: number;
  couponDiscountTotal: number;
  loyaltyRedeemAmount: number;
  taxTotal: number;
  grandTotal: number;
};

export type SaleDraftValidationIssueCode =
  | 'cart_empty'
  | 'stock_exceeded'
  | 'discount_exceeded'
  | 'customer_required_for_credit'
  | 'wallet_required'
  | 'terminal_required'
  | 'drawer_required_for_cash'
  | 'grand_total_invalid'
  | 'payment_method_blocked'
  | 'payment_not_prepared';

export type SaleDraftValidationIssue = {
  code: SaleDraftValidationIssueCode;
  message: string;
  lineId?: string;
};

export type SaleDraft = {
  id: string;
  status: SaleDraftStatus;
  customerId: string | null;
  salesStaffId: string | null;
  paymentMethod: PosPaymentMethod;
  walletId: string | null;
  terminalId: string | null;
  redeemPoints: number;
  orderDiscountTotal: number;
  marketingCouponId: string | null;
  marketingCouponCode: string | null;
  marketingCouponDiscount: number;
  lines: SaleDraftLine[];
  pricing: SaleDraftPricing;
  validationIssues: SaleDraftValidationIssue[];
  note?: string;
  createdAt: string;
  updatedAt: string;
};

export type PosPaymentRuntimeStatus =
  | 'idle'
  | 'requires_preparation'
  | 'preparing'
  | 'prepared'
  | 'failed';

export type PosPaymentRuntime = {
  status: PosPaymentRuntimeStatus;
  method: PosPaymentMethod;
  amount: number;
  reference: string | null;
  providerLabel: string | null;
  preparedAt: string | null;
  error: string | null;
};
