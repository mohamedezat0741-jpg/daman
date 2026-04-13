import { InventoryRepository } from '../repositories/inventory.repository.js';
import { BusinessRulesService } from './business-rules.service.js';

export class InventoryService {
  constructor(
    private readonly repo = new InventoryRepository(),
    private readonly businessRulesService = new BusinessRulesService()
  ) {}

  reserveAndIssueForSale(input: {
    warehouseId: string;
    productId: string;
    qty: number;
    saleId: string;
    userId: string;
    createdAt: string;
  }) {
    if (!this.businessRulesService.shouldAllowNegativeStock()) this.repo.ensureAvailable(input.productId, input.warehouseId, input.qty);
    this.repo.moveOut({
      warehouseId: input.warehouseId,
      productId: input.productId,
      qty: input.qty,
      refType: 'sale',
      refId: input.saleId,
      userId: input.userId,
      createdAt: input.createdAt
    });
  }
}
