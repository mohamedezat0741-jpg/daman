import { Suspense, lazy, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@ui/auth/AuthContext';
import { useLocation } from 'react-router-dom';
import type { HandoffReviewContext, ProductAnalyzeDialogResult, ProductCatalogMutateInput, ProductImportAnalysis, ProductListRow, ProductMediaRow, ProductMediaVariantType } from '@shared/types/ipc';
import { HandoffReviewContextPanel } from '@ui/components/handoffs/HandoffReviewContextPanel';
import { ProductsSectionFallback } from './shared';

const ProductsToolbarSection = lazy(async () => import('./sections/ProductsToolbarSection').then((m) => ({ default: m.ProductsToolbarSection })));
const ProductMediaPanel = lazy(async () => import('./sections/ProductMediaPanel').then((m) => ({ default: m.ProductMediaPanel })));
const ProductsEditorSection = lazy(async () => import('./sections/ProductsEditorSection').then((m) => ({ default: m.ProductsEditorSection })));
const ProductsAnalysisSection = lazy(async () => import('./sections/ProductsAnalysisSection').then((m) => ({ default: m.ProductsAnalysisSection })));
const ProductsListSection = lazy(async () => import('./sections/ProductsListSection').then((m) => ({ default: m.ProductsListSection })));

type CategoryOption = { id: string; name: string };

function emptyForm(actorUserId: string): ProductCatalogMutateInput {
  return {
    sku: '',
    name: '',
    shortName: '',
    categoryId: '',
    productType: 'standard',
    unitName: 'قطعة',
    purchaseUnitName: 'قطعة',
    saleUnitName: 'قطعة',
    brandName: '',
    supplierName: '',
    priceRetail: 0,
    priceWholesale: 0,
    costPrice: 0,
    taxRate: 0,
    minStock: 0,
    reorderQty: 0,
    openingQty: 0,
    barcode: '',
    alternateBarcode: '',
    shelfCode: '',
    originCountry: '',
    unitSizeValue: undefined,
    unitSizeUnit: '',
    packageUnitsCount: 1,
    requiresExpiry: false,
    requiresBatchNo: false,
    allowPriceOverride: false,
    isFeatured: false,
    isActive: true,
    notes: '',
    actorUserId
  };
}

function buildFormFromProduct(item: ProductListRow, actorUserId: string): ProductCatalogMutateInput {
  return {
    productId: item.id,
    sku: item.sku,
    name: item.name,
    shortName: item.shortName || '',
    categoryId: item.categoryId || '',
    productType: item.productType || 'standard',
    unitName: item.unitName || 'قطعة',
    purchaseUnitName: item.purchaseUnitName || item.unitName || 'قطعة',
    saleUnitName: item.saleUnitName || item.unitName || 'قطعة',
    brandName: item.brandName || '',
    supplierName: item.supplierName || '',
    priceRetail: Number(item.price ?? 0),
    priceWholesale: Number(item.wholesalePrice ?? 0),
    costPrice: Number(item.costPrice ?? 0),
    taxRate: Number(item.taxRate ?? 0),
    minStock: Number(item.minStock ?? 0),
    reorderQty: Number(item.reorderQty ?? 0),
    openingQty: Number(item.qtyOnHand ?? 0),
    barcode: item.barcode || '',
    alternateBarcode: item.alternateBarcode || '',
    shelfCode: item.shelfCode || '',
    originCountry: item.originCountry || '',
    unitSizeValue: item.unitSizeValue == null ? undefined : Number(item.unitSizeValue),
    unitSizeUnit: item.unitSizeUnit || '',
    packageUnitsCount: Number(item.packageUnitsCount ?? 1),
    requiresExpiry: Boolean(item.requiresExpiry),
    requiresBatchNo: Boolean(item.requiresBatchNo),
    allowPriceOverride: Boolean(item.allowPriceOverride),
    isFeatured: Boolean(item.isFeatured),
    isActive: item.isActive !== 0,
    notes: item.notes || '',
    actorUserId
  };
}

export function ProductsPage() {
  const location = useLocation();
  const routeHandoffReviewContext = (location.state as { handoffReviewContext?: HandoffReviewContext } | null)?.handoffReviewContext ?? null;
  const [dismissedHandoffId, setDismissedHandoffId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<'analyze' | 'import' | 'export' | 'save' | null>(null);
  const [message, setMessage] = useState('');
  const [analysis, setAnalysis] = useState<ProductImportAnalysis | null>(null);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [pendingMediaPaths, setPendingMediaPaths] = useState<string[]>([]);
  const [uploadMeta, setUploadMeta] = useState<{ variantType: ProductMediaVariantType; variantValue: string; caption: string; marketingNote: string }>({ variantType: 'general', variantValue: '', caption: '', marketingNote: '' });
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user?.id ?? '';
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isMediaPanelOpen, setIsMediaPanelOpen] = useState(false);
  const [form, setForm] = useState<ProductCatalogMutateInput>(emptyForm(actorUserId));
  const queryClient = useQueryClient();

  const canCreateProduct = hasPermission('products', 'create');
  const canEditProduct = hasPermission('products', 'edit');

  const { data = [], isLoading } = useQuery({
    queryKey: ['products', search],
    queryFn: async () => {
      const result = await window.daman.listProducts(search);
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as ProductListRow[];
    }
  });

  const { data: productMedia = [] } = useQuery({
    queryKey: ['product-media', selectedProductId],
    queryFn: async () => {
      if (!selectedProductId) return [] as ProductMediaRow[];
      const result = await window.daman.listProductMedia(selectedProductId);
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as ProductMediaRow[];
    },
    enabled: Boolean(selectedProductId)
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['categories', 'products-editor'],
    queryFn: async () => {
      const result = await window.daman.listCategories();
      if (!result.ok) throw new Error(result.error);
      return (result.data ?? []) as CategoryOption[];
    }
  });

  const totals = useMemo(() => ({
    count: data.length,
    qty: data.reduce((sum, item) => sum + Number(item.qtyOnHand ?? 0), 0),
    retailValue: data.reduce((sum, item) => sum + Number(item.qtyOnHand ?? 0) * Number(item.price ?? 0), 0)
  }), [data]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['products'] });
    await queryClient.invalidateQueries({ queryKey: ['categories', 'products-editor'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.createProductCatalog({ ...form, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async () => {
      setMessage('تم إنشاء المنتج بنجاح');
      setIsEditorOpen(false);
      setForm(emptyForm(actorUserId));
      await refresh();
    },
    onError: (error) => setMessage((error as Error).message)
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.updateProductCatalog({ ...form, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async () => {
      setMessage('تم تحديث المنتج بنجاح');
      setIsEditorOpen(false);
      setForm(emptyForm(actorUserId));
      await refresh();
    },
    onError: (error) => setMessage((error as Error).message)
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (input: { productId: string; isActive: boolean }) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.setProductCatalogActive({ ...input, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async (_data, variables) => {
      setMessage(variables.isActive ? 'تم تفعيل المنتج' : 'تمت أرشفة المنتج');
      await refresh();
    },
    onError: (error) => setMessage((error as Error).message)
  });

  const deleteMutation = useMutation({
    mutationFn: async (productId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.deleteProductCatalog({ productId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async () => {
      setMessage('تم حذف المنتج');
      setIsEditorOpen(false);
      setForm(emptyForm(actorUserId));
      await refresh();
    },
    onError: (error) => setMessage((error as Error).message)
  });

  const handleAnalyze = async () => {
    setBusy('analyze');
    setMessage('');
    const result = await window.daman.analyzeProductsImportFromDialog();
    setBusy(null);
    if (!result.ok) {
      setAnalysis(null);
      setMessage(result.error || 'فشل فحص ملفات الاستيراد');
      return;
    }
    if (result.data?.canceled) return;
    const payload = result.data as ProductAnalyzeDialogResult | undefined;
    if (!payload || 'canceled' in payload) return;
    setAnalysis(payload as ProductImportAnalysis);
    setMessage(result.data?.readyToImport ? `الفحص اكتمل: ${result.data.totals.validRows} صف صالح وجاهز للاستيراد.` : 'الفحص اكتمل لكن توجد صفوف شاذة أو تعارضات يجب إصلاحها قبل الاستيراد.');
  };

  const handleImport = async () => {
    setBusy('import');
    setMessage('');
    if (!actorUserId) {
      setBusy(null);
      setMessage('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      return;
    }
    const result = await window.daman.importProductsFromDialog(actorUserId);
    setBusy(null);
    if (!result.ok) {
      setMessage(result.error || 'فشل استيراد المنتجات');
      return;
    }
    if (result.data?.canceled) return;
    setAnalysis(null);
    setMessage(`تمت معالجة ${result.data.rows} صف، إنشاء ${result.data.created} وتحديث ${result.data.updated} وتعديل ${result.data.inventoryAdjusted} رصيد.`);
    await refresh();
  };

  const handleExport = async () => {
    setBusy('export');
    setMessage('');
    if (!actorUserId) {
      setBusy(null);
      setMessage('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      return;
    }
    const result = await window.daman.exportInventoryReport(actorUserId);
    setBusy(null);
    if (!result.ok) {
      setMessage(result.error || 'فشل تصدير الجرد');
      return;
    }
    if (result.data?.canceled) return;
    setMessage(`تم تصدير ملف الجرد إلى: ${result.data.filePath}`);
  };

  const pickMedia = async () => {
    const result = await window.daman.pickProductMedia();
    if (!result.ok || result.data?.canceled) return;
    const files = Array.isArray(result.data?.files) ? (result.data.files.filter((item: unknown) => typeof item === 'string' && item.trim()) as string[]) : [];
    if (!files.length) return;
    setPendingMediaPaths((current) => Array.from(new Set([...current, ...files])));
  };

  const saveMedia = async () => {
    if (!selectedProductId || !pendingMediaPaths.length) return;
    setBusy('save');
    setMessage('');
    const result = await window.daman.addProductMedia({ productId: selectedProductId, assetPaths: pendingMediaPaths, actorUserId, ...uploadMeta });
    setBusy(null);
    if (!result.ok) {
      setMessage(result.error || 'تعذر حفظ الوسائط');
      return;
    }
    setPendingMediaPaths([]);
    setUploadMeta({ variantType: 'general', variantValue: '', caption: '', marketingNote: '' });
    setMessage(`تم حفظ ${result.data?.insertedCount ?? pendingMediaPaths.length} وسيط للمنتج`);
    await queryClient.invalidateQueries({ queryKey: ['products'] });
    await queryClient.invalidateQueries({ queryKey: ['product-media', selectedProductId] });
  };

  const setPrimaryMedia = async (mediaId: string) => {
    const result = await window.daman.setPrimaryProductMedia({ productId: selectedProductId, mediaId, actorUserId });
    if (!result.ok) {
      setMessage(result.error || 'تعذر تعيين الوسيط كرئيسي');
      return;
    }
    setMessage('تم تحديث الوسيط الرئيسي');
    await queryClient.invalidateQueries({ queryKey: ['products'] });
    await queryClient.invalidateQueries({ queryKey: ['product-media', selectedProductId] });
  };


  const updateMediaMeta = async (mediaId: string, meta: { variantType: ProductMediaVariantType; variantValue: string; caption: string; marketingNote: string }) => {
    const result = await window.daman.updateProductMediaMeta({ productId: selectedProductId, mediaId, actorUserId, ...meta });
    if (!result.ok) {
      setMessage(result.error || 'تعذر تحديث بيانات الوسيط');
      return;
    }
    setMessage('تم تحديث ربط الوسيط وبياناته التسويقية');
    await queryClient.invalidateQueries({ queryKey: ['product-media', selectedProductId] });
  };

  const deleteMedia = async (mediaId: string) => {
    const result = await window.daman.deleteProductMedia({ productId: selectedProductId, mediaId, actorUserId });
    if (!result.ok) {
      setMessage(result.error || 'تعذر حذف الوسيط');
      return;
    }
    setMessage('تم حذف الوسيط');
    await queryClient.invalidateQueries({ queryKey: ['products'] });
    await queryClient.invalidateQueries({ queryKey: ['product-media', selectedProductId] });
  };

  const removePendingMedia = (assetPath: string) => setPendingMediaPaths((current) => current.filter((item) => item !== assetPath));

  const openCreateEditor = () => {
    setEditorMode('create');
    setForm(emptyForm(actorUserId));
    setIsEditorOpen(true);
  };

  const openEditEditor = (item: ProductListRow) => {
    setEditorMode('edit');
    setForm(buildFormFromProduct(item, actorUserId));
    setIsEditorOpen(true);
  };

  const handleSaveEditor = () => {
    if (editorMode === 'create') createMutation.mutate(); else updateMutation.mutate();
  };

  const handleToggleActive = (item: ProductListRow) => toggleActiveMutation.mutate({ productId: item.id, isActive: !Boolean(item.isActive) });
  const handleDelete = (item: ProductListRow) => deleteMutation.mutate(item.id);
  const productReviewContext =
    routeHandoffReviewContext &&
    (routeHandoffReviewContext.targetModule === 'products' || routeHandoffReviewContext.targetModule === 'inventory') &&
    routeHandoffReviewContext.handoffId !== dismissedHandoffId
      ? routeHandoffReviewContext
      : null;

  return (
    <div className="space-y-6">
      {productReviewContext ? (
        <HandoffReviewContextPanel
          handoffReviewContext={productReviewContext}
          onDismiss={() => setDismissedHandoffId(productReviewContext.handoffId)}
        />
      ) : null}
      <Suspense fallback={<ProductsSectionFallback>جاري تحميل القسم...</ProductsSectionFallback>}>
        <ProductsToolbarSection
          count={totals.count}
          qty={totals.qty}
          retailValue={totals.retailValue}
          search={search}
          busy={busy}
          message={message}
          canCreateProduct={canCreateProduct}
          onSearchChange={setSearch}
          onAnalyze={handleAnalyze}
          onImport={handleImport}
          onExport={handleExport}
          onOpenCreateProduct={openCreateEditor}
        />
      </Suspense>

      <Suspense fallback={<ProductsSectionFallback>جاري تحميل القسم...</ProductsSectionFallback>}>
        <ProductMediaPanel
          products={data}
          selectedProductId={selectedProductId}
          pendingMediaPaths={pendingMediaPaths}
          productMedia={productMedia}
          busy={busy}
          canEditProduct={canEditProduct}
          uploadMeta={uploadMeta}
          isOpen={isMediaPanelOpen}
          onToggleOpen={() => setIsMediaPanelOpen((value) => !value)}
          onUploadMetaChange={(key, value) => setUploadMeta((current) => ({ ...current, [key]: value }))}
          onSelectedProductIdChange={(value) => { setSelectedProductId(value); setPendingMediaPaths([]); }}
          onPickMedia={pickMedia}
          onSaveMedia={saveMedia}
          onRemovePendingMedia={removePendingMedia}
          onSetPrimaryMedia={setPrimaryMedia}
          onDeleteMedia={deleteMedia}
          onUpdateMediaMeta={updateMediaMeta}
        />
      </Suspense>

      {isEditorOpen ? (
        <Suspense fallback={<ProductsSectionFallback>جاري تحميل القسم...</ProductsSectionFallback>}>
          <ProductsEditorSection
            mode={editorMode}
            form={form}
            categories={categories}
            busy={createMutation.isPending || updateMutation.isPending}
            onChange={(key, value) => setForm((current) => ({ ...current, [key]: value }))}
            onSave={handleSaveEditor}
            onCancel={() => { setIsEditorOpen(false); setForm(emptyForm(actorUserId)); }}
          />
        </Suspense>
      ) : null}

      {analysis ? (
        <Suspense fallback={<ProductsSectionFallback>جاري تحميل القسم...</ProductsSectionFallback>}>
          <ProductsAnalysisSection analysis={analysis} />
        </Suspense>
      ) : null}

      <Suspense fallback={<ProductsSectionFallback>جاري تحميل القسم...</ProductsSectionFallback>}>
        <ProductsListSection
          items={data}
          isLoading={isLoading}
          canEdit={canEditProduct}
          onEdit={openEditEditor}
          onToggleActive={handleToggleActive}
          onDelete={handleDelete}
        />
      </Suspense>
    </div>
  );
}
