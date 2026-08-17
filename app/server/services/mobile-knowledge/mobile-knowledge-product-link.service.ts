// Mobile Knowledge Intelligence Center — product ↔ profile LINK service (Phase MKI-6B).
// Backend only. Preview is read-only; create/remove require an explicit confirm===true and run in a transaction;
// listings are read-only. It writes ONLY product_mobile_profile_links (via the repository) — never products,
// stock, price, POS, sales, or the customer ledger. No import/search side effects, no UI/IPC, no network.

import { MobileKnowledgeProductLinkRepository, type CreateLinkInput, type LinkRow, type ProductSummary, type ProfileSummary } from './mobile-knowledge-product-link.repository.js';

const CONDITIONS = new Set(['new', 'used', 'open_box', 'refurbished']);

export interface PreviewResult {
  canCreate: boolean;
  reason: string;
  product: ProductSummary | null;
  profile: ProfileSummary | null;
  duplicate: LinkRow | null;
}

export class MobileKnowledgeProductLinkService {
  constructor(private readonly repo: MobileKnowledgeProductLinkRepository = new MobileKnowledgeProductLinkRepository()) {}

  private normalize(input: CreateLinkInput) {
    return {
      productId: String(input.productId ?? '').trim(),
      mobileProfileId: String(input.mobileProfileId ?? '').trim(),
      variantRam: input.variantRam?.trim() || null,
      variantStorage: input.variantStorage?.trim() || null,
      color: input.color?.trim() || null,
      conditionType: (CONDITIONS.has(String(input.conditionType)) ? input.conditionType : 'new') as 'new' | 'used' | 'open_box' | 'refurbished',
      imeiRequired: Boolean(input.imeiRequired),
      warrantyType: input.warrantyType?.trim() || null,
      warrantyMonths: input.warrantyMonths == null ? null : Number(input.warrantyMonths),
      notes: input.notes?.trim() || null,
    };
  }

  // READ-ONLY. Validates both sides exist and reports whether a link can be created (and any existing duplicate).
  previewProductProfileLink(input: CreateLinkInput): PreviewResult {
    const n = this.normalize(input);
    if (!n.productId || !n.mobileProfileId) return { canCreate: false, reason: 'productId and mobileProfileId are required', product: null, profile: null, duplicate: null };
    const product = this.repo.getProductSummary(n.productId);
    const profile = this.repo.getProfileSummary(n.mobileProfileId);
    if (!product) return { canCreate: false, reason: 'product_not_found', product: null, profile, duplicate: null };
    if (!profile) return { canCreate: false, reason: 'profile_not_found', product, profile: null, duplicate: null };
    const duplicate = this.repo.findExistingLink(n.productId, n.mobileProfileId, n.variantRam, n.variantStorage, n.color);
    return { canCreate: !duplicate, reason: duplicate ? 'link_already_exists' : 'ok', product, profile, duplicate };
  }

  // The ONLY create path. Requires confirm===true. Validates, rejects duplicates, inserts one link in a tx.
  createProductProfileLink(input: CreateLinkInput & { confirm: boolean }): LinkRow {
    if (input.confirm !== true) throw new Error('createProductProfileLink requires an explicit confirm=true');
    const n = this.normalize(input);
    if (!n.productId || !n.mobileProfileId) throw new Error('productId and mobileProfileId are required');
    if (n.warrantyMonths != null && (!Number.isFinite(n.warrantyMonths) || n.warrantyMonths < 0)) throw new Error('invalid warrantyMonths');
    return this.repo.runInTransaction<LinkRow>(() => {
      if (!this.repo.productExists(n.productId)) throw new Error('product_not_found');
      if (!this.repo.profileExists(n.mobileProfileId)) throw new Error('profile_not_found');
      if (this.repo.findExistingLink(n.productId, n.mobileProfileId, n.variantRam, n.variantStorage, n.color)) throw new Error('link_already_exists');
      return this.repo.insertLink(n);
    });
  }

  // Requires confirm===true. Removes exactly one link by id; never deletes the product or the profile.
  removeProductProfileLink(input: { linkId: string; confirm: boolean }): { removed: number; linkId: string } {
    if (input.confirm !== true) throw new Error('removeProductProfileLink requires an explicit confirm=true');
    const linkId = String(input.linkId ?? '').trim();
    if (!linkId) throw new Error('linkId is required');
    const removed = this.repo.runInTransaction<number>(() => this.repo.deleteLinkById(linkId));
    return { removed, linkId };
  }

  // Read-only listings (no stock/price fields).
  listProductProfileLinks(input: { productId: string }) {
    const productId = String(input.productId ?? '').trim();
    return { links: productId ? this.repo.listByProduct(productId) : [] };
  }
  listProfileLinkedProducts(input: { mobileProfileId: string }) {
    const mobileProfileId = String(input.mobileProfileId ?? '').trim();
    return { products: mobileProfileId ? this.repo.listByProfile(mobileProfileId) : [] };
  }
}
