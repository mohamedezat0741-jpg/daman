import { StatGrid } from '../../common/ModuleShell';
import type { LoyaltyOverview, PrinterDeviceInfo, PrintProfile } from '../../../../shared/types/ipc';

type PrintSettingsSectionProps = {
  printers: PrinterDeviceInfo[];
  printersLoading: boolean;
  loyaltyOverview?: LoyaltyOverview;
  defaultPrinterName: string;
  setDefaultPrinterName: (value: string) => void;
  printSilent: boolean;
  setPrintSilent: (value: boolean) => void;
  receiptFooterMessage: string;
  setReceiptFooterMessage: (value: string) => void;
  salePrintProfile: PrintProfile;
  setSalePrintProfile: (value: PrintProfile) => void;
  purchasePrintProfile: PrintProfile;
  setPurchasePrintProfile: (value: PrintProfile) => void;
  supplierPrintProfile: PrintProfile;
  setSupplierPrintProfile: (value: PrintProfile) => void;
  archivePrintProfile: PrintProfile;
  setArchivePrintProfile: (value: PrintProfile) => void;
  barcodeThermalProfile: PrintProfile;
  setBarcodeThermalProfile: (value: PrintProfile) => void;
  perfumePrintProfile: PrintProfile;
  setPerfumePrintProfile: (value: PrintProfile) => void;
  repairPrintProfile: PrintProfile;
  setRepairPrintProfile: (value: PrintProfile) => void;
  walletPrintProfile: PrintProfile;
  setWalletPrintProfile: (value: PrintProfile) => void;
  drawerPrintProfile: PrintProfile;
  setDrawerPrintProfile: (value: PrintProfile) => void;
  testPrintProfile: PrintProfile;
  setTestPrintProfile: (value: PrintProfile) => void;
  savePrintPending: boolean;
  testPrintPending: boolean;
  onRefreshPrinters: () => void;
  onSavePrintConfig: () => void;
  onTestPrint: () => void;
};

export function PrintSettingsSection(props: PrintSettingsSectionProps) {
  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">مركز الطباعة</h3>
            <p className="text-xs text-slate-500">تحكم فعلي في الطابعة الافتراضية ونوع الورق لكل قسم بدل التخمين العشوائي.</p>
          </div>
          <button onClick={props.onRefreshPrinters} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">تحديث الطابعات</button>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.defaultPrinterName} onChange={(e) => props.setDefaultPrinterName(e.target.value)}>
            <option value="">الطابعة الافتراضية للنظام</option>
            {props.printers.map((printer) => <option key={printer.name} value={printer.name}>{printer.displayName}{printer.isDefault ? ' — افتراضي' : ''}</option>)}
          </select>
          <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm"><input type="checkbox" checked={props.printSilent} onChange={(e) => props.setPrintSilent(e.target.checked)} /> طباعة صامتة</label>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.salePrintProfile} onChange={(e) => props.setSalePrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal58">فواتير البيع: حراري 58</option><option value="thermal80">فواتير البيع: حراري 80</option><option value="A4">فواتير البيع: A4</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.purchasePrintProfile} onChange={(e) => props.setPurchasePrintProfile(e.target.value as PrintProfile)}>
            <option value="A4">المشتريات: A4</option><option value="thermal80">المشتريات: حراري 80</option><option value="thermal58">المشتريات: حراري 58</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.supplierPrintProfile} onChange={(e) => props.setSupplierPrintProfile(e.target.value as PrintProfile)}>
            <option value="A4">كشف المورد: A4</option><option value="thermal80">كشف المورد: حراري 80</option><option value="thermal58">كشف المورد: حراري 58</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.archivePrintProfile} onChange={(e) => props.setArchivePrintProfile(e.target.value as PrintProfile)}>
            <option value="A4">الأرشيف: A4</option><option value="thermal80">الأرشيف: حراري 80</option><option value="thermal58">الأرشيف: حراري 58</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.barcodeThermalProfile} onChange={(e) => props.setBarcodeThermalProfile(e.target.value as PrintProfile)}>
            <option value="thermal80">باركود حراري: 80</option><option value="thermal58">باركود حراري: 58</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.perfumePrintProfile} onChange={(e) => props.setPerfumePrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal58">ليبل عطور: 58</option><option value="thermal80">ليبل عطور: 80</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.repairPrintProfile} onChange={(e) => props.setRepairPrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal80">الصيانة: 80</option><option value="thermal58">الصيانة: 58</option><option value="A4">الصيانة: A4</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.walletPrintProfile} onChange={(e) => props.setWalletPrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal80">تحويل المحافظ: 80</option><option value="thermal58">تحويل المحافظ: 58</option><option value="A4">تحويل المحافظ: A4</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.drawerPrintProfile} onChange={(e) => props.setDrawerPrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal80">تسوية الدرج: 80</option><option value="thermal58">تسوية الدرج: 58</option><option value="A4">تسوية الدرج: A4</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.testPrintProfile} onChange={(e) => props.setTestPrintProfile(e.target.value as PrintProfile)}>
            <option value="thermal80">اختبار: حراري 80</option><option value="thermal58">اختبار: حراري 58</option><option value="A4">اختبار: A4</option>
          </select>
          <textarea className="min-h-24 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 xl:col-span-2" value={props.receiptFooterMessage} onChange={(e) => props.setReceiptFooterMessage(e.target.value)} placeholder="رسالة أسفل الإيصال" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={props.savePrintPending} onClick={props.onSavePrintConfig} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ إعدادات الطباعة</button>
          <button disabled={props.testPrintPending} onClick={props.onTestPrint} className="rounded-xl border border-slate-700 px-4 py-2 font-bold">طباعة صفحة اختبار</button>
        </div>
        <div className="mt-4 text-xs text-slate-500">{props.printersLoading ? 'جارٍ تحميل الطابعات...' : `عدد الطابعات المكتشفة: ${props.printers.length}`}</div>
      </div>

      <div>
        <h3 className="mb-3 text-lg font-bold">ملخص الولاء</h3>
        <StatGrid items={[
          { label: 'عملاء لديهم نقاط', value: props.loyaltyOverview?.customerCount ?? 0 },
          { label: 'إجمالي النقاط', value: props.loyaltyOverview?.totalPoints ?? 0 },
          { label: 'المستحقة كرصيد', value: props.loyaltyOverview?.totalBalance ?? 0 },
          { label: 'متوسط النقاط', value: props.loyaltyOverview?.averagePoints ?? 0 }
        ]} />
      </div>
    </div>
  );
}
