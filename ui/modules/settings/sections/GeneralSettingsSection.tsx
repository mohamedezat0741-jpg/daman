import type { Dispatch, SetStateAction } from 'react';

export type GeneralSettingsSectionProps = {
  companyName: string;
  setCompanyName: Dispatch<SetStateAction<string>>;
  currency: string;
  setCurrency: Dispatch<SetStateAction<string>>;
  logoPath: string;
  setLogoPath: Dispatch<SetStateAction<string>>;
  branchName: string;
  setBranchName: Dispatch<SetStateAction<string>>;
  companyPhone: string;
  setCompanyPhone: Dispatch<SetStateAction<string>>;
  companyAddress: string;
  setCompanyAddress: Dispatch<SetStateAction<string>>;
  companyWebsite: string;
  setCompanyWebsite: Dispatch<SetStateAction<string>>;
  allowNegativeStock: boolean;
  setAllowNegativeStock: Dispatch<SetStateAction<boolean>>;
  requireCustomerForReturn: boolean;
  setRequireCustomerForReturn: Dispatch<SetStateAction<boolean>>;
  allowNegativeCashbox: boolean;
  setAllowNegativeCashbox: Dispatch<SetStateAction<boolean>>;
  allowNegativeWallet: boolean;
  setAllowNegativeWallet: Dispatch<SetStateAction<boolean>>;
  allowCustomerOverpayment: boolean;
  setAllowCustomerOverpayment: Dispatch<SetStateAction<boolean>>;
  allowRepairOverpayment: boolean;
  setAllowRepairOverpayment: Dispatch<SetStateAction<boolean>>;
  allowPurchaseOverpayment: boolean;
  setAllowPurchaseOverpayment: Dispatch<SetStateAction<boolean>>;
  blockInactiveCustomerSales: boolean;
  setBlockInactiveCustomerSales: Dispatch<SetStateAction<boolean>>;
  loyaltyEnabled: boolean;
  setLoyaltyEnabled: Dispatch<SetStateAction<boolean>>;
  amountPerPoint: string;
  setAmountPerPoint: Dispatch<SetStateAction<string>>;
  pointValue: string;
  setPointValue: Dispatch<SetStateAction<string>>;
  saveGeneralPending: boolean;
  saveCompanyProfilePending: boolean;
  savePolicyPending: boolean;
  saveLoyaltyPending: boolean;
  onSaveGeneral: () => void;
  onSaveCompanyProfile: () => void;
  onSavePolicy: () => void;
  onSaveLoyalty: () => void;
};

export function GeneralSettingsSection(props: GeneralSettingsSectionProps) {
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-4 text-lg font-bold">الإعدادات العامة</h3>
        <div className="grid gap-3">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.companyName} onChange={(e) => props.setCompanyName(e.target.value)} placeholder="اسم الشركة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.currency} onChange={(e) => props.setCurrency(e.target.value)} placeholder="العملة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.branchName} onChange={(e) => props.setBranchName(e.target.value)} placeholder="اسم الفرع للطباعة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.companyPhone} onChange={(e) => props.setCompanyPhone(e.target.value)} placeholder="هاتف الشركة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={props.companyAddress} onChange={(e) => props.setCompanyAddress(e.target.value)} placeholder="العنوان" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={props.logoPath} onChange={(e) => props.setLogoPath(e.target.value)} placeholder="مسار اللوجو المحلي (اختياري)" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="رابط الموقع (يستخدم في QR أسفل الإيصال)" value={props.companyWebsite} onChange={(e) => props.setCompanyWebsite(e.target.value)} />
          <div className="flex gap-2 md:col-span-2">
            <button disabled={props.saveGeneralPending} onClick={props.onSaveGeneral} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ العام</button>
            <button disabled={props.saveCompanyProfilePending} onClick={props.onSaveCompanyProfile} className="rounded-xl border border-slate-700 px-4 py-2 font-bold">حفظ هوية الطباعة</button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-2 text-lg font-bold">قواعد التشغيل</h3>
        <p className="mb-4 text-xs text-slate-500">هذه القواعد هي طبقة الإلزام الفعلية. تشغيلها أو إيقافها يغير سلوك البيع والتحصيل والسداد والخزن مباشرة.</p>
        <div className="grid gap-3 text-sm text-slate-300 md:grid-cols-2">
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowNegativeStock} onChange={(e) => props.setAllowNegativeStock(e.target.checked)} /> السماح بالمخزون السالب</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.requireCustomerForReturn} onChange={(e) => props.setRequireCustomerForReturn(e.target.checked)} /> إلزام العميل في المرتجع</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowNegativeCashbox} onChange={(e) => props.setAllowNegativeCashbox(e.target.checked)} /> السماح برصيد خزنة سالب</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowNegativeWallet} onChange={(e) => props.setAllowNegativeWallet(e.target.checked)} /> السماح برصيد محفظة سالب</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowCustomerOverpayment} onChange={(e) => props.setAllowCustomerOverpayment(e.target.checked)} /> السماح بسداد عميل فوق المديونية</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowRepairOverpayment} onChange={(e) => props.setAllowRepairOverpayment(e.target.checked)} /> السماح بدفعات صيانة فوق المتبقي</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.allowPurchaseOverpayment} onChange={(e) => props.setAllowPurchaseOverpayment(e.target.checked)} /> السماح بسداد شراء فوق المتبقي</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={props.blockInactiveCustomerSales} onChange={(e) => props.setBlockInactiveCustomerSales(e.target.checked)} /> منع البيع لعميل غير نشط</label>
          <div className="flex justify-end md:col-span-2"><button disabled={props.savePolicyPending} onClick={props.onSavePolicy} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ القواعد</button></div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-4 text-lg font-bold">الولاء</h3>
        <div className="grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={props.loyaltyEnabled} onChange={(e) => props.setLoyaltyEnabled(e.target.checked)} /> تفعيل الولاء</label>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={props.amountPerPoint} onChange={(e) => props.setAmountPerPoint(e.target.value)} placeholder="قيمة الشراء لكل نقطة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" step="0.01" value={props.pointValue} onChange={(e) => props.setPointValue(e.target.value)} placeholder="قيمة النقطة" />
          <button disabled={props.saveLoyaltyPending} onClick={props.onSaveLoyalty} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ</button>
        </div>
      </div>
    </div>
  );
}
