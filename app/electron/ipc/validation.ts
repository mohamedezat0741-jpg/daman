import { ZodError, type ZodType } from 'zod';
import {
  authLoginInputSchema,
  treasuryAdjustmentCreateInputSchema,
  partnerAdjustmentCreateInputSchema,
  transferToMainCashboxInputSchema,
  openDrawerInputSchema,
  closeDrawerInputSchema,
  walletTransferCreateOperationInputSchema,
  walletTransferCreateWalletInputSchema,
  walletTransferDeleteWalletInputSchema,
  walletTransferBetweenWalletsInputSchema,
  terminalCreateInputSchema,
  expenseCategoryCreateInputSchema,
  expenseCreateInputSchema,
  saleCreateInputSchema,
  saleReturnCreateInputSchema,
  repairCreateInputSchema,
  repairChangeStatusInputSchema,
  repairAddPaymentInputSchema,
  walletTransferReverseInputSchema,
  walletTransferSetWalletActiveInputSchema,
  walletTransferUnlockWalletInputSchema,
  walletTransferUpdateWalletInputSchema,
  serviceMachineCreateInputSchema,
  serviceMachineUpdateInputSchema,
  serviceMachineSetActiveInputSchema,
  serviceMachineDeleteInputSchema,
  serviceMachineRechargeInputSchema,
  serviceMachineSellInputSchema,
  serviceMachineSettleAgentInputSchema,
  serviceMachineReverseTransactionInputSchema,
  serviceMachineReverseSettlementInputSchema,
  type AuthLoginInput,
  type TreasuryAdjustmentCreateInput,
  type PartnerAdjustmentCreateInput,
  type TransferToMainCashboxInput,
  type OpenDrawerInput,
  type CloseDrawerInput,
  type WalletTransferCreateOperationInput,
  type WalletTransferCreateWalletInput,
  type WalletTransferDeleteWalletInput,
  type WalletTransferBetweenWalletsInput,
  type TerminalCreateInput,
  type ExpenseCategoryCreateInput,
  type ExpenseCreateInput,
  type SaleCreateInput,
  type SaleReturnCreateInput,
  type RepairCreateInput,
  type RepairChangeStatusInput,
  type RepairAddPaymentInput,
  type WalletTransferReverseInput,
  type WalletTransferSetWalletActiveInput,
  type WalletTransferUnlockWalletInput,
  type WalletTransferUpdateWalletInput,
  type ServiceMachineCreateInput,
  type ServiceMachineUpdateInput,
  type ServiceMachineSetActiveInput,
  type ServiceMachineDeleteInput,
  type ServiceMachineRechargeInput,
  type ServiceMachineSellInput,
  type ServiceMachineSettleAgentInput,
  type ServiceMachineReverseTransactionInput,
  type ServiceMachineReverseSettlementInput,
  productMediaAddInputSchema,
  productMediaUpdateMetaInputSchema,
  productMediaSetPrimaryInputSchema,
  productMediaDeleteInputSchema,
  type ProductMediaAddInput,
  type ProductMediaUpdateMetaInput,
  type ProductMediaSetPrimaryInput,
  type ProductMediaDeleteInput,
  purchaseCreateInputSchema,
  purchaseUpdateDraftInputSchema,
  purchaseCancelDraftInputSchema,
  purchaseAddPaymentInputSchema,
  purchasePostInputSchema,
  supplierReturnCreateInputSchema,
  stockCountCreateInputSchema,
  stockCountUpdateInputSchema,
  stockCountApproveInputSchema,
  stockCountRecountInputSchema,
  stockCountPostInputSchema,
  type PurchaseCreateInput,
  type PurchaseUpdateDraftInput,
  type PurchaseCancelDraftInput,
  type PurchaseAddPaymentInput,
  type PurchasePostInput,
  type SupplierReturnCreateInput,
  type StockCountCreateInput,
  type StockCountUpdateInput,
  type StockCountApproveInput,
  type StockCountRecountInput,
  type StockCountPostInput,
  settingUpdateInputSchema,
  adminCreateUserInputSchema,
  adminUpdateUserInputSchema,
  adminSetUserActiveInputSchema,
  adminSetUserPasswordInputSchema,
  adminSetUserRolesInputSchema,
  adminSetRolePermissionsInputSchema,
  type SettingUpdateInput,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminSetUserActiveInput,
  type AdminSetUserPasswordInput,
  type AdminSetUserRolesInput,
  type AdminSetRolePermissionsInput,
  marketingCreateCampaignInputSchema,
  marketingUpdateCampaignStatusInputSchema,
  marketingExecuteCampaignInputSchema,
  whatsAppSaveTemplateInputSchema,
  whatsAppDeleteTemplateInputSchema,
  whatsAppQueueMessageInputSchema,
  whatsAppQueueItemActionInputSchema,
  whatsAppSendMessageInputSchema,
  developerAssistantDiscoverInputSchema,
  developerAssistantRunInputSchema,
  productCatalogSetActiveInputSchema,
  productCatalogDeleteInputSchema,
  customerCreateInputSchema,
  customerUpdateInputSchema,
  customerSetActiveInputSchema,
  customerAddPaymentInputSchema,
  customerAdjustLoyaltyInputSchema,
  categoryCreateInputSchema,
  supplierCreateInputSchema,
  barcodeConfigSaveInputSchema,
  barcodeGenerateMissingInputSchema,
  barcodeBuildLabelsInputSchema,
  salesStaffCreateInputSchema,
  type MarketingCreateCampaignInput,
  type MarketingUpdateCampaignStatusInput,
  type MarketingExecuteCampaignInput,
  type WhatsAppSaveTemplateInput,
  type WhatsAppDeleteTemplateInput,
  type WhatsAppQueueMessageInput,
  type WhatsAppQueueItemActionInput,
  type WhatsAppSendMessageInput,
  type DeveloperAssistantDiscoverInput,
  type DeveloperAssistantRunInput,
  type ProductCatalogSetActiveInput,
  type ProductCatalogDeleteInput,
  type CustomerCreateInput,
  type CustomerUpdateInput,
  type CustomerSetActiveInput,
  type CustomerAddPaymentInput,
  type CustomerAdjustLoyaltyInput,
  type CategoryCreateInput,
  type SupplierCreateInput,
  type BarcodeConfigSaveInput,
  type BarcodeGenerateMissingInput,
  type BarcodeBuildLabelsInput,
  type SalesStaffCreateInput,
} from '../../shared/types/ipc-inputs.js';

function formatZodError(error: ZodError) {
  const issue = error.issues[0];
  if (!issue) return 'المدخلات غير صالحة';
  return issue.message || 'المدخلات غير صالحة';
}

function parseWithSchema<T>(schema: ZodType<T>, input: unknown): T {
  try {
    return schema.parse(input ?? {});
  } catch (error) {
    if (error instanceof ZodError) throw new Error(formatZodError(error));
    throw error;
  }
}


export function parseSettingUpdateInput(input: unknown): SettingUpdateInput {
  return parseWithSchema(settingUpdateInputSchema, input);
}

export function parseAdminCreateUserInput(input: unknown): AdminCreateUserInput {
  return parseWithSchema(adminCreateUserInputSchema, input);
}

export function parseAdminUpdateUserInput(input: unknown): AdminUpdateUserInput {
  return parseWithSchema(adminUpdateUserInputSchema, input);
}

export function parseAdminSetUserActiveInput(input: unknown): AdminSetUserActiveInput {
  return parseWithSchema(adminSetUserActiveInputSchema, input);
}

export function parseAdminSetUserPasswordInput(input: unknown): AdminSetUserPasswordInput {
  return parseWithSchema(adminSetUserPasswordInputSchema, input);
}

export function parseAdminSetUserRolesInput(input: unknown): AdminSetUserRolesInput {
  return parseWithSchema(adminSetUserRolesInputSchema, input);
}

export function parseAdminSetRolePermissionsInput(input: unknown): AdminSetRolePermissionsInput {
  return parseWithSchema(adminSetRolePermissionsInputSchema, input);
}
export function parseTreasuryAdjustmentCreateInput(input: unknown): TreasuryAdjustmentCreateInput {
  return parseWithSchema(treasuryAdjustmentCreateInputSchema, input);
}

export function parsePartnerAdjustmentCreateInput(input: unknown): PartnerAdjustmentCreateInput {
  return parseWithSchema(partnerAdjustmentCreateInputSchema, input);
}

export function parseTransferToMainCashboxInput(input: unknown): TransferToMainCashboxInput {
  return parseWithSchema(transferToMainCashboxInputSchema, input);
}

export function parseOpenDrawerInput(input: unknown): OpenDrawerInput {
  return parseWithSchema(openDrawerInputSchema, input);
}

export function parseCloseDrawerInput(input: unknown): CloseDrawerInput {
  return parseWithSchema(closeDrawerInputSchema, input);
}

export function parseWalletTransferCreateOperationInput(input: unknown): WalletTransferCreateOperationInput {
  return parseWithSchema(walletTransferCreateOperationInputSchema, input);
}

export function parseWalletTransferCreateWalletInput(input: unknown): WalletTransferCreateWalletInput {
  return parseWithSchema(walletTransferCreateWalletInputSchema, input);
}

export function parseWalletTransferReverseInput(input: unknown): WalletTransferReverseInput {
  return parseWithSchema(walletTransferReverseInputSchema, input);
}

export function parseWalletTransferUnlockWalletInput(input: unknown): WalletTransferUnlockWalletInput {
  return parseWithSchema(walletTransferUnlockWalletInputSchema, input);
}

export function parseWalletTransferUpdateWalletInput(input: unknown): WalletTransferUpdateWalletInput {
  return parseWithSchema(walletTransferUpdateWalletInputSchema, input);
}

export function parseWalletTransferSetWalletActiveInput(input: unknown): WalletTransferSetWalletActiveInput {
  return parseWithSchema(walletTransferSetWalletActiveInputSchema, input);
}

export function parseWalletTransferDeleteWalletInput(input: unknown): WalletTransferDeleteWalletInput {
  return parseWithSchema(walletTransferDeleteWalletInputSchema, input);
}

export function parseWalletTransferBetweenWalletsInput(input: unknown): WalletTransferBetweenWalletsInput {
  return parseWithSchema(walletTransferBetweenWalletsInputSchema, input);
}

export function parseTerminalCreateInput(input: unknown): TerminalCreateInput {
  return parseWithSchema(terminalCreateInputSchema, input);
}

export function parseExpenseCategoryCreateInput(input: unknown): ExpenseCategoryCreateInput {
  return parseWithSchema(expenseCategoryCreateInputSchema, input);
}

export function parseExpenseCreateInput(input: unknown): ExpenseCreateInput {
  return parseWithSchema(expenseCreateInputSchema, input);
}


export function parseServiceMachineCreateInput(input: unknown): ServiceMachineCreateInput {
  return parseWithSchema(serviceMachineCreateInputSchema, input);
}

export function parseServiceMachineUpdateInput(input: unknown): ServiceMachineUpdateInput {
  return parseWithSchema(serviceMachineUpdateInputSchema, input);
}

export function parseServiceMachineSetActiveInput(input: unknown): ServiceMachineSetActiveInput {
  return parseWithSchema(serviceMachineSetActiveInputSchema, input);
}

export function parseServiceMachineDeleteInput(input: unknown): ServiceMachineDeleteInput {
  return parseWithSchema(serviceMachineDeleteInputSchema, input);
}

export function parseServiceMachineRechargeInput(input: unknown): ServiceMachineRechargeInput {
  return parseWithSchema(serviceMachineRechargeInputSchema, input);
}

export function parseServiceMachineSellInput(input: unknown): ServiceMachineSellInput {
  return parseWithSchema(serviceMachineSellInputSchema, input);
}

export function parseServiceMachineSettleAgentInput(input: unknown): ServiceMachineSettleAgentInput {
  return parseWithSchema(serviceMachineSettleAgentInputSchema, input);
}

export function parseServiceMachineReverseTransactionInput(input: unknown): ServiceMachineReverseTransactionInput {
  return parseWithSchema(serviceMachineReverseTransactionInputSchema, input);
}

export function parseServiceMachineReverseSettlementInput(input: unknown): ServiceMachineReverseSettlementInput {
  return parseWithSchema(serviceMachineReverseSettlementInputSchema, input);
}


export function parseProductMediaAddInput(input: unknown): ProductMediaAddInput {
  return parseWithSchema(productMediaAddInputSchema, input);
}

export function parseProductMediaUpdateMetaInput(input: unknown): ProductMediaUpdateMetaInput {
  return parseWithSchema(productMediaUpdateMetaInputSchema, input);
}

export function parseProductMediaSetPrimaryInput(input: unknown): ProductMediaSetPrimaryInput {
  return parseWithSchema(productMediaSetPrimaryInputSchema, input);
}

export function parseProductMediaDeleteInput(input: unknown): ProductMediaDeleteInput {
  return parseWithSchema(productMediaDeleteInputSchema, input);
}


export function parsePurchaseCreateInput(input: unknown): PurchaseCreateInput {
  return parseWithSchema(purchaseCreateInputSchema, input);
}

export function parsePurchaseUpdateDraftInput(input: unknown): PurchaseUpdateDraftInput {
  return parseWithSchema(purchaseUpdateDraftInputSchema, input);
}

export function parsePurchaseCancelDraftInput(input: unknown): PurchaseCancelDraftInput {
  return parseWithSchema(purchaseCancelDraftInputSchema, input);
}

export function parsePurchaseAddPaymentInput(input: unknown): PurchaseAddPaymentInput {
  return parseWithSchema(purchaseAddPaymentInputSchema, input);
}

export function parsePurchasePostInput(input: unknown): PurchasePostInput {
  return parseWithSchema(purchasePostInputSchema, input);
}

export function parseSupplierReturnCreateInput(input: unknown): SupplierReturnCreateInput {
  return parseWithSchema(supplierReturnCreateInputSchema, input);
}

export function parseStockCountCreateInput(input: unknown): StockCountCreateInput {
  return parseWithSchema(stockCountCreateInputSchema, input);
}

export function parseStockCountUpdateInput(input: unknown): StockCountUpdateInput {
  return parseWithSchema(stockCountUpdateInputSchema, input);
}

export function parseStockCountApproveInput(input: unknown): StockCountApproveInput {
  return parseWithSchema(stockCountApproveInputSchema, input);
}

export function parseStockCountRecountInput(input: unknown): StockCountRecountInput {
  return parseWithSchema(stockCountRecountInputSchema, input);
}

export function parseStockCountPostInput(input: unknown): StockCountPostInput {
  return parseWithSchema(stockCountPostInputSchema, input);
}


export function parseSaleCreateInput(input: unknown): SaleCreateInput {
  return parseWithSchema(saleCreateInputSchema, input);
}

export function parseSaleReturnCreateInput(input: unknown): SaleReturnCreateInput {
  return parseWithSchema(saleReturnCreateInputSchema, input);
}

export function parseRepairCreateInput(input: unknown): RepairCreateInput {
  return parseWithSchema(repairCreateInputSchema, input);
}

export function parseRepairChangeStatusInput(input: unknown): RepairChangeStatusInput {
  return parseWithSchema(repairChangeStatusInputSchema, input);
}

export function parseRepairAddPaymentInput(input: unknown): RepairAddPaymentInput {
  return parseWithSchema(repairAddPaymentInputSchema, input);
}


export function parseMarketingCreateCampaignInput(input: unknown): MarketingCreateCampaignInput {
  return parseWithSchema(marketingCreateCampaignInputSchema, input);
}

export function parseMarketingUpdateCampaignStatusInput(input: unknown): MarketingUpdateCampaignStatusInput {
  return parseWithSchema(marketingUpdateCampaignStatusInputSchema, input);
}

export function parseMarketingExecuteCampaignInput(input: unknown): MarketingExecuteCampaignInput {
  return parseWithSchema(marketingExecuteCampaignInputSchema, input);
}

export function parseWhatsAppSaveTemplateInput(input: unknown): WhatsAppSaveTemplateInput {
  return parseWithSchema(whatsAppSaveTemplateInputSchema, input);
}

export function parseWhatsAppDeleteTemplateInput(input: unknown): WhatsAppDeleteTemplateInput {
  return parseWithSchema(whatsAppDeleteTemplateInputSchema, input);
}

export function parseWhatsAppQueueMessageInput(input: unknown): WhatsAppQueueMessageInput {
  return parseWithSchema(whatsAppQueueMessageInputSchema, input);
}

export function parseWhatsAppQueueItemActionInput(input: unknown): WhatsAppQueueItemActionInput {
  return parseWithSchema(whatsAppQueueItemActionInputSchema, input);
}

export function parseWhatsAppSendMessageInput(input: unknown): WhatsAppSendMessageInput {
  return parseWithSchema(whatsAppSendMessageInputSchema, input);
}

export function parseDeveloperAssistantDiscoverInput(input: unknown): DeveloperAssistantDiscoverInput {
  return parseWithSchema(developerAssistantDiscoverInputSchema, input);
}

export function parseDeveloperAssistantRunInput(input: unknown): DeveloperAssistantRunInput {
  return parseWithSchema(developerAssistantRunInputSchema, input);
}

export function parseProductCatalogSetActiveInput(input: unknown): ProductCatalogSetActiveInput {
  return parseWithSchema(productCatalogSetActiveInputSchema, input);
}

export function parseProductCatalogDeleteInput(input: unknown): ProductCatalogDeleteInput {
  return parseWithSchema(productCatalogDeleteInputSchema, input);
}

export function parseCustomerCreateInput(input: unknown): CustomerCreateInput {
  return parseWithSchema(customerCreateInputSchema, input);
}

export function parseCustomerUpdateInput(input: unknown): CustomerUpdateInput {
  return parseWithSchema(customerUpdateInputSchema, input);
}

export function parseCustomerSetActiveInput(input: unknown): CustomerSetActiveInput {
  return parseWithSchema(customerSetActiveInputSchema, input);
}

export function parseCustomerAddPaymentInput(input: unknown): CustomerAddPaymentInput {
  return parseWithSchema(customerAddPaymentInputSchema, input);
}

export function parseCustomerAdjustLoyaltyInput(input: unknown): CustomerAdjustLoyaltyInput {
  return parseWithSchema(customerAdjustLoyaltyInputSchema, input);
}

export function parseCategoryCreateInput(input: unknown): CategoryCreateInput {
  return parseWithSchema(categoryCreateInputSchema, input);
}

export function parseSupplierCreateInput(input: unknown): SupplierCreateInput {
  return parseWithSchema(supplierCreateInputSchema, input);
}

export function parseBarcodeConfigSaveInput(input: unknown): BarcodeConfigSaveInput {
  return parseWithSchema(barcodeConfigSaveInputSchema, input);
}

export function parseBarcodeGenerateMissingInput(input: unknown): BarcodeGenerateMissingInput {
  return parseWithSchema(barcodeGenerateMissingInputSchema, input);
}

export function parseBarcodeBuildLabelsInput(input: unknown): BarcodeBuildLabelsInput {
  return parseWithSchema(barcodeBuildLabelsInputSchema, input);
}

export function parseSalesStaffCreateInput(input: unknown): SalesStaffCreateInput {
  return parseWithSchema(salesStaffCreateInputSchema, input);
}

export function parseAuthLoginInput(input: unknown): AuthLoginInput {
  return parseWithSchema(authLoginInputSchema, input);
}
