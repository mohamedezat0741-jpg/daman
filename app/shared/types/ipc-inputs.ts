import { z } from 'zod';

const trimmedRequiredString = (label: string) => z.string({ required_error: `${label} مطلوب` }).trim().min(1, `${label} مطلوب`);
const trimmedOptionalString = z.string().trim().optional().transform((value) => {
  if (typeof value !== 'string') return undefined;
  return value.length ? value : undefined;
});


const jsonValueSchema: z.ZodType<unknown> = z.lazy(() => z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z.array(jsonValueSchema),
  z.record(jsonValueSchema),
]));

const nonEmptyStringArray = (label: string) => z.array(trimmedRequiredString(label)).min(1, `${label} واحد على الأقل مطلوب`).transform((values) => Array.from(new Set(values)));


export const authLoginInputSchema = z.object({
  username: trimmedRequiredString('اسم الدخول').transform((value) => value.toLowerCase()),
  password: trimmedRequiredString('كلمة المرور'),
}).strict();
export type AuthLoginInput = z.infer<typeof authLoginInputSchema>;

export const settingUpdateInputSchema = z.object({
  key: trimmedRequiredString('مفتاح الإعداد'),
  value: jsonValueSchema,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type SettingUpdateInput = z.infer<typeof settingUpdateInputSchema>;

export const adminCreateUserInputSchema = z.object({
  username: trimmedRequiredString('اسم الدخول').transform((value) => value.toLowerCase()),
  fullName: trimmedRequiredString('الاسم'),
  password: trimmedRequiredString('كلمة المرور'),
  roleIds: nonEmptyStringArray('معرّف الدور'),
}).strict();
export type AdminCreateUserInput = z.infer<typeof adminCreateUserInputSchema>;

export const adminUpdateUserInputSchema = z.object({
  userId: trimmedRequiredString('المستخدم'),
  username: trimmedRequiredString('اسم الدخول').transform((value) => value.toLowerCase()),
  fullName: trimmedRequiredString('الاسم'),
}).strict();
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserInputSchema>;

export const adminSetUserActiveInputSchema = z.object({
  userId: trimmedRequiredString('المستخدم'),
  isActive: z.boolean(),
}).strict();
export type AdminSetUserActiveInput = z.infer<typeof adminSetUserActiveInputSchema>;

export const adminSetUserPasswordInputSchema = z.object({
  userId: trimmedRequiredString('المستخدم'),
  password: trimmedRequiredString('كلمة المرور'),
}).strict();
export type AdminSetUserPasswordInput = z.infer<typeof adminSetUserPasswordInputSchema>;

export const adminSetUserRolesInputSchema = z.object({
  userId: trimmedRequiredString('المستخدم'),
  roleIds: nonEmptyStringArray('معرّف الدور'),
}).strict();
export type AdminSetUserRolesInput = z.infer<typeof adminSetUserRolesInputSchema>;

export const adminSetRolePermissionsInputSchema = z.object({
  roleId: trimmedRequiredString('الدور'),
  permissionIds: z.array(trimmedRequiredString('معرّف الصلاحية')).transform((values) => Array.from(new Set(values))),
}).strict();
export type AdminSetRolePermissionsInput = z.infer<typeof adminSetRolePermissionsInputSchema>;
const walletTransferDirectionSchema = z.enum(['cash_in', 'cash_out'], { required_error: 'اتجاه العملية مطلوب' });
const walletTransferCommissionModeSchema = z.enum(['added', 'deducted']);

const walletTransferWalletBaseSchema = z.object({
  code: trimmedRequiredString('كود المحفظة'),
  name: trimmedRequiredString('اسم المحفظة'),
  provider: trimmedRequiredString('مزود المحفظة'),
  phone: trimmedOptionalString,
  maxTransferLimit: z.number().finite().min(0, 'الحد الأقصى للتحويل غير صالح').optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();

export const walletTransferCreateWalletInputSchema = walletTransferWalletBaseSchema;
export type WalletTransferCreateWalletInput = z.infer<typeof walletTransferCreateWalletInputSchema>;

export const walletTransferUpdateWalletInputSchema = walletTransferWalletBaseSchema.extend({
  walletId: trimmedRequiredString('معرّف المحفظة'),
}).strict();
export type WalletTransferUpdateWalletInput = z.infer<typeof walletTransferUpdateWalletInputSchema>;

export const walletTransferCreateOperationInputSchema = z.object({
  walletId: trimmedRequiredString('معرّف المحفظة'),
  cashboxId: trimmedRequiredString('معرّف الخزنة'),
  direction: walletTransferDirectionSchema,
  amount: z.number().finite().positive('القيمة يجب أن تكون أكبر من صفر'),
  commissionAmount: z.number().finite().min(0, 'العمولة غير صالحة').optional(),
  commissionMode: walletTransferCommissionModeSchema.optional(),
  referenceCode: trimmedOptionalString,
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferCreateOperationInput = z.infer<typeof walletTransferCreateOperationInputSchema>;

export const walletTransferReverseInputSchema = z.object({
  operationId: trimmedRequiredString('معرّف العملية'),
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferReverseInput = z.infer<typeof walletTransferReverseInputSchema>;

export const walletTransferUnlockWalletInputSchema = z.object({
  walletId: trimmedRequiredString('معرّف المحفظة'),
  resetUsedAmount: z.boolean().optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferUnlockWalletInput = z.infer<typeof walletTransferUnlockWalletInputSchema>;

export const walletTransferSetWalletActiveInputSchema = z.object({
  walletId: trimmedRequiredString('معرّف المحفظة'),
  isActive: z.boolean(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferSetWalletActiveInput = z.infer<typeof walletTransferSetWalletActiveInputSchema>;

export const walletTransferDeleteWalletInputSchema = z.object({
  walletId: trimmedRequiredString('معرّف المحفظة'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferDeleteWalletInput = z.infer<typeof walletTransferDeleteWalletInputSchema>;


export const walletTransferBetweenWalletsInputSchema = z.object({
  sourceWalletId: trimmedRequiredString('معرّف المحفظة المصدر'),
  targetWalletId: trimmedRequiredString('معرّف المحفظة الهدف'),
  amount: z.number().finite().positive('قيمة التحويل يجب أن تكون أكبر من صفر'),
  feeAmount: z.number().finite().min(0, 'رسوم التحويل غير صالحة').optional(),
  referenceCode: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WalletTransferBetweenWalletsInput = z.infer<typeof walletTransferBetweenWalletsInputSchema>;

export const terminalCreateInputSchema = z.object({
  code: trimmedRequiredString('كود الماكينة'),
  name: trimmedRequiredString('اسم الماكينة'),
  provider: trimmedRequiredString('مزود الماكينة'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type TerminalCreateInput = z.infer<typeof terminalCreateInputSchema>;

export const expenseCategoryCreateInputSchema = z.object({
  name: trimmedRequiredString('اسم بند المصروف'),
  userId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ExpenseCategoryCreateInput = z.infer<typeof expenseCategoryCreateInputSchema>;

export const expenseCreateInputSchema = z.object({
  categoryId: trimmedRequiredString('معرّف بند المصروف'),
  cashboxId: trimmedRequiredString('معرّف الخزنة'),
  amount: z.number().finite().positive('قيمة المصروف يجب أن تكون أكبر من صفر'),
  note: trimmedOptionalString,
  userId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ExpenseCreateInput = z.infer<typeof expenseCreateInputSchema>;



const treasuryAdjustmentAccountTypeSchema = z.enum(['cashbox', 'wallet']);
const treasuryAdjustmentDirectionSchema = z.enum(['in', 'out']);
const treasuryAdjustmentReasonCodeSchema = z.enum(['payment_correction', 'expense_correction', 'balance_correction', 'manual_adjustment']);
const partnerAdjustmentPartnerTypeSchema = z.enum(['customer', 'supplier']);
const partnerAdjustmentEntryTypeSchema = z.enum(['debit', 'credit']);
const partnerAdjustmentReasonCodeSchema = z.enum(['opening_balance_fix', 'reconciliation_correction', 'manual_adjustment']);

export const treasuryAdjustmentCreateInputSchema = z.object({
  accountType: treasuryAdjustmentAccountTypeSchema,
  accountId: trimmedRequiredString('معرّف الحساب'),
  direction: treasuryAdjustmentDirectionSchema,
  amount: z.number().finite().positive('قيمة التسوية يجب أن تكون أكبر من صفر'),
  note: trimmedOptionalString,
  reasonCode: treasuryAdjustmentReasonCodeSchema,
  referenceCode: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type TreasuryAdjustmentCreateInput = z.infer<typeof treasuryAdjustmentCreateInputSchema>;

export const partnerAdjustmentCreateInputSchema = z.object({
  partnerType: partnerAdjustmentPartnerTypeSchema,
  partnerId: trimmedRequiredString('معرّف الطرف'),
  entryType: partnerAdjustmentEntryTypeSchema,
  amount: z.number().finite().positive('قيمة التسوية يجب أن تكون أكبر من صفر'),
  note: trimmedOptionalString,
  reasonCode: partnerAdjustmentReasonCodeSchema,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type PartnerAdjustmentCreateInput = z.infer<typeof partnerAdjustmentCreateInputSchema>;

export const transferToMainCashboxInputSchema = z.object({
  sourceCashboxId: trimmedRequiredString('معرّف الخزنة المصدر'),
  mainCashboxId: trimmedRequiredString('معرّف الخزنة الرئيسية'),
  amount: z.number().finite().positive('قيمة التحويل يجب أن تكون أكبر من صفر'),
  note: trimmedOptionalString,
  userId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type TransferToMainCashboxInput = z.infer<typeof transferToMainCashboxInputSchema>;

export const openDrawerInputSchema = z.object({
  cashboxId: trimmedRequiredString('معرّف الخزنة'),
  openingAmount: z.number().finite().min(0, 'الرصيد الافتتاحي يجب أن يكون رقمًا غير سالب'),
  userId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type OpenDrawerInput = z.infer<typeof openDrawerInputSchema>;

export const closeDrawerInputSchema = z.object({
  sessionId: trimmedRequiredString('معرّف الجلسة'),
  closingAmount: z.number().finite().min(0, 'الرصيد عند الإغلاق يجب أن يكون رقمًا غير سالب'),
  expectedAmount: z.number().finite().optional(),
  reason: trimmedOptionalString,
  note: trimmedOptionalString,
  userId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CloseDrawerInput = z.infer<typeof closeDrawerInputSchema>;

const serviceMachineFundingSourceSchema = z.enum(['cashbox', 'agent']);
const serviceMachineSettlementKindSchema = z.enum(['cashbox_payment', 'return_to_agent', 'return_to_cashbox']);

const nullableTrimmedOptionalString = z.any().transform((value): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
});

const serviceMachineBaseSchema = z.object({
  code: trimmedRequiredString('كود الماكينة'),
  name: trimmedRequiredString('اسم الماكينة'),
  provider: trimmedRequiredString('مزود الماكينة'),
  machineNumber: trimmedOptionalString,
  agentName: trimmedOptionalString,
  allowNegativeBalance: z.boolean().optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();

export const serviceMachineCreateInputSchema = serviceMachineBaseSchema;
export type ServiceMachineCreateInput = z.infer<typeof serviceMachineCreateInputSchema>;

export const serviceMachineUpdateInputSchema = serviceMachineBaseSchema.extend({
  machineId: trimmedRequiredString('معرّف الماكينة'),
}).strict();
export type ServiceMachineUpdateInput = z.infer<typeof serviceMachineUpdateInputSchema>;

export const serviceMachineSetActiveInputSchema = z.object({
  machineId: trimmedRequiredString('معرّف الماكينة'),
  isActive: z.boolean(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineSetActiveInput = z.infer<typeof serviceMachineSetActiveInputSchema>;

export const serviceMachineDeleteInputSchema = z.object({
  machineId: trimmedRequiredString('معرّف الماكينة'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineDeleteInput = z.infer<typeof serviceMachineDeleteInputSchema>;

export const serviceMachineRechargeInputSchema = z.object({
  machineId: trimmedRequiredString('معرّف الماكينة'),
  amount: z.number().finite().positive('قيمة الشحن يجب أن تكون أكبر من صفر'),
  cashboxId: trimmedOptionalString,
  referenceCode: trimmedOptionalString,
  fundingSource: serviceMachineFundingSourceSchema.optional(),
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineRechargeInput = z.infer<typeof serviceMachineRechargeInputSchema>;

export const serviceMachineSellInputSchema = z.object({
  machineId: trimmedRequiredString('معرّف الماكينة'),
  serviceName: trimmedRequiredString('اسم الخدمة'),
  amount: z.number().finite().positive('قيمة الخدمة يجب أن تكون أكبر من صفر'),
  cashboxId: trimmedOptionalString,
  cashCollected: z.number().finite().min(0, 'الكاش المحصل غير صالح').optional(),
  commissionAmount: z.number().finite().min(0, 'العمولة غير صالحة').optional(),
  referenceCode: trimmedOptionalString,
  customerId: nullableTrimmedOptionalString,
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineSellInput = z.infer<typeof serviceMachineSellInputSchema>;

export const serviceMachineSettleAgentInputSchema = z.object({
  machineId: trimmedRequiredString('معرّف الماكينة'),
  amount: z.number().finite().positive('قيمة السداد يجب أن تكون أكبر من صفر'),
  cashboxId: trimmedOptionalString,
  paymentMethod: trimmedOptionalString,
  agentName: trimmedOptionalString,
  referenceCode: trimmedOptionalString,
  note: trimmedOptionalString,
  settlementKind: serviceMachineSettlementKindSchema.optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineSettleAgentInput = z.infer<typeof serviceMachineSettleAgentInputSchema>;

export const serviceMachineReverseTransactionInputSchema = z.object({
  transactionId: trimmedRequiredString('معرّف الحركة'),
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineReverseTransactionInput = z.infer<typeof serviceMachineReverseTransactionInputSchema>;

export const serviceMachineReverseSettlementInputSchema = z.object({
  settlementId: trimmedRequiredString('معرّف التسوية'),
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ServiceMachineReverseSettlementInput = z.infer<typeof serviceMachineReverseSettlementInputSchema>;

const productMediaVariantTypeSchema = z.enum(['general', 'size', 'color', 'edition', 'package']);

export const productMediaAddInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  assetPaths: z.array(trimmedRequiredString('مسار الوسيط')).min(1, 'اختر وسيطًا واحدًا على الأقل'),
  variantType: productMediaVariantTypeSchema.optional(),
  variantValue: trimmedOptionalString,
  caption: trimmedOptionalString,
  marketingNote: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductMediaAddInput = z.infer<typeof productMediaAddInputSchema>;

export const productMediaUpdateMetaInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  mediaId: trimmedRequiredString('معرّف الوسيط'),
  variantType: productMediaVariantTypeSchema.optional(),
  variantValue: trimmedOptionalString,
  caption: trimmedOptionalString,
  marketingNote: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductMediaUpdateMetaInput = z.infer<typeof productMediaUpdateMetaInputSchema>;

export const productMediaSetPrimaryInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  mediaId: trimmedRequiredString('معرّف الوسيط'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductMediaSetPrimaryInput = z.infer<typeof productMediaSetPrimaryInputSchema>;

export const productMediaDeleteInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  mediaId: trimmedRequiredString('معرّف الوسيط'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductMediaDeleteInput = z.infer<typeof productMediaDeleteInputSchema>;


const purchasePaymentMethodSchema = z.enum(['cash', 'wallet', 'credit', 'card']);
const supplierReturnRefundMethodSchema = z.enum(['cash', 'wallet', 'credit']);

const purchaseLineInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  qty: z.number().finite().positive('الكمية يجب أن تكون أكبر من صفر'),
  cost: z.number().finite().min(0, 'تكلفة الصنف غير صالحة'),
}).strict();

const purchasePaymentInputSchema = z.object({
  method: purchasePaymentMethodSchema,
  amount: z.number().finite().positive('قيمة السداد يجب أن تكون أكبر من صفر'),
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  referenceCode: trimmedOptionalString,
}).strict();

export const purchaseCreateInputSchema = z.object({
  supplierId: trimmedRequiredString('معرّف المورد'),
  warehouseId: trimmedRequiredString('معرّف المخزن'),
  userId: trimmedRequiredString('معرّف المستخدم'),
  notes: trimmedOptionalString,
  mode: z.enum(['draft', 'posted']).optional(),
  discountTotal: z.number().finite().min(0, 'الخصم غير صالح').optional(),
  taxTotal: z.number().finite().min(0, 'الضريبة غير صالحة').optional(),
  lines: z.array(purchaseLineInputSchema).min(1, 'لا يمكن إنشاء فاتورة شراء فارغة'),
  payments: z.array(purchasePaymentInputSchema).optional(),
}).strict();
export type PurchaseCreateInput = z.infer<typeof purchaseCreateInputSchema>;

export const purchaseUpdateDraftInputSchema = z.object({
  purchaseId: trimmedRequiredString('معرّف فاتورة الشراء'),
  supplierId: trimmedRequiredString('معرّف المورد'),
  warehouseId: trimmedRequiredString('معرّف المخزن'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  notes: trimmedOptionalString,
  discountTotal: z.number().finite().min(0, 'الخصم غير صالح').optional(),
  taxTotal: z.number().finite().min(0, 'الضريبة غير صالحة').optional(),
  lines: z.array(purchaseLineInputSchema).min(1, 'لا يمكن حفظ مسودة فارغة'),
  payments: z.array(purchasePaymentInputSchema).optional(),
}).strict();
export type PurchaseUpdateDraftInput = z.infer<typeof purchaseUpdateDraftInputSchema>;

export const purchaseCancelDraftInputSchema = z.object({
  purchaseId: trimmedRequiredString('معرّف فاتورة الشراء'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type PurchaseCancelDraftInput = z.infer<typeof purchaseCancelDraftInputSchema>;

export const purchaseAddPaymentInputSchema = z.object({
  purchaseId: trimmedRequiredString('معرّف فاتورة الشراء'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  method: purchasePaymentMethodSchema,
  amount: z.number().finite().positive('قيمة السداد يجب أن تكون أكبر من صفر'),
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  referenceCode: trimmedOptionalString,
}).strict();
export type PurchaseAddPaymentInput = z.infer<typeof purchaseAddPaymentInputSchema>;

export const purchasePostInputSchema = z.object({
  purchaseId: trimmedRequiredString('معرّف فاتورة الشراء'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type PurchasePostInput = z.infer<typeof purchasePostInputSchema>;

const supplierReturnItemInputSchema = z.object({
  purchaseItemId: trimmedRequiredString('معرّف سطر الشراء'),
  qty: z.number().finite().positive('كمية المرتجع يجب أن تكون أكبر من صفر'),
  refundTotal: z.number().finite().min(0, 'قيمة المرتجع غير صالحة'),
}).strict();

export const supplierReturnCreateInputSchema = z.object({
  purchaseId: trimmedRequiredString('معرّف فاتورة الشراء'),
  userId: trimmedRequiredString('معرّف المستخدم'),
  refundMethod: supplierReturnRefundMethodSchema,
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  items: z.array(supplierReturnItemInputSchema).min(1, 'المرتجع بدون عناصر غير صالح'),
}).strict();
export type SupplierReturnCreateInput = z.infer<typeof supplierReturnCreateInputSchema>;

const stockCountLineInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  countedQty: z.number().finite('الكمية المعدودة غير صالحة'),
}).strict();

export const stockCountCreateInputSchema = z.object({
  warehouseId: trimmedRequiredString('معرّف المخزن'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  note: trimmedOptionalString,
  lines: z.array(stockCountLineInputSchema).min(1, 'جلسة الجرد تحتاج أصنافًا'),
}).strict();
export type StockCountCreateInput = z.infer<typeof stockCountCreateInputSchema>;

export const stockCountUpdateInputSchema = z.object({
  sessionId: trimmedRequiredString('معرّف جلسة الجرد'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  note: trimmedOptionalString,
  lines: z.array(stockCountLineInputSchema).min(1, 'الجلسة تحتاج أسطرًا'),
}).strict();
export type StockCountUpdateInput = z.infer<typeof stockCountUpdateInputSchema>;

export const stockCountApproveInputSchema = z.object({
  sessionId: trimmedRequiredString('معرّف جلسة الجرد'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type StockCountApproveInput = z.infer<typeof stockCountApproveInputSchema>;

export const stockCountRecountInputSchema = z.object({
  sessionId: trimmedRequiredString('معرّف جلسة الجرد'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type StockCountRecountInput = z.infer<typeof stockCountRecountInputSchema>;

export const stockCountPostInputSchema = z.object({
  sessionId: trimmedRequiredString('معرّف جلسة الجرد'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type StockCountPostInput = z.infer<typeof stockCountPostInputSchema>;


const saleLineInputSchema = z.object({
  productId: trimmedRequiredString('معرّف الصنف'),
  sku: trimmedRequiredString('كود الصنف'),
  name: trimmedRequiredString('اسم الصنف'),
  qty: z.number().finite().positive('الكمية يجب أن تكون أكبر من صفر'),
  price: z.number().finite().min(0, 'سعر الصنف غير صالح'),
  discount: z.number().finite().min(0, 'خصم الصنف غير صالح').optional(),
}).strict();

const salePaymentInputSchema = z.object({
  method: z.enum(['cash', 'card', 'wallet', 'transfer', 'credit', 'mixed']),
  amount: z.number().finite().positive('قيمة الدفعة يجب أن تكون أكبر من صفر'),
  walletId: trimmedOptionalString,
  terminalId: trimmedOptionalString,
  reference: trimmedOptionalString,
}).strict();

export const saleCreateInputSchema = z.object({
  customerId: trimmedOptionalString,
  userId: trimmedRequiredString('معرّف المستخدم'),
  terminalId: trimmedOptionalString,
  salesStaffId: trimmedOptionalString,
  heldCartId: trimmedOptionalString,
  notes: trimmedOptionalString,
  storeId: trimmedRequiredString('معرّف المتجر'),
  warehouseId: trimmedRequiredString('معرّف المخزن'),
  cashboxId: trimmedRequiredString('معرّف الخزنة'),
  redeemPoints: z.number().int().min(0, 'نقاط الولاء غير صالحة').optional(),
  lines: z.array(saleLineInputSchema).min(1, 'لا يمكن إنشاء فاتورة بيع فارغة'),
  payments: z.array(salePaymentInputSchema).min(1, 'يجب تسجيل دفعة واحدة على الأقل'),
}).strict();
export type SaleCreateInput = z.infer<typeof saleCreateInputSchema>;

const saleReturnItemInputSchema = z.object({
  saleItemId: trimmedRequiredString('معرّف سطر البيع'),
  qty: z.number().finite().positive('كمية المرتجع يجب أن تكون أكبر من صفر'),
  refundTotal: z.number().finite().min(0, 'قيمة المرتجع غير صالحة'),
}).strict();

export const saleReturnCreateInputSchema = z.object({
  saleId: trimmedRequiredString('معرّف البيع'),
  userId: trimmedRequiredString('معرّف المستخدم'),
  customerId: trimmedOptionalString,
  warehouseId: trimmedOptionalString,
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  refundMethod: z.enum(['cash', 'wallet', 'credit']),
  items: z.array(saleReturnItemInputSchema).min(1, 'يجب إضافة عنصر مرتجع واحد على الأقل'),
}).strict();
export type SaleReturnCreateInput = z.infer<typeof saleReturnCreateInputSchema>;

export const repairCreateInputSchema = z.object({
  customerId: trimmedOptionalString,
  deviceName: trimmedRequiredString('اسم الجهاز'),
  issueDescription: trimmedRequiredString('وصف العطل'),
  estimatedCost: z.number().finite().positive('التكلفة التقديرية يجب أن تكون أكبر من صفر'),
  depositAmount: z.number().finite().min(0, 'العربون غير صالح').optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type RepairCreateInput = z.infer<typeof repairCreateInputSchema>;

export const repairChangeStatusInputSchema = z.object({
  repairId: trimmedRequiredString('معرّف أمر الصيانة'),
  newStatus: z.enum(['received', 'diagnosing', 'repairing', 'ready', 'delivered']),
  note: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type RepairChangeStatusInput = z.infer<typeof repairChangeStatusInputSchema>;

export const repairAddPaymentInputSchema = z.object({
  repairId: trimmedRequiredString('معرّف أمر الصيانة'),
  amount: z.number().finite().positive('قيمة الدفعة يجب أن تكون أكبر من صفر'),
  method: z.enum(['cash', 'wallet', 'card']),
  note: trimmedOptionalString,
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  terminalId: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type RepairAddPaymentInput = z.infer<typeof repairAddPaymentInputSchema>;


const marketingCampaignStatusSchema = z.enum(["draft", "ready", "completed"]);
const whatsappMessageTypeSchema = z.enum(["free_text", "invoice", "account_statement", "test"]);
const whatsappEntityTypeSchema = z.enum(["customer", "supplier", "sale", "system"]);
const devAssistantTaskTypeSchema = z.enum(["audit", "bug_fix", "patch_proposal", "migration"]);

export const marketingCreateCampaignInputSchema = z.object({
  name: trimmedRequiredString('اسم الحملة'),
  templateId: trimmedRequiredString('القالب'),
  segmentJson: trimmedRequiredString('شريحة الحملة'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type MarketingCreateCampaignInput = z.infer<typeof marketingCreateCampaignInputSchema>;

export const marketingUpdateCampaignStatusInputSchema = z.object({
  campaignId: trimmedRequiredString('الحملة'),
  status: marketingCampaignStatusSchema,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type MarketingUpdateCampaignStatusInput = z.infer<typeof marketingUpdateCampaignStatusInputSchema>;

export const marketingExecuteCampaignInputSchema = z.object({
  campaignId: trimmedRequiredString('الحملة'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type MarketingExecuteCampaignInput = z.infer<typeof marketingExecuteCampaignInputSchema>;

export const whatsAppSaveTemplateInputSchema = z.object({
  id: trimmedOptionalString,
  code: trimmedRequiredString('كود القالب'),
  name: trimmedRequiredString('اسم القالب'),
  bodyText: trimmedRequiredString('نص القالب'),
  isActive: z.boolean().optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WhatsAppSaveTemplateInput = z.infer<typeof whatsAppSaveTemplateInputSchema>;

export const whatsAppDeleteTemplateInputSchema = z.object({
  templateId: trimmedRequiredString('القالب'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WhatsAppDeleteTemplateInput = z.infer<typeof whatsAppDeleteTemplateInputSchema>;

export const whatsAppQueueMessageInputSchema = z.object({
  phone: trimmedRequiredString('رقم الهاتف'),
  message: trimmedRequiredString('نص الرسالة'),
  entityType: whatsappEntityTypeSchema,
  entityId: trimmedOptionalString,
  recipientName: nullableTrimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  messageType: whatsappMessageTypeSchema,
}).strict();
export type WhatsAppQueueMessageInput = z.infer<typeof whatsAppQueueMessageInputSchema>;

export const whatsAppQueueItemActionInputSchema = z.object({
  queueId: trimmedRequiredString('عنصر الطابور'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type WhatsAppQueueItemActionInput = z.infer<typeof whatsAppQueueItemActionInputSchema>;

export const whatsAppSendMessageInputSchema = whatsAppQueueMessageInputSchema;
export type WhatsAppSendMessageInput = z.infer<typeof whatsAppSendMessageInputSchema>;

const developerAssistantConfigOverrideSchema = z.object({
  enabled: z.boolean().optional(),
  model: trimmedOptionalString,
  apiKey: trimmedOptionalString,
  baseUrl: trimmedOptionalString,
  projectRoot: trimmedOptionalString,
  maxFiles: z.number().int().min(1).max(12).optional(),
  maxFileChars: z.number().int().min(2000).max(40000).optional(),
  requestTimeoutMs: z.number().int().min(5000).max(180000).optional(),
  safeMode: z.boolean().optional(),
  includeProjectTree: z.boolean().optional(),
  maxDiscoveryCandidates: z.number().int().min(4).max(20).optional(),
}).strict();

export const developerAssistantDiscoverInputSchema = z.object({
  taskType: devAssistantTaskTypeSchema,
  prompt: trimmedRequiredString('وصف المهمة'),
  selectedFiles: z.array(trimmedRequiredString('الملف')).optional(),
  overrideConfig: developerAssistantConfigOverrideSchema.partial().optional(),
}).strict();
export type DeveloperAssistantDiscoverInput = z.infer<typeof developerAssistantDiscoverInputSchema>;

export const developerAssistantRunInputSchema = z.object({
  taskType: devAssistantTaskTypeSchema,
  prompt: trimmedRequiredString('وصف المهمة'),
  selectedFiles: z.array(trimmedRequiredString('الملف')).optional(),
  errorText: trimmedOptionalString,
  includeProjectTree: z.boolean().optional(),
  overrideConfig: developerAssistantConfigOverrideSchema.partial().optional(),
}).strict();
export type DeveloperAssistantRunInput = z.infer<typeof developerAssistantRunInputSchema>;


export const productCatalogSetActiveInputSchema = z.object({
  productId: trimmedRequiredString('معرّف المنتج'),
  isActive: z.boolean(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductCatalogSetActiveInput = z.infer<typeof productCatalogSetActiveInputSchema>;

export const productCatalogDeleteInputSchema = z.object({
  productId: trimmedRequiredString('معرّف المنتج'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type ProductCatalogDeleteInput = z.infer<typeof productCatalogDeleteInputSchema>;

export const customerCreateInputSchema = z.object({
  code: trimmedRequiredString('كود العميل'),
  name: trimmedRequiredString('اسم العميل'),
  phone: trimmedOptionalString,
  whatsapp: trimmedOptionalString,
  openingBalance: z.number().finite().optional(),
  loyaltyPoints: z.number().int('نقاط الولاء يجب أن تكون عددًا صحيحًا').min(0, 'نقاط الولاء يجب أن تكون رقمًا غير سالب').optional(),
  customerType: trimmedOptionalString,
  creditLimit: z.number().finite().min(0, 'الحد الائتماني يجب أن يكون رقمًا غير سالب').optional(),
  autoBlockOnLimit: z.boolean().optional(),
  notes: trimmedOptionalString,
  tags: z.array(trimmedRequiredString('وسم العميل')).optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CustomerCreateInput = z.infer<typeof customerCreateInputSchema>;

export const customerUpdateInputSchema = z.object({
  customerId: trimmedRequiredString('معرّف العميل'),
  code: trimmedRequiredString('كود العميل'),
  name: trimmedRequiredString('اسم العميل'),
  phone: trimmedOptionalString,
  whatsapp: trimmedOptionalString,
  customerType: trimmedOptionalString,
  creditLimit: z.number().finite().min(0, 'الحد الائتماني يجب أن يكون رقمًا غير سالب').optional(),
  autoBlockOnLimit: z.boolean().optional(),
  notes: trimmedOptionalString,
  tags: z.array(trimmedRequiredString('وسم العميل')).optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CustomerUpdateInput = z.infer<typeof customerUpdateInputSchema>;

export const customerSetActiveInputSchema = z.object({
  customerId: trimmedRequiredString('معرّف العميل'),
  isActive: z.boolean(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CustomerSetActiveInput = z.infer<typeof customerSetActiveInputSchema>;

export const customerAddPaymentInputSchema = z.object({
  customerId: trimmedRequiredString('معرّف العميل'),
  amount: z.number().finite().positive('قيمة السداد يجب أن تكون أكبر من صفر'),
  method: z.enum(['cash', 'wallet', 'card'], { required_error: 'طريقة السداد مطلوبة' }),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
  note: trimmedOptionalString,
  cashboxId: trimmedOptionalString,
  walletId: trimmedOptionalString,
  terminalId: trimmedOptionalString,
}).strict();
export type CustomerAddPaymentInput = z.infer<typeof customerAddPaymentInputSchema>;

export const customerAdjustLoyaltyInputSchema = z.object({
  customerId: trimmedRequiredString('معرّف العميل'),
  pointsDelta: z.number().int('تغيير النقاط يجب أن يكون عددًا صحيحًا'),
  reason: trimmedRequiredString('سبب التعديل'),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CustomerAdjustLoyaltyInput = z.infer<typeof customerAdjustLoyaltyInputSchema>;

export const categoryCreateInputSchema = z.object({
  name: trimmedRequiredString('اسم التصنيف'),
  slug: trimmedRequiredString('المعرف النصي'),
  parentId: z.any().transform((value): string | undefined => {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type CategoryCreateInput = z.infer<typeof categoryCreateInputSchema>;

export const supplierCreateInputSchema = z.object({
  code: trimmedRequiredString('كود المورد'),
  name: trimmedRequiredString('اسم المورد'),
  phone: trimmedOptionalString,
  whatsapp: trimmedOptionalString,
  openingBalance: z.number().finite().optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type SupplierCreateInput = z.infer<typeof supplierCreateInputSchema>;

export const barcodeConfigSaveInputSchema = z.object({
  prefix: trimmedRequiredString('بادئة الباركود'),
  next: z.number().int('القيمة التالية يجب أن تكون عددًا صحيحًا').positive('القيمة التالية يجب أن تكون أكبر من صفر'),
  paperType: z.enum(['A4', 'thermal80']).optional(),
  defaultQty: z.number().int('الكمية الافتراضية يجب أن تكون عددًا صحيحًا').positive('الكمية الافتراضية يجب أن تكون أكبر من صفر').optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type BarcodeConfigSaveInput = z.infer<typeof barcodeConfigSaveInputSchema>;

export const barcodeGenerateMissingInputSchema = z.object({
  limit: z.number().int('الحد يجب أن يكون عددًا صحيحًا').positive('الحد يجب أن يكون أكبر من صفر').optional(),
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type BarcodeGenerateMissingInput = z.infer<typeof barcodeGenerateMissingInputSchema>;

export const barcodeBuildLabelsInputSchema = z.object({
  selections: z.array(z.object({
    productId: trimmedRequiredString('معرّف المنتج'),
    qty: z.number().int('الكمية يجب أن تكون عددًا صحيحًا').positive('الكمية يجب أن تكون أكبر من صفر'),
  }).strict()).min(1, 'اختر منتجًا واحدًا على الأقل'),
  paperType: z.enum(['A4', 'thermal80']).optional(),
}).strict();
export type BarcodeBuildLabelsInput = z.infer<typeof barcodeBuildLabelsInputSchema>;

export const salesStaffCreateInputSchema = z.object({
  code: trimmedRequiredString('كود المندوب'),
  fullName: trimmedRequiredString('اسم المندوب'),
  phone: trimmedOptionalString,
  commissionRate: z.number().finite().min(0, 'نسبة العمولة يجب أن تكون رقمًا غير سالب'),
  monthlyTarget: z.number().finite().min(0, 'الهدف الشهري يجب أن يكون رقمًا غير سالب'),
  userId: trimmedOptionalString,
  actorUserId: trimmedRequiredString('معرّف المستخدم'),
}).strict();
export type SalesStaffCreateInput = z.infer<typeof salesStaffCreateInputSchema>;
