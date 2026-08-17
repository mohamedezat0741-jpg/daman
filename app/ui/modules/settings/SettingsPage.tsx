import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import type {
  AppGeneralSetting,
  CompanyProfileSetting,
  LoyaltyOverview,
  PrintConfigSetting,
  PrinterDeviceInfo,
  PrintProfile,
  QueryResult,
  SalesPolicySetting,
  WhatsAppConfigSetting,
  WhatsAppLogRow,
  WhatsAppProcessResult,
  WhatsAppQueueOverview,
  WhatsAppStatus,
  WhatsAppTemplateRow
} from '../../../shared/types/ipc';
import { AlertPanel, ModuleShell } from '../common/ModuleShell';

type SettingRow = { key: string; value: unknown; updatedAt: string };
type StatusTone = 'success' | 'warning' | 'error' | 'neutral';

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function asObject<T extends Record<string, unknown>>(value: unknown): T | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as T;
}


const GeneralSettingsSection = lazy(async () => import('./sections/GeneralSettingsSection').then((m) => ({ default: m.GeneralSettingsSection })));
const PrintSettingsSection = lazy(async () => import('./sections/PrintSettingsSection').then((m) => ({ default: m.PrintSettingsSection })));
const WhatsAppSettingsSection = lazy(async () => import('./sections/WhatsAppSettingsSection').then((m) => ({ default: m.WhatsAppSettingsSection })));
const TelegramSettingsSection = lazy(async () => import('./sections/TelegramSettingsSection').then((m) => ({ default: m.TelegramSettingsSection })));
const AiSettingsSection = lazy(async () => import('./sections/AiSettingsSection').then((m) => ({ default: m.AiSettingsSection })));
export function SettingsPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [status, setStatus] = useState<{ tone: StatusTone; text: string } | null>(null);
  const [companyName, setCompanyName] = useState('DAMAN POS');
  const [currency, setCurrency] = useState('EGP');
  const [logoPath, setLogoPath] = useState('');
  const [branchName, setBranchName] = useState('الفرع الرئيسي');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [requireCustomerForReturn, setRequireCustomerForReturn] = useState(false);
  const [allowNegativeCashbox, setAllowNegativeCashbox] = useState(false);
  const [allowNegativeWallet, setAllowNegativeWallet] = useState(false);
  const [allowCustomerOverpayment, setAllowCustomerOverpayment] = useState(false);
  const [allowRepairOverpayment, setAllowRepairOverpayment] = useState(false);
  const [allowPurchaseOverpayment, setAllowPurchaseOverpayment] = useState(false);
  const [blockInactiveCustomerSales, setBlockInactiveCustomerSales] = useState(true);
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(false);
  const [amountPerPoint, setAmountPerPoint] = useState('10');
  const [pointValue, setPointValue] = useState('0.05');
  const [whatsAppEnabled, setWhatsAppEnabled] = useState(true);
  const [whatsAppAutoStart, setWhatsAppAutoStart] = useState(false);
  const [whatsAppHeadless, setWhatsAppHeadless] = useState(true);
  const [whatsAppSessionName, setWhatsAppSessionName] = useState('daman-pos');
  const [whatsAppBrowserPath, setWhatsAppBrowserPath] = useState('');
  const [whatsAppTestPhone, setWhatsAppTestPhone] = useState('');
  const [whatsAppTestMessage, setWhatsAppTestMessage] = useState('هذه رسالة تجريبية من مركز واتساب داخل DAMAN POS');
  const [logSearch, setLogSearch] = useState('');
  const [logStatus, setLogStatus] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [templateCode, setTemplateCode] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [templateBody, setTemplateBody] = useState('');
  const [defaultPrinterName, setDefaultPrinterName] = useState('');
  const [printSilent, setPrintSilent] = useState(true);
  const [receiptFooterMessage, setReceiptFooterMessage] = useState('شكراً لثقتك بنا — احتفظ بالفاتورة لتحصل على عروض الزيارة القادمة');
  const [salePrintProfile, setSalePrintProfile] = useState<PrintProfile>('thermal80');
  const [purchasePrintProfile, setPurchasePrintProfile] = useState<PrintProfile>('A4');
  const [supplierPrintProfile, setSupplierPrintProfile] = useState<PrintProfile>('A4');
  const [archivePrintProfile, setArchivePrintProfile] = useState<PrintProfile>('A4');
  const [barcodeThermalProfile, setBarcodeThermalProfile] = useState<PrintProfile>('thermal80');
  const [perfumePrintProfile, setPerfumePrintProfile] = useState<PrintProfile>('thermal58');
  const [repairPrintProfile, setRepairPrintProfile] = useState<PrintProfile>('thermal80');
  const [walletPrintProfile, setWalletPrintProfile] = useState<PrintProfile>('thermal80');
  const [drawerPrintProfile, setDrawerPrintProfile] = useState<PrintProfile>('thermal80');
  const [testPrintProfile, setTestPrintProfile] = useState<PrintProfile>('thermal80');
  const [activeTab, setActiveTab] = useState<'general' | 'print' | 'whatsapp' | 'telegram' | 'ai'>('general');

  const settingsQuery = useQuery<SettingRow[]>({
    queryKey: ['settings'],
    queryFn: async () => ensureOk<SettingRow[]>(await window.daman.listSettings())
  });
  const printersQuery = useQuery<PrinterDeviceInfo[]>({
    queryKey: ['printers'],
    queryFn: async () => ensureOk<PrinterDeviceInfo[]>(await window.daman.listPrinters())
  });
  const loyaltyQuery = useQuery<LoyaltyOverview>({
    queryKey: ['loyalty-overview'],
    queryFn: async () => ensureOk<LoyaltyOverview>(await window.daman.getLoyaltyOverview())
  });
  const whatsAppStatusQuery = useQuery<WhatsAppStatus>({
    queryKey: ['whatsapp-status'],
    queryFn: async () => ensureOk<WhatsAppStatus>(await window.daman.getWhatsAppStatus()),
    refetchInterval: 5000
  });
  const whatsAppLogsQuery = useQuery<WhatsAppLogRow[]>({
    queryKey: ['whatsapp-logs', logSearch, logStatus],
    queryFn: async () => ensureOk<WhatsAppLogRow[]>(await window.daman.listWhatsAppLogs({ limit: 200, search: logSearch, status: logStatus })),
    refetchInterval: 5000
  });
  const whatsAppTemplatesQuery = useQuery<WhatsAppTemplateRow[]>({
    queryKey: ['whatsapp-templates'],
    queryFn: async () => ensureOk<WhatsAppTemplateRow[]>(await window.daman.listWhatsAppTemplates())
  });
  const whatsAppQueueQuery = useQuery<WhatsAppQueueOverview>({
    queryKey: ['whatsapp-queue'],
    queryFn: async () => ensureOk<WhatsAppQueueOverview>(await window.daman.getWhatsAppQueueOverview()),
    refetchInterval: 5000
  });

  const settingsMap = useMemo(() => new Map((settingsQuery.data ?? []).map((row) => [row.key, row.value])), [settingsQuery.data]);
  const whatsAppStatus = whatsAppStatusQuery.data;
  const whatsAppLogs = whatsAppLogsQuery.data ?? [];
  const whatsAppTemplates = whatsAppTemplatesQuery.data ?? [];
  const queueOverview = whatsAppQueueQuery.data;

  useEffect(() => {
    const general = asObject<AppGeneralSetting>(settingsMap.get('app.general'));
    const policy = asObject<SalesPolicySetting>(settingsMap.get('sales.policy'));
    const companyProfile = asObject<CompanyProfileSetting>(settingsMap.get('company.profile'));
    const whatsApp = asObject<WhatsAppConfigSetting>(settingsMap.get('whatsapp.config'));
    const printConfig = asObject<PrintConfigSetting>(settingsMap.get('print.config'));
    const loyalty = asObject<{ enabled?: boolean; amountPerPoint?: number; pointValue?: number }>(settingsMap.get('loyalty.config'));
    if (general) {
      setCompanyName(general.companyName ?? 'DAMAN POS');
      setCurrency(general.currency ?? 'EGP');
    }
    if (companyProfile) {
      setLogoPath(companyProfile.logoPath ?? '');
      setBranchName(companyProfile.branchName ?? 'الفرع الرئيسي');
      setCompanyPhone(companyProfile.phone ?? '');
      setCompanyAddress(companyProfile.address ?? '');
      setCompanyWebsite(companyProfile.websiteUrl ?? '');
    }
    if (policy) {
      setAllowNegativeStock(Boolean(policy.allowNegativeStock));
      setRequireCustomerForReturn(Boolean(policy.requireCustomerForReturn));
      setAllowNegativeCashbox(Boolean(policy.allowNegativeCashbox));
      setAllowNegativeWallet(Boolean(policy.allowNegativeWallet));
      setAllowCustomerOverpayment(Boolean(policy.allowCustomerOverpayment));
      setAllowRepairOverpayment(Boolean(policy.allowRepairOverpayment));
      setAllowPurchaseOverpayment(Boolean(policy.allowPurchaseOverpayment));
      setBlockInactiveCustomerSales(policy.blockInactiveCustomerSales !== false);
    }
    if (loyalty) {
      setLoyaltyEnabled(Boolean(loyalty.enabled));
      setAmountPerPoint(String(loyalty.amountPerPoint ?? 10));
      setPointValue(String(loyalty.pointValue ?? 0.05));
    }
    if (whatsApp) {
      setWhatsAppEnabled(Boolean(whatsApp.enabled ?? true));
      setWhatsAppAutoStart(Boolean(whatsApp.autoStart));
      setWhatsAppHeadless(Boolean(whatsApp.headless ?? true));
      setWhatsAppSessionName(whatsApp.sessionName ?? 'daman-pos');
      setWhatsAppBrowserPath(whatsApp.browserExecutablePath ?? '');
      setWhatsAppTestPhone(whatsApp.testPhone ?? '');
      setWhatsAppTestMessage(whatsApp.testMessage ?? 'هذه رسالة تجريبية من مركز واتساب داخل DAMAN POS');
    }
    if (printConfig) {
      setDefaultPrinterName(printConfig.defaultPrinterName ?? '');
      setPrintSilent(printConfig.silent !== false);
      setReceiptFooterMessage(printConfig.receiptFooterMessage ?? 'شكراً لثقتك بنا — احتفظ بالفاتورة لتحصل على عروض الزيارة القادمة');
      setSalePrintProfile((printConfig.profiles?.['sale-receipt'] as PrintProfile) ?? 'thermal80');
      setPurchasePrintProfile((printConfig.profiles?.['purchase-invoice'] as PrintProfile) ?? 'A4');
      setSupplierPrintProfile((printConfig.profiles?.['supplier-statement'] as PrintProfile) ?? 'A4');
      setArchivePrintProfile((printConfig.profiles?.['archive-document'] as PrintProfile) ?? 'A4');
      setBarcodeThermalProfile((printConfig.profiles?.['barcode-sheet-thermal'] as PrintProfile) ?? 'thermal80');
      setPerfumePrintProfile((printConfig.profiles?.['perfume-label'] as PrintProfile) ?? 'thermal58');
      setRepairPrintProfile((printConfig.profiles?.['repair-order'] as PrintProfile) ?? 'thermal80');
      setWalletPrintProfile((printConfig.profiles?.['wallet-transfer'] as PrintProfile) ?? 'thermal80');
      setDrawerPrintProfile((printConfig.profiles?.['drawer-settlement'] as PrintProfile) ?? 'thermal80');
    }
  }, [settingsMap]);

  const refreshWhatsApp = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['whatsapp-status'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-templates'] }),
      queryClient.invalidateQueries({ queryKey: ['whatsapp-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['settings'] })
    ]);
  };

  const saveGeneral = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'app.general', value: { companyName, currency, locale: 'ar-EG', direction: 'rtl' }, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ الإعدادات العامة' }); await queryClient.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const saveCompanyProfile = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'company.profile', value: { companyName, branchName, phone: companyPhone, address: companyAddress, logoPath, websiteUrl: companyWebsite }, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ هوية الطباعة' }); await queryClient.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const savePolicy = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'sales.policy', value: { allowNegativeStock, defaultReceiptProfile: 'thermal80', requireCustomerForReturn, allowNegativeCashbox, allowNegativeWallet, allowCustomerOverpayment, allowRepairOverpayment, allowPurchaseOverpayment, blockInactiveCustomerSales }, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ سياسة البيع' }); await queryClient.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const savePrintConfig = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({
      key: 'print.config',
      value: {
        defaultPrinterName: defaultPrinterName || null,
        silent: printSilent,
        copies: 1,
        websiteUrl: companyWebsite || null,
        receiptFooterMessage,
        profiles: {
          'sale-receipt': salePrintProfile,
          'purchase-invoice': purchasePrintProfile,
          'supplier-statement': supplierPrintProfile,
          'archive-document': archivePrintProfile,
          'archive-overview': archivePrintProfile,
          'barcode-sheet': 'A4',
          'barcode-sheet-thermal': barcodeThermalProfile,
          'perfume-label': perfumePrintProfile,
          'repair-order': repairPrintProfile,
          'wallet-transfer': walletPrintProfile,
          'drawer-settlement': drawerPrintProfile
        }
      },
      actorUserId
    })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ إعدادات الطباعة' }); await queryClient.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const testPrint = useMutation({
    mutationFn: async () => ensureOk(await window.daman.testPrint({ profile: testPrintProfile, printerName: defaultPrinterName || undefined, silent: printSilent })),
    onSuccess: () => setStatus({ tone: 'success', text: 'تم إرسال صفحة اختبار الطباعة' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const saveLoyalty = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'loyalty.config', value: { enabled: loyaltyEnabled, amountPerPoint: Number(amountPerPoint || 10), pointValue: Number(pointValue || 0.05) }, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ إعدادات الولاء' }); await Promise.all([queryClient.invalidateQueries({ queryKey: ['settings'] }), queryClient.invalidateQueries({ queryKey: ['loyalty-overview'] })]); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const saveWhatsAppConfig = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'whatsapp.config', value: { enabled: whatsAppEnabled, autoStart: whatsAppAutoStart, headless: whatsAppHeadless, sessionName: whatsAppSessionName, browserExecutablePath: whatsAppBrowserPath, testPhone: whatsAppTestPhone, testMessage: whatsAppTestMessage }, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حفظ إعدادات واتساب' }); await refreshWhatsApp(); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const reconnectWhatsApp = useMutation({ mutationFn: async () => ensureOk(await window.daman.reconnectWhatsApp()), onSuccess: async () => { setStatus({ tone: 'success', text: 'تم طلب إعادة الاتصال بواتساب' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const disconnectWhatsApp = useMutation({ mutationFn: async () => ensureOk(await window.daman.disconnectWhatsApp(actorUserId)), onSuccess: async () => { setStatus({ tone: 'success', text: 'تم فصل جلسة واتساب' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const sendTest = useMutation({ mutationFn: async () => ensureOk(await window.daman.sendWhatsAppTest(actorUserId)), onSuccess: async () => { setStatus({ tone: 'success', text: 'تم إرسال رسالة الاختبار' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const processQueue = useMutation({ mutationFn: async () => ensureOk<WhatsAppProcessResult>(await window.daman.processWhatsAppQueue(20)), onSuccess: async (result) => { setStatus({ tone: 'success', text: `تمت معالجة ${result.processed ?? 0} عنصر من الطابور` }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const cancelQueueItem = useMutation({ mutationFn: async (queueId: string) => ensureOk(await window.daman.cancelWhatsAppQueueItem({ queueId, actorUserId })), onSuccess: async () => { setStatus({ tone: 'success', text: 'تم إلغاء عنصر الطابور' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const retryQueueItem = useMutation({ mutationFn: async (queueId: string) => ensureOk(await window.daman.retryWhatsAppQueueItem({ queueId, actorUserId })), onSuccess: async () => { setStatus({ tone: 'success', text: 'تمت إعادة العنصر إلى قائمة الانتظار' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });
  const saveTemplate = useMutation({
    mutationFn: async () => ensureOk(await window.daman.saveWhatsAppTemplate({ id: templateId || undefined, code: templateCode, name: templateName, bodyText: templateBody, isActive: true, actorUserId })),
    onSuccess: async () => { setStatus({ tone: 'success', text: templateId ? 'تم تحديث القالب' : 'تم حفظ القالب' }); setTemplateId(''); setTemplateCode(''); setTemplateName(''); setTemplateBody(''); await refreshWhatsApp(); },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });
  const deleteTemplate = useMutation({ mutationFn: async (templateId: string) => ensureOk(await window.daman.deleteWhatsAppTemplate({ templateId, actorUserId })), onSuccess: async () => { setStatus({ tone: 'success', text: 'تم حذف القالب' }); await refreshWhatsApp(); }, onError: (error) => setStatus({ tone: 'error', text: (error as Error).message }) });

  const whatsAppBusy = reconnectWhatsApp.isPending || disconnectWhatsApp.isPending || saveWhatsAppConfig.isPending || sendTest.isPending || processQueue.isPending || ['initializing', 'reconnecting', 'disconnecting'].includes(whatsAppStatus?.state || '');

  return (
    <ModuleShell title="الإعدادات" subtitle="إعدادات تشغيلية حقيقية مع مركز واتساب مطور وملخص ولاء وتقارير تشغيلية أساسية.">
      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mb-5 flex flex-wrap gap-2">
        {[
          { key: 'general', label: 'عام وتشغيل' },
          { key: 'print', label: 'الطباعة' },
          { key: 'whatsapp', label: 'واتساب' },
          { key: 'telegram', label: 'Telegram' },
          { key: 'ai', label: 'Local AI' }
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as 'general' | 'print' | 'whatsapp' | 'telegram' | 'ai')}
            className={`rounded-xl px-4 py-2 text-sm font-bold transition ${activeTab === tab.key ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-200'}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <Suspense fallback={<div className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-sm text-slate-400">جارٍ تحميل قسم الإعدادات...</div>}>
        {activeTab === 'general' ? (
          <GeneralSettingsSection
            companyName={companyName}
            setCompanyName={setCompanyName}
            currency={currency}
            setCurrency={setCurrency}
            logoPath={logoPath}
            setLogoPath={setLogoPath}
            branchName={branchName}
            setBranchName={setBranchName}
            companyPhone={companyPhone}
            setCompanyPhone={setCompanyPhone}
            companyAddress={companyAddress}
            setCompanyAddress={setCompanyAddress}
            companyWebsite={companyWebsite}
            setCompanyWebsite={setCompanyWebsite}
            allowNegativeStock={allowNegativeStock}
            setAllowNegativeStock={setAllowNegativeStock}
            requireCustomerForReturn={requireCustomerForReturn}
            setRequireCustomerForReturn={setRequireCustomerForReturn}
            allowNegativeCashbox={allowNegativeCashbox}
            setAllowNegativeCashbox={setAllowNegativeCashbox}
            allowNegativeWallet={allowNegativeWallet}
            setAllowNegativeWallet={setAllowNegativeWallet}
            allowCustomerOverpayment={allowCustomerOverpayment}
            setAllowCustomerOverpayment={setAllowCustomerOverpayment}
            allowRepairOverpayment={allowRepairOverpayment}
            setAllowRepairOverpayment={setAllowRepairOverpayment}
            allowPurchaseOverpayment={allowPurchaseOverpayment}
            setAllowPurchaseOverpayment={setAllowPurchaseOverpayment}
            blockInactiveCustomerSales={blockInactiveCustomerSales}
            setBlockInactiveCustomerSales={setBlockInactiveCustomerSales}
            loyaltyEnabled={loyaltyEnabled}
            setLoyaltyEnabled={setLoyaltyEnabled}
            amountPerPoint={amountPerPoint}
            setAmountPerPoint={setAmountPerPoint}
            pointValue={pointValue}
            setPointValue={setPointValue}
            saveGeneralPending={saveGeneral.isPending}
            saveCompanyProfilePending={saveCompanyProfile.isPending}
            savePolicyPending={savePolicy.isPending}
            saveLoyaltyPending={saveLoyalty.isPending}
            onSaveGeneral={() => saveGeneral.mutate()}
            onSaveCompanyProfile={() => saveCompanyProfile.mutate()}
            onSavePolicy={() => savePolicy.mutate()}
            onSaveLoyalty={() => saveLoyalty.mutate()}
          />
        ) : null}

        {activeTab === 'print' ? (
          <PrintSettingsSection
            printers={printersQuery.data ?? []}
            printersLoading={printersQuery.isLoading}
            loyaltyOverview={loyaltyQuery.data}
            defaultPrinterName={defaultPrinterName}
            setDefaultPrinterName={setDefaultPrinterName}
            printSilent={printSilent}
            setPrintSilent={setPrintSilent}
            receiptFooterMessage={receiptFooterMessage}
            setReceiptFooterMessage={setReceiptFooterMessage}
            salePrintProfile={salePrintProfile}
            setSalePrintProfile={setSalePrintProfile}
            purchasePrintProfile={purchasePrintProfile}
            setPurchasePrintProfile={setPurchasePrintProfile}
            supplierPrintProfile={supplierPrintProfile}
            setSupplierPrintProfile={setSupplierPrintProfile}
            archivePrintProfile={archivePrintProfile}
            setArchivePrintProfile={setArchivePrintProfile}
            barcodeThermalProfile={barcodeThermalProfile}
            setBarcodeThermalProfile={setBarcodeThermalProfile}
            perfumePrintProfile={perfumePrintProfile}
            setPerfumePrintProfile={setPerfumePrintProfile}
            repairPrintProfile={repairPrintProfile}
            setRepairPrintProfile={setRepairPrintProfile}
            walletPrintProfile={walletPrintProfile}
            setWalletPrintProfile={setWalletPrintProfile}
            drawerPrintProfile={drawerPrintProfile}
            setDrawerPrintProfile={setDrawerPrintProfile}
            testPrintProfile={testPrintProfile}
            setTestPrintProfile={setTestPrintProfile}
            savePrintPending={savePrintConfig.isPending}
            testPrintPending={testPrint.isPending}
            onRefreshPrinters={() => printersQuery.refetch()}
            onSavePrintConfig={() => savePrintConfig.mutate()}
            onTestPrint={() => testPrint.mutate()}
          />
        ) : null}

        {activeTab === 'whatsapp' ? (
          <WhatsAppSettingsSection
            whatsAppEnabled={whatsAppEnabled}
            setWhatsAppEnabled={setWhatsAppEnabled}
            whatsAppAutoStart={whatsAppAutoStart}
            setWhatsAppAutoStart={setWhatsAppAutoStart}
            whatsAppHeadless={whatsAppHeadless}
            setWhatsAppHeadless={setWhatsAppHeadless}
            whatsAppSessionName={whatsAppSessionName}
            setWhatsAppSessionName={setWhatsAppSessionName}
            whatsAppBrowserPath={whatsAppBrowserPath}
            setWhatsAppBrowserPath={setWhatsAppBrowserPath}
            whatsAppTestPhone={whatsAppTestPhone}
            setWhatsAppTestPhone={setWhatsAppTestPhone}
            whatsAppTestMessage={whatsAppTestMessage}
            setWhatsAppTestMessage={setWhatsAppTestMessage}
            whatsAppBusy={whatsAppBusy}
            whatsAppStatus={whatsAppStatus}
            whatsAppTemplates={whatsAppTemplates}
            whatsAppLogs={whatsAppLogs}
            queueOverview={queueOverview}
            logSearch={logSearch}
            setLogSearch={setLogSearch}
            logStatus={logStatus}
            setLogStatus={setLogStatus}
            templateId={templateId}
            setTemplateId={setTemplateId}
            templateCode={templateCode}
            setTemplateCode={setTemplateCode}
            templateName={templateName}
            setTemplateName={setTemplateName}
            templateBody={templateBody}
            setTemplateBody={setTemplateBody}
            saveTemplatePending={saveTemplate.isPending}
            onSaveWhatsAppConfig={() => saveWhatsAppConfig.mutate()}
            onReconnect={() => reconnectWhatsApp.mutate()}
            onDisconnect={() => disconnectWhatsApp.mutate()}
            onSendTest={() => sendTest.mutate()}
            onProcessQueue={() => processQueue.mutate()}
            onSaveTemplate={() => saveTemplate.mutate()}
            onDeleteTemplate={(id) => deleteTemplate.mutate(id)}
            onCancelQueueItem={(id) => cancelQueueItem.mutate(id)}
            onRetryQueueItem={(id) => retryQueueItem.mutate(id)}
          />
        ) : null}
        {activeTab === 'telegram' ? (
          <TelegramSettingsSection />
        ) : null}
        {activeTab === 'ai' ? (
          <AiSettingsSection />
        ) : null}
      </Suspense>
    </ModuleShell>
  );
}
