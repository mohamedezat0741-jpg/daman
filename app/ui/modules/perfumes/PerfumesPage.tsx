import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@ui/auth/AuthContext';
import type { PerfumeAutoRecommendationResult, PerfumeFormulaSaveResult, PerfumeMaterialType, PerfumeOverview, PerfumePackagingComponentType, PerfumeProductionReconciliationResult, PerfumeProductionResult, PerfumeProductionRow, PerfumeRawMaterialBulkImportResult, PerfumeRawMaterialImportAnalysis, PerfumeSupplyLineType } from '@shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, formatMoney } from '../common/ModuleShell';
import { ensureOk, PerfumeSectionFallback, perfumeTabs, type PerfumeTabKey } from './shared';

const ListSection = lazy(async () => import('./sections/ListSection').then((m) => ({ default: m.ListSection })));
const FormulaSection = lazy(async () => import('./sections/FormulaSection').then((m) => ({ default: m.FormulaSection })));
const ProductionSection = lazy(async () => import('./sections/ProductionSection').then((m) => ({ default: m.ProductionSection })));
const RawMaterialsSection = lazy(async () => import('./sections/RawMaterialsSection').then((m) => ({ default: m.RawMaterialsSection })));
const PurchasesSection = lazy(async () => import('./sections/PurchasesSection').then((m) => ({ default: m.PurchasesSection })));
const StockSection = lazy(async () => import('./sections/StockSection').then((m) => ({ default: m.StockSection })));
const PackagingSection = lazy(async () => import('./sections/PackagingSection').then((m) => ({ default: m.PackagingSection })));
const LabelsSection = lazy(async () => import('./sections/LabelsSection').then((m) => ({ default: m.LabelsSection })));
const ReportsSection = lazy(async () => import('./sections/ReportsSection').then((m) => ({ default: m.ReportsSection })));

export function PerfumesPage() {
  const queryClient = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user?.id ?? '';
  const [tab, setTab] = useState<PerfumeTabKey>('list');

  const canViewPerfumes = hasPermission('perfumes', 'view');
  const canManageCatalog = hasPermission('perfumes', 'manage_catalog');
  const canManageFormula = hasPermission('perfumes', 'manage_formula');
  const canManageRawMaterials = hasPermission('perfumes', 'manage_raw_materials');
  const canManagePackaging = hasPermission('perfumes', 'manage_packaging');
  const canManagePurchases = hasPermission('perfumes', 'manage_purchases');
  const canManageProduction = hasPermission('perfumes', 'manage_production');
  const canReconcileProduction = hasPermission('perfumes', 'reconcile_production');
  const canPrintLabels = hasPermission('perfumes', 'print_labels');
  const canViewReports = hasPermission('perfumes', 'view_reports');
  const canExportReports = hasPermission('perfumes', 'export_reports');
  const canManageRecommendations = hasPermission('perfumes', 'manage_recommendations');
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [editingBrandId, setEditingBrandId] = useState('');
  const [brandCode, setBrandCode] = useState('');
  const [brandName, setBrandName] = useState('');
  const [brandOriginCountry, setBrandOriginCountry] = useState('');
  const [brandNotes, setBrandNotes] = useState('');
  const [brandIsActive, setBrandIsActive] = useState(true);

  const [editingPerfumeId, setEditingPerfumeId] = useState('');
  const [perfumeCode, setPerfumeCode] = useState('');
  const [perfumeName, setPerfumeName] = useState('');
  const [perfumeBrandId, setPerfumeBrandId] = useState('');
  const [perfumeCategory, setPerfumeCategory] = useState('رجالي');
  const [perfumeFragranceFamily, setPerfumeFragranceFamily] = useState('');
  const [perfumeConcentrationType, setPerfumeConcentrationType] = useState('EDP');
  const [perfumeGenderTarget, setPerfumeGenderTarget] = useState('يونيسكس');
  const [perfumeLaunchYear, setPerfumeLaunchYear] = useState('');
  const [perfumeNotes, setPerfumeNotes] = useState('');
  const [perfumeIsActive, setPerfumeIsActive] = useState(true);

  const [sizePerfumeId, setSizePerfumeId] = useState('');
  const [editingSizeId, setEditingSizeId] = useState('');
  const [sizeMl, setSizeMl] = useState('50');
  const [sizeBarcode, setSizeBarcode] = useState('');
  const [sizePrice, setSizePrice] = useState('650');
  const [sizeBottleCost, setSizeBottleCost] = useState('0');
  const [sizeSprayerCost, setSizeSprayerCost] = useState('0');
  const [sizeCapCost, setSizeCapCost] = useState('0');
  const [sizeBoxCost, setSizeBoxCost] = useState('0');
  const [sizeLabelCost, setSizeLabelCost] = useState('0');

  const [editingPackagingBatchId, setEditingPackagingBatchId] = useState('');
  const [packagingSizeId, setPackagingSizeId] = useState('');
  const [packagingComponentType, setPackagingComponentType] = useState<PerfumePackagingComponentType>('bottle');
  const [packagingSupplierName, setPackagingSupplierName] = useState('');
  const [packagingBatchNo, setPackagingBatchNo] = useState('');
  const [packagingPurchaseDate, setPackagingPurchaseDate] = useState('');
  const [packagingUnitCost, setPackagingUnitCost] = useState('0');
  const [packagingPurchasedUnits, setPackagingPurchasedUnits] = useState('0');
  const [packagingRemainingUnits, setPackagingRemainingUnits] = useState('0');
  const [packagingNotes, setPackagingNotes] = useState('');
  const [packagingIsActive, setPackagingIsActive] = useState(true);
  const [packagingIsDefault, setPackagingIsDefault] = useState(true);

  const [editingRawId, setEditingRawId] = useState('');
  const [rawName, setRawName] = useState('');
  const [rawInternalCode, setRawInternalCode] = useState('');
  const [rawSupplierName, setRawSupplierName] = useState('');
  const [rawOriginCountry, setRawOriginCountry] = useState('');
  const [rawBatchNo, setRawBatchNo] = useState('');
  const [rawType, setRawType] = useState<'oil' | 'alcohol' | 'fixative' | 'other'>('oil');
  const [rawCost, setRawCost] = useState('0');
  const [rawStock, setRawStock] = useState('0');
  const [rawMinStock, setRawMinStock] = useState('0');
  const [rawBulkText, setRawBulkText] = useState('');
  const [rawBulkDefaultType, setRawBulkDefaultType] = useState<PerfumeMaterialType>('oil');
  const [rawImportAnalysis, setRawImportAnalysis] = useState<PerfumeRawMaterialImportAnalysis | null>(null);

  const [selectedSupplyDocumentId, setSelectedSupplyDocumentId] = useState('');
  const [supplySupplierName, setSupplySupplierName] = useState('');
  const [supplyPurchaseDate, setSupplyPurchaseDate] = useState('');
  const [supplyNotes, setSupplyNotes] = useState('');
  const [supplyLineType, setSupplyLineType] = useState<PerfumeSupplyLineType>('raw_material');
  const [supplyExistingMaterialId, setSupplyExistingMaterialId] = useState('');
  const [supplyRawName, setSupplyRawName] = useState('');
  const [supplyRawMaterialType, setSupplyRawMaterialType] = useState<PerfumeMaterialType>('oil');
  const [supplyRawInternalCode, setSupplyRawInternalCode] = useState('');
  const [supplyRawOriginCountry, setSupplyRawOriginCountry] = useState('');
  const [supplyRawBatchNo, setSupplyRawBatchNo] = useState('');
  const [supplyRawCostPerMl, setSupplyRawCostPerMl] = useState('0');
  const [supplyRawQuantityMl, setSupplyRawQuantityMl] = useState('0');
  const [supplyRawMinStockMl, setSupplyRawMinStockMl] = useState('0');
  const [supplySizeId, setSupplySizeId] = useState('');
  const [supplyComponentType, setSupplyComponentType] = useState<PerfumePackagingComponentType>('bottle');
  const [supplyPackagingUnitCost, setSupplyPackagingUnitCost] = useState('0');
  const [supplyPackagingQuantityUnits, setSupplyPackagingQuantityUnits] = useState('0');
  const [supplyMakeDefault, setSupplyMakeDefault] = useState(true);
  const [supplyLineNotes, setSupplyLineNotes] = useState('');

  const [formulaPerfumeId, setFormulaPerfumeId] = useState('');
  const [formulaOilId, setFormulaOilId] = useState('');
  const [formulaAlcoholId, setFormulaAlcoholId] = useState('');
  const [formulaFixativeId, setFormulaFixativeId] = useState('');
  const [formulaOilPct, setFormulaOilPct] = useState('40');
  const [formulaAlcoholPct, setFormulaAlcoholPct] = useState('30');
  const [formulaFixativePct, setFormulaFixativePct] = useState('30');

  const [productionPerfumeId, setProductionPerfumeId] = useState('');
  const [productionSizeId, setProductionSizeId] = useState('');
  const [productionQty, setProductionQty] = useState('10');
  const [productionLossPercent, setProductionLossPercent] = useState('0');
  const [productionNotes, setProductionNotes] = useState('');
  const [reconciliationBatchId, setReconciliationBatchId] = useState('');
  const [reconciliationActualQty, setReconciliationActualQty] = useState('0');
  const [reconciliationActualLossMl, setReconciliationActualLossMl] = useState('0');
  const [reconciliationNotes, setReconciliationNotes] = useState('');

  const [recSourceId, setRecSourceId] = useState('');
  const [recTargetId, setRecTargetId] = useState('');
  const [recReason, setRecReason] = useState('يناسب نفس الذوق');
  const [recScore, setRecScore] = useState('0.9');

  const { data, isLoading } = useQuery({
    queryKey: ['perfumes-overview-v4'],
    queryFn: async () => ensureOk<PerfumeOverview>(window.daman.getPerfumeOverview()),
    enabled: canViewPerfumes
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['perfumes-overview-v4'] });
    await queryClient.invalidateQueries({ queryKey: ['products', ''] });
  };

  const resetBrandForm = () => {
    setEditingBrandId('');
    setBrandCode('');
    setBrandName('');
    setBrandOriginCountry('');
    setBrandNotes('');
    setBrandIsActive(true);
  };

  const resetPerfumeForm = () => {
    setEditingPerfumeId('');
    setPerfumeCode('');
    setPerfumeName('');
    setPerfumeBrandId('');
    setPerfumeCategory('رجالي');
    setPerfumeFragranceFamily('');
    setPerfumeConcentrationType('EDP');
    setPerfumeGenderTarget('يونيسكس');
    setPerfumeLaunchYear('');
    setPerfumeNotes('');
    setPerfumeIsActive(true);
  };

  const resetSizeForm = () => {
    setEditingSizeId('');
    setSizePerfumeId('');
    setSizeMl('50');
    setSizeBarcode('');
    setSizePrice('650');
    setSizeBottleCost('0');
    setSizeSprayerCost('0');
    setSizeCapCost('0');
    setSizeBoxCost('0');
    setSizeLabelCost('0');
  };

  const resetPackagingBatchForm = () => {
    setEditingPackagingBatchId('');
    setPackagingSizeId('');
    setPackagingComponentType('bottle');
    setPackagingSupplierName('');
    setPackagingBatchNo('');
    setPackagingPurchaseDate('');
    setPackagingUnitCost('0');
    setPackagingPurchasedUnits('0');
    setPackagingRemainingUnits('0');
    setPackagingNotes('');
    setPackagingIsActive(true);
    setPackagingIsDefault(true);
  };

  const resetRawForm = () => {
    setEditingRawId('');
    setRawName('');
    setRawInternalCode('');
    setRawSupplierName('');
    setRawOriginCountry('');
    setRawBatchNo('');
    setRawType('oil');
    setRawCost('0');
    setRawStock('0');
    setRawMinStock('0');
  };

  const resetSupplyDocumentForm = () => {
    setSupplySupplierName('');
    setSupplyPurchaseDate('');
    setSupplyNotes('');
  };

  const resetSupplyLineForm = () => {
    setSupplyLineType('raw_material');
    setSupplyExistingMaterialId('');
    setSupplyRawName('');
    setSupplyRawMaterialType('oil');
    setSupplyRawInternalCode('');
    setSupplyRawOriginCountry('');
    setSupplyRawBatchNo('');
    setSupplyRawCostPerMl('0');
    setSupplyRawQuantityMl('0');
    setSupplyRawMinStockMl('0');
    setSupplySizeId('');
    setSupplyComponentType('bottle');
    setSupplyPackagingUnitCost('0');
    setSupplyPackagingQuantityUnits('0');
    setSupplyMakeDefault(true);
    setSupplyLineNotes('');
  };

  const brands = data?.brands ?? [];
  const perfumes = data?.perfumes ?? [];
  const sizes = data?.sizes ?? [];
  const materials = data?.rawMaterials ?? [];
  const packagingBatches = data?.packagingBatches ?? [];
  const productions = data?.productions ?? [];
  const supplyDocuments = data?.supplyDocuments ?? [];
  const supplyDocumentLines = data?.supplyDocumentLines ?? [];
  const reports = data?.reports;


  const availableTabs = useMemo(() => perfumeTabs.filter(([key]) => {
    if (!canViewPerfumes) return false;
    if (key === 'list' || key === 'stock') return true;
    if (key === 'labels') return canPrintLabels;
    if (key === 'reports') return canViewReports;
    if (key === 'formula') return canManageFormula;
    if (key === 'raw') return canManageRawMaterials;
    if (key === 'packaging') return canManagePackaging;
    if (key === 'purchases') return canManagePurchases;
    if (key === 'production') return canManageProduction || canReconcileProduction;
    return true;
  }), [canManageFormula, canManagePackaging, canManageProduction, canManagePurchases, canManageRawMaterials, canPrintLabels, canReconcileProduction, canViewPerfumes, canViewReports]);

  useEffect(() => {
    if (!availableTabs.some(([key]) => key === tab)) {
      setTab((availableTabs[0]?.[0] ?? 'list') as PerfumeTabKey);
    }
  }, [availableTabs, tab]);

  const selectedPerfumeSizes = useMemo(() => sizes.filter((item) => item.perfumeId === productionPerfumeId), [sizes, productionPerfumeId]);
  const selectedProductionSize = useMemo(() => sizes.find((item) => item.id === productionSizeId), [sizes, productionSizeId]);
  const selectedSupplyDocumentLines = useMemo(() => supplyDocumentLines.filter((item) => item.documentId === selectedSupplyDocumentId), [supplyDocumentLines, selectedSupplyDocumentId]);

  const formulaPreview = useMemo(() => {
    const oil = Number(formulaOilPct || 0);
    const alcohol = Number(formulaAlcoholPct || 0);
    const fixative = Number(formulaFixativePct || 0);
    return oil + alcohol + fixative;
  }, [formulaOilPct, formulaAlcoholPct, formulaFixativePct]);

  const saveBrand = useMutation({
    mutationFn: async () => editingBrandId
      ? ensureOk(window.daman.updatePerfumeBrand({ brandId: editingBrandId, code: brandCode, name: brandName, originCountry: brandOriginCountry, notes: brandNotes, isActive: brandIsActive, actorUserId }))
      : ensureOk(window.daman.createPerfumeBrand({ code: brandCode, name: brandName, originCountry: brandOriginCountry, notes: brandNotes, isActive: brandIsActive, actorUserId })),
    onSuccess: async () => {
      resetBrandForm();
      setStatus({ tone: 'success', text: editingBrandId ? 'تم تحديث البراند' : 'تم إنشاء البراند' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const savePerfume = useMutation({
    mutationFn: async () => editingPerfumeId
      ? ensureOk(window.daman.updatePerfumeItem({ perfumeId: editingPerfumeId, code: perfumeCode, name: perfumeName, brandId: perfumeBrandId || null, category: perfumeCategory, fragranceFamily: perfumeFragranceFamily, concentrationType: perfumeConcentrationType, genderTarget: perfumeGenderTarget, launchYear: perfumeLaunchYear ? Number(perfumeLaunchYear) : null, notes: perfumeNotes, isActive: perfumeIsActive, actorUserId }))
      : ensureOk(window.daman.createPerfumeItem({ code: perfumeCode, name: perfumeName, brandId: perfumeBrandId || null, category: perfumeCategory, fragranceFamily: perfumeFragranceFamily, concentrationType: perfumeConcentrationType, genderTarget: perfumeGenderTarget, launchYear: perfumeLaunchYear ? Number(perfumeLaunchYear) : null, notes: perfumeNotes, isActive: perfumeIsActive, actorUserId })),
    onSuccess: async () => {
      resetPerfumeForm();
      setStatus({ tone: 'success', text: editingPerfumeId ? 'تم تحديث العطر' : 'تم إنشاء العطر' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deletePerfume = useMutation({
    mutationFn: async (perfumeId: string) => ensureOk(window.daman.deletePerfumeItem({ perfumeId, actorUserId })),
    onSuccess: async () => {
      resetPerfumeForm();
      setStatus({ tone: 'success', text: 'تم حذف العطر' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });


  const togglePerfumeActive = useMutation({
    mutationFn: async ({ perfumeId, isActive }: { perfumeId: string; isActive: boolean }) => ensureOk(window.daman.setPerfumeItemActive({ perfumeId, isActive, actorUserId })),
    onSuccess: async (_result, variables) => {
      resetPerfumeForm();
      setStatus({ tone: 'success', text: variables.isActive ? 'تم تفعيل العطر' : 'تمت أرشفة العطر' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const saveSize = useMutation({
    mutationFn: async () => editingSizeId
      ? ensureOk(window.daman.updatePerfumeSize({
        sizeId: editingSizeId,
        sizeMl: Number(sizeMl),
        barcode: sizeBarcode,
        price: Number(sizePrice),
        bottleCost: Number(sizeBottleCost),
        sprayerCost: Number(sizeSprayerCost),
        capCost: Number(sizeCapCost),
        boxCost: Number(sizeBoxCost),
        labelCost: Number(sizeLabelCost),
        actorUserId
      }))
      : ensureOk(window.daman.createPerfumeSize({
        perfumeId: sizePerfumeId,
        sizeMl: Number(sizeMl),
        barcode: sizeBarcode,
        price: Number(sizePrice),
        bottleCost: Number(sizeBottleCost),
        sprayerCost: Number(sizeSprayerCost),
        capCost: Number(sizeCapCost),
        boxCost: Number(sizeBoxCost),
        labelCost: Number(sizeLabelCost),
        actorUserId,
        warehouseId: 'wh-main'
      })),
    onSuccess: async () => {
      resetSizeForm();
      setStatus({ tone: 'success', text: editingSizeId ? 'تم تحديث الحجم' : 'تم إنشاء الحجم وربطه كمخزون جاهز للبيع' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deleteSize = useMutation({
    mutationFn: async (sizeId: string) => ensureOk(window.daman.deletePerfumeSize({ sizeId, actorUserId })),
    onSuccess: async () => {
      resetSizeForm();
      setStatus({ tone: 'success', text: 'تم حذف الحجم' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const savePackagingBatch = useMutation({
    mutationFn: async () => editingPackagingBatchId
      ? ensureOk(window.daman.updatePerfumePackagingBatch({ batchId: editingPackagingBatchId, sizeId: packagingSizeId, componentType: packagingComponentType, supplierName: packagingSupplierName || null, batchNo: packagingBatchNo || null, purchaseDate: packagingPurchaseDate || null, unitCost: Number(packagingUnitCost), purchasedUnits: Number(packagingPurchasedUnits), remainingUnits: Number(packagingRemainingUnits), notes: packagingNotes || null, isActive: packagingIsActive, isDefault: packagingIsDefault, actorUserId }))
      : ensureOk(window.daman.createPerfumePackagingBatch({ sizeId: packagingSizeId, componentType: packagingComponentType, supplierName: packagingSupplierName || null, batchNo: packagingBatchNo || null, purchaseDate: packagingPurchaseDate || null, unitCost: Number(packagingUnitCost), purchasedUnits: Number(packagingPurchasedUnits), remainingUnits: packagingRemainingUnits === '' ? null : Number(packagingRemainingUnits), notes: packagingNotes || null, isActive: packagingIsActive, isDefault: packagingIsDefault, actorUserId })),
    onSuccess: async () => {
      resetPackagingBatchForm();
      setStatus({ tone: 'success', text: editingPackagingBatchId ? 'تم تحديث دفعة التغليف' : 'تمت إضافة دفعة تغليف' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deletePackagingBatch = useMutation({
    mutationFn: async (batchId: string) => ensureOk(window.daman.deletePerfumePackagingBatch({ batchId, actorUserId })),
    onSuccess: async () => {
      resetPackagingBatchForm();
      setStatus({ tone: 'success', text: 'تم حذف دفعة التغليف' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const createSupplyDocument = useMutation({
    mutationFn: async () => ensureOk(window.daman.createPerfumeSupplyDocument({ supplierName: supplySupplierName || null, purchaseDate: supplyPurchaseDate || null, notes: supplyNotes || null, actorUserId })),
    onSuccess: async (result: { id: string }) => {
      resetSupplyDocumentForm();
      setSelectedSupplyDocumentId(result.id);
      setStatus({ tone: 'success', text: 'تم إنشاء مستند شراء جديد' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const addSupplyDocumentLine = useMutation({
    mutationFn: async () => ensureOk(window.daman.addPerfumeSupplyDocumentLine(supplyLineType === 'raw_material' ? { documentId: selectedSupplyDocumentId, lineType: 'raw_material', existingMaterialId: supplyExistingMaterialId || null, rawName: supplyRawName, materialType: supplyRawMaterialType, internalCode: supplyRawInternalCode || null, originCountry: supplyRawOriginCountry || null, batchNo: supplyRawBatchNo || null, rawCostPerMl: Number(supplyRawCostPerMl), rawQuantityMl: Number(supplyRawQuantityMl), rawMinStockMl: Number(supplyRawMinStockMl), notes: supplyLineNotes || null, actorUserId } : { documentId: selectedSupplyDocumentId, lineType: 'packaging', sizeId: supplySizeId, componentType: supplyComponentType, batchNo: supplyRawBatchNo || null, packagingUnitCost: Number(supplyPackagingUnitCost), packagingQuantityUnits: Number(supplyPackagingQuantityUnits), makeDefault: supplyMakeDefault, notes: supplyLineNotes || null, actorUserId })),
    onSuccess: async () => {
      resetSupplyLineForm();
      setStatus({ tone: 'success', text: 'تمت إضافة بند إلى مستند الشراء' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deleteSupplyDocumentLine = useMutation({
    mutationFn: async (lineId: string) => ensureOk(window.daman.deletePerfumeSupplyDocumentLine({ lineId, actorUserId })),
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم حذف بند المستند' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const postSupplyDocument = useMutation({
    mutationFn: async (documentId: string) => ensureOk(window.daman.postPerfumeSupplyDocument({ documentId, actorUserId })),
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم اعتماد مستند الشراء وترحيل البنود إلى المخزون' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const saveRawMaterial = useMutation({
    mutationFn: async () => editingRawId
      ? ensureOk(window.daman.updatePerfumeRawMaterial({ materialId: editingRawId, name: rawName, internalCode: rawInternalCode || null, supplierName: rawSupplierName || null, originCountry: rawOriginCountry || null, batchNo: rawBatchNo || null, materialType: rawType, costPerMl: Number(rawCost), stockMl: Number(rawStock), minStockMl: Number(rawMinStock), actorUserId }))
      : ensureOk(window.daman.createPerfumeRawMaterial({ name: rawName, internalCode: rawInternalCode || null, supplierName: rawSupplierName || null, originCountry: rawOriginCountry || null, batchNo: rawBatchNo || null, materialType: rawType, costPerMl: Number(rawCost), stockMl: Number(rawStock), minStockMl: Number(rawMinStock), actorUserId })),
    onSuccess: async () => {
      resetRawForm();
      setStatus({ tone: 'success', text: editingRawId ? 'تم تحديث الخامة' : 'تمت إضافة خامة جديدة' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deleteRawMaterial = useMutation({
    mutationFn: async (materialId: string) => ensureOk(window.daman.deletePerfumeRawMaterial({ materialId, actorUserId })),
    onSuccess: async () => {
      resetRawForm();
      setStatus({ tone: 'success', text: 'تم حذف الخامة' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });


  const analyzeRawMaterialsImport = useMutation({
    mutationFn: async () => {
      const result = await window.daman.analyzePerfumeRawMaterialsImportDialog(rawBulkDefaultType);
      return ensureOk<PerfumeRawMaterialImportAnalysis | { canceled: true }>(result);
    },
    onSuccess: (result) => {
      if ('canceled' in result && result.canceled) return;
      setRawImportAnalysis(result);
      setStatus({ tone: result.errors?.length ? 'error' : 'success', text: `تم فحص ${result.totalRows} صف. جاهز: ${result.readyRows}` });
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const importRawMaterialsFile = useMutation({
    mutationFn: async () => {
      const result = await window.daman.importPerfumeRawMaterialsDialog({ defaultMaterialType: rawBulkDefaultType, actorUserId });
      return ensureOk<PerfumeRawMaterialBulkImportResult | { canceled: true }>(result);
    },
    onSuccess: async (result) => {
      if ('canceled' in result && result.canceled) return;
      setRawImportAnalysis(null);
      const parts = [`تم الاستيراد من ملف. جديد: ${result.created ?? 0}`, `تحديث: ${result.updated ?? 0}`, `تخطي: ${result.skipped ?? 0}`];
      if (result.errors?.length) parts.push(`أخطاء: ${result.errors.slice(0, 3).join(' | ')}`);
      setStatus({ tone: result.errors?.length ? 'error' : 'success', text: parts.join(' — ') });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const exportRawMaterialsTemplate = useMutation({
    mutationFn: async () => ensureOk(await window.daman.exportPerfumeRawMaterialsTemplate(actorUserId)),
    onSuccess: () => setStatus({ tone: 'success', text: 'تم إنشاء قالب استيراد الخامات' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const bulkImportRawMaterials = useMutation({
    mutationFn: async () => {
      const rows = rawBulkText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const cells = line.includes('	') ? line.split('	') : line.split(/[;,]/);
          const [name = '', type = '', internalCode = '', supplierName = '', originCountry = '', batchNo = '', cost = '', stock = '', minStock = '', notes = ''] = cells.map((cell) => cell.trim());
          const normalizedType = (type || rawBulkDefaultType).toLowerCase();
          const materialType: PerfumeMaterialType = normalizedType === 'alcohol' || normalizedType === 'كحول'
            ? 'alcohol'
            : normalizedType === 'fixative' || normalizedType === 'مثبت'
              ? 'fixative'
              : normalizedType === 'other' || normalizedType === 'أخرى' || normalizedType === 'اخرى'
                ? 'other'
                : 'oil';
          return {
            name,
            materialType,
            internalCode: internalCode || null,
            supplierName: supplierName || null,
            originCountry: originCountry || null,
            batchNo: batchNo || null,
            costPerMl: cost === '' ? 0 : Number(cost),
            stockMl: stock === '' ? 0 : Number(stock),
            minStockMl: minStock === '' ? 0 : Number(minStock),
            notes: notes || null
          };
        });
      return ensureOk(window.daman.bulkImportPerfumeRawMaterials({ rows, defaultMaterialType: rawBulkDefaultType, actorUserId }));
    },
    onSuccess: async (result: PerfumeRawMaterialBulkImportResult) => {
      setRawBulkText('');
      const parts = [`تم الاستيراد. جديد: ${result.created ?? 0}`, `تحديث: ${result.updated ?? 0}`, `تخطي: ${result.skipped ?? 0}`];
      if (result.errors?.length) parts.push(`أخطاء: ${result.errors.slice(0, 3).join(' | ')}`);
      setStatus({ tone: result.errors?.length ? 'error' : 'success', text: parts.join(' — ') });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const saveFormula = useMutation({
    mutationFn: async () => ensureOk(window.daman.savePerfumeFormula({
      perfumeId: formulaPerfumeId,
      lines: [
        { materialId: formulaOilId, percentage: Number(formulaOilPct) },
        { materialId: formulaAlcoholId, percentage: Number(formulaAlcoholPct) },
        { materialId: formulaFixativeId, percentage: Number(formulaFixativePct) }
      ],
      actorUserId
    })),
    onSuccess: async (result: PerfumeFormulaSaveResult) => {
      setStatus({ tone: 'success', text: `تم حفظ التركيبة. تكلفة المللي: ${formatMoney(Number(result.costPerMl ?? 0))}` });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const produce = useMutation({
    mutationFn: async () => ensureOk(window.daman.producePerfumeBatch({ perfumeId: productionPerfumeId, sizeId: productionSizeId, quantityBottles: Number(productionQty), lossPercent: Number(productionLossPercent || 0), notes: productionNotes || null, userId: actorUserId, warehouseId: 'wh-main' })),
    onSuccess: async (result: PerfumeProductionResult) => {
      setStatus({ tone: 'success', text: `تم تصنيع الدفعة ${result.batchNo} بنجاح${Number(result.lossMl ?? 0) > 0 ? ` — فاقد ${Number(result.lossMl ?? 0).toFixed(2)}ml` : ''}` });
      setReconciliationBatchId(result.batchId);
      setReconciliationActualQty(productionQty || '0');
      setReconciliationActualLossMl(result.lossMl ? String(result.lossMl) : '0');
      setReconciliationNotes(productionNotes || '');
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const reconcileProduction = useMutation({
    mutationFn: async () => ensureOk(window.daman.reconcilePerfumeProductionBatch({ batchId: reconciliationBatchId, actualQuantityBottles: Number(reconciliationActualQty || 0), actualLossMl: Number(reconciliationActualLossMl || 0), notes: reconciliationNotes || null, actorUserId, warehouseId: 'wh-main' })),
    onSuccess: async (result: PerfumeProductionReconciliationResult) => {
      setStatus({ tone: 'success', text: `تمت تسوية الدفعة. تعديل المخزون: ${result.inventoryAdjustmentQty > 0 ? '+' : ''}${Number(result.inventoryAdjustmentQty ?? 0).toFixed(0)} عبوة` });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const createRecommendation = useMutation({
    mutationFn: async () => ensureOk(window.daman.createPerfumeRecommendation({ perfumeId: recSourceId, recommendedPerfumeId: recTargetId, reason: recReason, score: Number(recScore), actorUserId })),
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم حفظ اقتراح العطر' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const deleteRecommendation = useMutation({
    mutationFn: async (recommendationId: string) => ensureOk(window.daman.deletePerfumeRecommendation({ recommendationId, actorUserId })),
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم حذف اقتراح العطر' });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const autoRecommendations = useMutation({
    mutationFn: async () => ensureOk(window.daman.generatePerfumeAutoRecommendations({ actorUserId, topPerPerfume: 3 })),
    onSuccess: async (result: PerfumeAutoRecommendationResult) => {
      setStatus({ tone: 'success', text: `تم توليد ${result.saved ?? 0} اقتراحًا تلقائيًا من المبيعات` });
      await refresh();
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });


  const exportPerfumeReportsCsv = useMutation({
    mutationFn: async () => ensureOk(window.daman.exportPerfumeReportsCsv(actorUserId)),
    onSuccess: async () => setStatus({ tone: 'success', text: 'تم تصدير تقرير العطور CSV' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const exportPerfumeReportsPdf = useMutation({
    mutationFn: async () => ensureOk(window.daman.exportPerfumeReportsPdf(actorUserId)),
    onSuccess: async () => setStatus({ tone: 'success', text: 'تم تصدير تقرير العطور PDF' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const oils = materials.filter((item) => item.materialType === 'oil' || item.materialType === 'other');
  const alcohols = materials.filter((item) => item.materialType === 'alcohol' || item.materialType === 'other');
  const fixatives = materials.filter((item) => item.materialType === 'fixative' || item.materialType === 'other');

  if (!canViewPerfumes) {
    return (
      <ModuleShell title="العطور" subtitle="صلاحيات مستقلة لقسم العطور">
        <AlertPanel tone="error">ليس لديك صلاحية الاطلاع على قسم العطور.</AlertPanel>
      </ModuleShell>
    );
  }

  const printBatchLabel = (batch: PerfumeProductionRow) => {
    if (!canPrintLabels) {
      setStatus({ tone: 'error', text: 'ليست لديك صلاحية طباعة ملصقات العطور' });
      return;
    }
    const size = sizes.find((item) => item.id === batch.sizeId);
    const barcode = String(size?.barcode ?? '').trim();
    if (!barcode) {
      setStatus({ tone: 'error', text: 'هذا الباتش لا يملك باركود صالح للطباعة' });
      return;
    }
    void window.daman.printDocument({
      kind: 'perfume-label',
      title: `ليبل ${batch.perfumeName}`,
      payload: {
        perfumeName: batch.perfumeName,
        sizeLabel: `${batch.sizeMl}ml`,
        barcode,
        batchNo: batch.batchNo,
        price: size?.price ?? null,
        brandName: perfumes.find((item) => item.id === batch.perfumeId)?.brandName || null
      }
    }).then((printResult) => {
      if (!printResult.ok) setStatus({ tone: 'error', text: printResult.error || 'تعذر تنفيذ الطباعة' });
    });
  };

  return (
    <ModuleShell title="العطور" subtitle="إعادة ترتيب تجربة العطور لتكون مفهومة: مرحلة واضحة، تبويب واضح، وملخص سريع قبل الدخول في التفاصيل الفنية.">
      <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <div>
          <StatGrid items={[
            { label: 'العطور', value: perfumes.length },
            { label: 'الأحجام', value: sizes.length },
            { label: 'المواد الخام', value: materials.length },
            { label: 'دفعات الإنتاج', value: reports?.batches ?? 0 }
          ]} />
        </div>
        <div className="rounded-3xl border border-slate-800 bg-slate-950/90 p-4">
          <div className="text-xs tracking-[0.2em] text-emerald-300/80">WORKSPACE SUMMARY</div>
          <div className="mt-2 text-lg font-bold">{availableTabs.find(([key]) => key === tab)?.[1] ?? 'العطور'}</div>
          <div className="mt-2 text-sm leading-6 text-slate-400">بدل عرض كل شيء مرة واحدة، الشاشة الآن تقود المستخدم إلى المرحلة الحالية فقط: الكتالوج، التركيبة، الإنتاج، الخامات، المشتريات، التعبئة، ثم التقارير.</div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-sm"><div className="text-slate-500">عدد البراندات</div><div className="mt-1 font-bold">{brands.length}</div></div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-sm"><div className="text-slate-500">أوراق التوريد</div><div className="mt-1 font-bold">{supplyDocuments.length}</div></div>
          </div>
        </div>
      </div>

      <div className="mb-5 rounded-3xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-bold">خريطة العمل</h3>
            <p className="text-sm text-slate-400">اختَر المرحلة الحالية بدل التوهان بين كل التفاصيل مرة واحدة.</p>
          </div>
          <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400">Guided perfume workspace</span>
        </div>
        <div className="grid gap-2 md:grid-cols-3 xl:grid-cols-5">
          {availableTabs.map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)} className={`rounded-2xl border px-4 py-3 text-sm font-bold transition ${tab === key ? 'border-emerald-600 bg-emerald-950/20 text-emerald-100' : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {status ? <div className="mb-5"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}
      {isLoading ? <AlertPanel>جاري تحميل قسم العطور...</AlertPanel> : null}

      <Suspense fallback={<PerfumeSectionFallback />}>
        {tab === 'list' && (
          <ListSection
            editingBrandId={editingBrandId}
            brandCode={brandCode}
            setBrandCode={setBrandCode}
            brandName={brandName}
            setBrandName={setBrandName}
            brandOriginCountry={brandOriginCountry}
            setBrandOriginCountry={setBrandOriginCountry}
            brandNotes={brandNotes}
            setBrandNotes={setBrandNotes}
            brandIsActive={brandIsActive}
            setBrandIsActive={setBrandIsActive}
            resetBrandForm={resetBrandForm}
            saveBrand={saveBrand}
            brands={brands}
            setEditingBrandId={setEditingBrandId}
            editingPerfumeId={editingPerfumeId}
            perfumeCode={perfumeCode}
            setPerfumeCode={setPerfumeCode}
            perfumeName={perfumeName}
            setPerfumeName={setPerfumeName}
            perfumeBrandId={perfumeBrandId}
            setPerfumeBrandId={setPerfumeBrandId}
            perfumeCategory={perfumeCategory}
            setPerfumeCategory={setPerfumeCategory}
            perfumeFragranceFamily={perfumeFragranceFamily}
            setPerfumeFragranceFamily={setPerfumeFragranceFamily}
            perfumeConcentrationType={perfumeConcentrationType}
            setPerfumeConcentrationType={setPerfumeConcentrationType}
            perfumeGenderTarget={perfumeGenderTarget}
            setPerfumeGenderTarget={setPerfumeGenderTarget}
            perfumeLaunchYear={perfumeLaunchYear}
            setPerfumeLaunchYear={setPerfumeLaunchYear}
            perfumeNotes={perfumeNotes}
            setPerfumeNotes={setPerfumeNotes}
            perfumeIsActive={perfumeIsActive}
            setPerfumeIsActive={setPerfumeIsActive}
            perfumes={perfumes}
            resetPerfumeForm={resetPerfumeForm}
            savePerfume={savePerfume}
            deletePerfume={deletePerfume}
            togglePerfumeActive={togglePerfumeActive}
            editingSizeId={editingSizeId}
            sizePerfumeId={sizePerfumeId}
            setSizePerfumeId={setSizePerfumeId}
            sizeMl={sizeMl}
            setSizeMl={setSizeMl}
            sizePrice={sizePrice}
            setSizePrice={setSizePrice}
            sizeBottleCost={sizeBottleCost}
            setSizeBottleCost={setSizeBottleCost}
            sizeSprayerCost={sizeSprayerCost}
            setSizeSprayerCost={setSizeSprayerCost}
            sizeCapCost={sizeCapCost}
            setSizeCapCost={setSizeCapCost}
            sizeBoxCost={sizeBoxCost}
            setSizeBoxCost={setSizeBoxCost}
            sizeLabelCost={sizeLabelCost}
            setSizeLabelCost={setSizeLabelCost}
            sizeBarcode={sizeBarcode}
            setSizeBarcode={setSizeBarcode}
            resetSizeForm={resetSizeForm}
            saveSize={saveSize}
            sizes={sizes}
            setEditingPerfumeId={setEditingPerfumeId}
            setEditingSizeId={setEditingSizeId}
            deleteSize={deleteSize}
            canManageCatalog={canManageCatalog}
          />
        )}
        {tab === 'formula' && (
          <FormulaSection
            formulaPerfumeId={formulaPerfumeId}
            setFormulaPerfumeId={setFormulaPerfumeId}
            perfumes={perfumes}
            formulaOilId={formulaOilId}
            setFormulaOilId={setFormulaOilId}
            oils={oils}
            formulaOilPct={formulaOilPct}
            setFormulaOilPct={setFormulaOilPct}
            formulaAlcoholId={formulaAlcoholId}
            setFormulaAlcoholId={setFormulaAlcoholId}
            alcohols={alcohols}
            formulaAlcoholPct={formulaAlcoholPct}
            setFormulaAlcoholPct={setFormulaAlcoholPct}
            formulaFixativeId={formulaFixativeId}
            setFormulaFixativeId={setFormulaFixativeId}
            fixatives={fixatives}
            formulaFixativePct={formulaFixativePct}
            setFormulaFixativePct={setFormulaFixativePct}
            formulaPreview={formulaPreview}
            saveFormula={saveFormula}
            formulas={data?.formulas ?? []}
            formulaLines={data?.formulaLines ?? []}
          />
        )}
        {tab === 'production' && (
          <ProductionSection
            productionPerfumeId={productionPerfumeId}
            setProductionPerfumeId={setProductionPerfumeId}
            setProductionSizeId={setProductionSizeId}
            perfumes={perfumes}
            productionSizeId={productionSizeId}
            selectedPerfumeSizes={selectedPerfumeSizes}
            selectedProductionSize={selectedProductionSize}
            productionQty={productionQty}
            setProductionQty={setProductionQty}
            productionLossPercent={productionLossPercent}
            setProductionLossPercent={setProductionLossPercent}
            productionNotes={productionNotes}
            setProductionNotes={setProductionNotes}
            produce={produce}
            productions={productions}
            reconciliationBatchId={reconciliationBatchId}
            setReconciliationBatchId={setReconciliationBatchId}
            reconciliationActualQty={reconciliationActualQty}
            setReconciliationActualQty={setReconciliationActualQty}
            reconciliationActualLossMl={reconciliationActualLossMl}
            setReconciliationActualLossMl={setReconciliationActualLossMl}
            reconciliationNotes={reconciliationNotes}
            setReconciliationNotes={setReconciliationNotes}
            reconcileProduction={reconcileProduction}
            canManageProduction={canManageProduction}
            canReconcileProduction={canReconcileProduction}
          />
        )}
        {tab === 'raw' && (
          <RawMaterialsSection
            editingRawId={editingRawId}
            resetRawForm={resetRawForm}
            rawName={rawName}
            setRawName={setRawName}
            rawInternalCode={rawInternalCode}
            setRawInternalCode={setRawInternalCode}
            rawSupplierName={rawSupplierName}
            setRawSupplierName={setRawSupplierName}
            rawOriginCountry={rawOriginCountry}
            setRawOriginCountry={setRawOriginCountry}
            rawBatchNo={rawBatchNo}
            setRawBatchNo={setRawBatchNo}
            rawType={rawType as PerfumeMaterialType}
            setRawType={setRawType}
            rawCost={rawCost}
            setRawCost={setRawCost}
            rawStock={rawStock}
            setRawStock={setRawStock}
            rawMinStock={rawMinStock}
            setRawMinStock={setRawMinStock}
            rawBulkText={rawBulkText}
            setRawBulkText={setRawBulkText}
            rawBulkDefaultType={rawBulkDefaultType}
            setRawBulkDefaultType={setRawBulkDefaultType}
            rawImportAnalysis={rawImportAnalysis}
            saveRawMaterial={saveRawMaterial}
            bulkImportRawMaterials={bulkImportRawMaterials}
            analyzeRawMaterialsImport={analyzeRawMaterialsImport}
            importRawMaterialsFile={importRawMaterialsFile}
            exportRawMaterialsTemplate={exportRawMaterialsTemplate}
            materials={materials}
            setEditingRawId={setEditingRawId}
            deleteRawMaterial={deleteRawMaterial}
          />
        )}
        {tab === 'purchases' && (
          <PurchasesSection
            supplySupplierName={supplySupplierName}
            setSupplySupplierName={setSupplySupplierName}
            supplyPurchaseDate={supplyPurchaseDate}
            setSupplyPurchaseDate={setSupplyPurchaseDate}
            supplyNotes={supplyNotes}
            setSupplyNotes={setSupplyNotes}
            createSupplyDocument={createSupplyDocument}
            selectedSupplyDocumentId={selectedSupplyDocumentId}
            setSelectedSupplyDocumentId={setSelectedSupplyDocumentId}
            supplyDocuments={supplyDocuments}
            selectedSupplyDocumentLines={selectedSupplyDocumentLines}
            supplyLineType={supplyLineType}
            setSupplyLineType={setSupplyLineType}
            supplyExistingMaterialId={supplyExistingMaterialId}
            setSupplyExistingMaterialId={setSupplyExistingMaterialId}
            supplyRawName={supplyRawName}
            setSupplyRawName={setSupplyRawName}
            supplyRawMaterialType={supplyRawMaterialType}
            setSupplyRawMaterialType={setSupplyRawMaterialType}
            supplyRawInternalCode={supplyRawInternalCode}
            setSupplyRawInternalCode={setSupplyRawInternalCode}
            supplyRawOriginCountry={supplyRawOriginCountry}
            setSupplyRawOriginCountry={setSupplyRawOriginCountry}
            supplyRawBatchNo={supplyRawBatchNo}
            setSupplyRawBatchNo={setSupplyRawBatchNo}
            supplyRawCostPerMl={supplyRawCostPerMl}
            setSupplyRawCostPerMl={setSupplyRawCostPerMl}
            supplyRawQuantityMl={supplyRawQuantityMl}
            setSupplyRawQuantityMl={setSupplyRawQuantityMl}
            supplyRawMinStockMl={supplyRawMinStockMl}
            setSupplyRawMinStockMl={setSupplyRawMinStockMl}
            supplySizeId={supplySizeId}
            setSupplySizeId={setSupplySizeId}
            supplyComponentType={supplyComponentType}
            setSupplyComponentType={setSupplyComponentType}
            supplyPackagingUnitCost={supplyPackagingUnitCost}
            setSupplyPackagingUnitCost={setSupplyPackagingUnitCost}
            supplyPackagingQuantityUnits={supplyPackagingQuantityUnits}
            setSupplyPackagingQuantityUnits={setSupplyPackagingQuantityUnits}
            supplyMakeDefault={supplyMakeDefault}
            setSupplyMakeDefault={setSupplyMakeDefault}
            supplyLineNotes={supplyLineNotes}
            setSupplyLineNotes={setSupplyLineNotes}
            resetSupplyLineForm={resetSupplyLineForm}
            addSupplyDocumentLine={addSupplyDocumentLine}
            deleteSupplyDocumentLine={deleteSupplyDocumentLine}
            postSupplyDocument={postSupplyDocument}
            materials={materials}
            sizes={sizes}
            perfumes={perfumes}
          />
        )}
        {tab === 'packaging' && (
          <PackagingSection
            editingPackagingBatchId={editingPackagingBatchId}
            packagingSizeId={packagingSizeId}
            setPackagingSizeId={setPackagingSizeId}
            packagingComponentType={packagingComponentType}
            setPackagingComponentType={setPackagingComponentType}
            packagingSupplierName={packagingSupplierName}
            setPackagingSupplierName={setPackagingSupplierName}
            packagingBatchNo={packagingBatchNo}
            setPackagingBatchNo={setPackagingBatchNo}
            packagingPurchaseDate={packagingPurchaseDate}
            setPackagingPurchaseDate={setPackagingPurchaseDate}
            packagingUnitCost={packagingUnitCost}
            setPackagingUnitCost={setPackagingUnitCost}
            packagingPurchasedUnits={packagingPurchasedUnits}
            setPackagingPurchasedUnits={setPackagingPurchasedUnits}
            packagingRemainingUnits={packagingRemainingUnits}
            setPackagingRemainingUnits={setPackagingRemainingUnits}
            packagingNotes={packagingNotes}
            setPackagingNotes={setPackagingNotes}
            packagingIsActive={packagingIsActive}
            setPackagingIsActive={setPackagingIsActive}
            packagingIsDefault={packagingIsDefault}
            setPackagingIsDefault={setPackagingIsDefault}
            resetPackagingBatchForm={resetPackagingBatchForm}
            savePackagingBatch={savePackagingBatch}
            deletePackagingBatch={deletePackagingBatch}
            packagingBatches={packagingBatches}
            sizes={sizes}
            perfumes={perfumes}
            setEditingPackagingBatchId={setEditingPackagingBatchId}
          />
        )}
        {tab === 'stock' && <StockSection sizes={sizes} perfumes={perfumes} />}
        {tab === 'labels' && <LabelsSection productions={productions} sizes={sizes} printBatchLabel={printBatchLabel} canPrintLabels={canPrintLabels} />}
        {tab === 'reports' && (
          <ReportsSection
            reports={reports}
            perfumes={perfumes}
            autoRecommendations={autoRecommendations}
            recSourceId={recSourceId}
            setRecSourceId={setRecSourceId}
            recTargetId={recTargetId}
            setRecTargetId={setRecTargetId}
            recReason={recReason}
            setRecReason={setRecReason}
            recScore={recScore}
            setRecScore={setRecScore}
            createRecommendation={createRecommendation}
            recommendations={data?.recommendations ?? []}
            deleteRecommendation={deleteRecommendation}
            canManageRecommendations={canManageRecommendations}
            canExportReports={canExportReports}
            exportCsv={exportPerfumeReportsCsv}
            exportPdf={exportPerfumeReportsPdf}
          />
        )}
      </Suspense>
    </ModuleShell>
  );
}
