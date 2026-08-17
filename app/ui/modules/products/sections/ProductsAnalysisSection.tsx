import type { ProductImportAnalysis } from '@shared/types/ipc';
import { formatCount, formatMoney, getIssueCount } from '../shared';

export function ProductsAnalysisSection({ analysis }: { analysis: ProductImportAnalysis }) {
  const issueCount = getIssueCount(analysis);

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-xl font-bold">نتيجة فحص ملفات الاستيراد</h3>
          <p className="text-sm text-slate-400">الفحص الحالي يكشف الصفوف الشاذة والتكرارات والتعارضات قبل إدخال أي شيء إلى قاعدة البيانات.</p>
        </div>
        <div className={`rounded-xl px-4 py-3 text-sm font-semibold ${analysis.readyToImport ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'}`}>
          {analysis.readyToImport ? 'الملفات جاهزة للاستيراد' : 'الملفات غير جاهزة بعد'}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-center">
          <div className="text-xs text-slate-400">عدد الملفات</div>
          <div className="text-xl font-bold">{formatCount(analysis.totals.filesCount)}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-center">
          <div className="text-xs text-slate-400">الصفوف المكتشفة</div>
          <div className="text-xl font-bold">{formatCount(analysis.totals.rowsDetected)}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-center">
          <div className="text-xs text-slate-400">الصفوف الصالحة</div>
          <div className="text-xl font-bold text-emerald-300">{formatCount(analysis.totals.validRows)}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-center">
          <div className="text-xs text-slate-400">المشكلات المرصودة</div>
          <div className="text-xl font-bold text-rose-300">{formatCount(issueCount)}</div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-slate-800">
          <div className="border-b border-slate-800 bg-slate-950 px-4 py-3 font-semibold">تفصيل الملفات</div>
          <table className="min-w-full text-sm">
            <thead className="bg-slate-950 text-slate-400">
              <tr>
                <th className="px-3 py-3 text-right">الملف</th>
                <th className="px-3 py-3 text-right">القسم</th>
                <th className="px-3 py-3 text-right">الصفوف</th>
                <th className="px-3 py-3 text-right">الصالح</th>
                <th className="px-3 py-3 text-right">المشكلات</th>
              </tr>
            </thead>
            <tbody>
              {analysis.files.map((file) => (
                <tr key={file.fileName} className="border-t border-slate-800">
                  <td className="px-3 py-3">{file.fileName}</td>
                  <td className="px-3 py-3">{file.sectionName}</td>
                  <td className="px-3 py-3">{formatCount(file.rowsDetected)}</td>
                  <td className="px-3 py-3 text-emerald-300">{formatCount(file.validRows)}</td>
                  <td className="px-3 py-3 text-rose-300">{formatCount(file.issuesCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-800">
          <div className="border-b border-slate-800 bg-slate-950 px-4 py-3 font-semibold">معاينة الصفوف الصالحة</div>
          <table className="min-w-full text-sm">
            <thead className="bg-slate-950 text-slate-400">
              <tr>
                <th className="px-3 py-3 text-right">الملف / الصف</th>
                <th className="px-3 py-3 text-right">SKU</th>
                <th className="px-3 py-3 text-right">الاسم</th>
                <th className="px-3 py-3 text-right">الكمية</th>
                <th className="px-3 py-3 text-right">السعر</th>
              </tr>
            </thead>
            <tbody>
              {analysis.rowsPreview.map((row, index) => (
                <tr key={`${row.sku}-${index}`} className="border-t border-slate-800">
                  <td className="px-3 py-3 text-xs text-slate-400">{row.sourceFile} / {row.sourceRow}</td>
                  <td className="px-3 py-3 font-mono text-xs">{row.sku}</td>
                  <td className="px-3 py-3">{row.name}</td>
                  <td className="px-3 py-3">{formatCount(row.quantity)}</td>
                  <td className="px-3 py-3">{formatMoney(row.retailPrice)}</td>
                </tr>
              ))}
              {!analysis.rowsPreview.length ? <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">لا توجد صفوف صالحة للمعاينة.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h4 className="mb-3 font-semibold">الصفوف الشاذة</h4>
          <div className="space-y-2 text-sm">
            {analysis.issuesPreview.map((issue, index) => (
              <div key={`${issue.sourceFile}-${issue.rowNumber}-${index}`} className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-3">
                <div className="font-semibold text-rose-300">{issue.reason}</div>
                <div className="text-xs text-slate-400">{issue.sourceFile} / الصف {issue.rowNumber}</div>
                <div className="mt-1 text-slate-300">{issue.preview || 'بدون معاينة'}</div>
              </div>
            ))}
            {!analysis.issuesPreview.length ? <div className="text-sm text-slate-500">لا توجد صفوف شاذة في العينة المعروضة.</div> : null}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div>
            <h4 className="mb-2 font-semibold">تكرار SKU داخل الملفات</h4>
            <div className="space-y-2 text-sm">
              {analysis.duplicatesPreview.sku.map((item) => (
                <div key={item.value} className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
                  <span className="font-mono text-xs">{item.value}</span>
                  <span className="mr-2 text-slate-400">مكرر {formatCount(item.count)} مرات</span>
                </div>
              ))}
              {!analysis.duplicatesPreview.sku.length ? <div className="text-slate-500">لا يوجد تكرار SKU.</div> : null}
            </div>
          </div>
          <div>
            <h4 className="mb-2 font-semibold">تكرار باركود داخل الملفات</h4>
            <div className="space-y-2 text-sm">
              {analysis.duplicatesPreview.barcode.map((item) => (
                <div key={item.value} className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
                  <span className="font-mono text-xs">{item.value}</span>
                  <span className="mr-2 text-slate-400">مكرر {formatCount(item.count)} مرات</span>
                </div>
              ))}
              {!analysis.duplicatesPreview.barcode.length ? <div className="text-slate-500">لا يوجد تكرار باركود.</div> : null}
            </div>
          </div>
          <div>
            <h4 className="mb-2 font-semibold">تعارض مع البيانات الحالية</h4>
            <div className="space-y-2 text-sm">
              {analysis.conflictsPreview.skuWithDifferentBarcode.map((item) => (
                <div key={`sku-${item.sku}`} className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
                  <div>SKU <span className="font-mono text-xs">{item.sku}</span> له باركود مختلف.</div>
                  <div className="text-xs text-slate-400">الحالي: {item.existingBarcode || '-'} / الوارد: {item.incomingBarcode || '-'}</div>
                </div>
              ))}
              {analysis.conflictsPreview.barcodeOwnedByAnotherSku.map((item) => (
                <div key={`barcode-${item.barcode}-${item.incomingSku}`} className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
                  <div>الباركود <span className="font-mono text-xs">{item.barcode}</span> مملوك حاليًا لـ <span className="font-mono text-xs">{item.existingSku}</span>.</div>
                  <div className="text-xs text-slate-400">SKU الوارد: {item.incomingSku}</div>
                </div>
              ))}
              {!analysis.conflictsPreview.skuWithDifferentBarcode.length && !analysis.conflictsPreview.barcodeOwnedByAnotherSku.length ? <div className="text-slate-500">لا توجد تعارضات مع البيانات الحالية.</div> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
