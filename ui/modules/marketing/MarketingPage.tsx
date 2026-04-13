import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell } from '../common/ModuleShell';
import { useAuth } from '@ui/auth/AuthContext';

type SegmentBuilder = {
  customerType: string;
  tag: string;
  minBalance: string;
  minPoints: string;
  onlyPositiveBalance: boolean;
  productNames: string[];
};

type CampaignRow = {
  id: string;
  name: string;
  status: 'draft' | 'ready' | 'completed' | string;
  templateName?: string;
  logsCount?: number;
  queuedCount?: number;
  sentCount?: number;
  failedCount?: number;
  createdAt?: string;
};

type TemplateRow = {
  id: string;
  code?: string;
  name: string;
  bodyText?: string;
};

type AudienceEstimate = {
  audienceCount: number;
  sample: Array<{
    id: string;
    name: string;
    balance: number;
    loyaltyPoints: number;
    whatsapp: string;
  }>;
};

const emptyBuilder: SegmentBuilder = {
  customerType: '',
  tag: '',
  minBalance: '0',
  minPoints: '0',
  onlyPositiveBalance: false,
  productNames: []
};

function normalizeCampaignPayload(data: any): { campaigns: CampaignRow[]; templates: TemplateRow[] } {
  return {
    campaigns: Array.isArray(data?.campaigns) ? data.campaigns : [],
    templates: Array.isArray(data?.templates) ? data.templates : []
  };
}

export function MarketingPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [builder, setBuilder] = useState<SegmentBuilder>(emptyBuilder);
  const [segmentJson, setSegmentJson] = useState(JSON.stringify({ audience: 'customers' }, null, 2));
  const [statusMessage, setStatusMessage] = useState('');

  const campaignsQuery = useQuery({
    queryKey: ['campaigns'],
    queryFn: async () => {
      const result = await window.daman.listCampaigns();
      if (!result.ok) throw new Error(result.error);
      return normalizeCampaignPayload(result.data);
    }
  });

  const productsQuery = useQuery({
    queryKey: ['marketing-products'],
    queryFn: async () => {
      const result = await window.daman.listProducts('');
      if (!result.ok) throw new Error(result.error);
      return Array.isArray(result.data) ? result.data : [];
    }
  });

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const templates = campaignsQuery.data?.templates ?? [];
  const featuredProducts = (productsQuery.data ?? []).filter((row: any) => row?.imagePath).slice(0, 12);

  useEffect(() => {
    if (!templateId && templates[0]?.id) setTemplateId(String(templates[0].id));
  }, [templateId, templates]);

  useEffect(() => {
    setSegmentJson(JSON.stringify({
      audience: 'customers',
      customerType: builder.customerType || undefined,
      tag: builder.tag || undefined,
      minBalance: Number(builder.minBalance || 0),
      minPoints: Number(builder.minPoints || 0),
      onlyPositiveBalance: builder.onlyPositiveBalance ? 1 : 0,
      productNames: builder.productNames
    }, null, 2));
  }, [builder]);

  const audienceEstimateQuery = useQuery({
    queryKey: ['marketing-audience', segmentJson],
    queryFn: async () => {
      const result = await window.daman.estimateCampaignAudience(segmentJson);
      if (!result.ok) throw new Error(result.error);
      return {
        audienceCount: Number(result.data?.audienceCount ?? 0),
        sample: Array.isArray(result.data?.sample) ? result.data.sample : []
      } as AudienceEstimate;
    }
  });

  const selectedTemplate = templates.find((row) => row.id === templateId);
  const templatePreview = useMemo(() => {
    const body = String(selectedTemplate?.bodyText || '');
    return body
      .replace(/{{\s*name\s*}}/g, 'محمد')
      .replace(/{{\s*balance\s*}}/g, '1250.00')
      .replace(/{{\s*points\s*}}/g, '42')
      .replace(/{{\s*campaign\s*}}/g, name || 'حملة تجريبية')
      .replace(/{{\s*products\s*}}/g, builder.productNames.join('، ') || 'منتجات مختارة');
  }, [builder.productNames, name, selectedTemplate?.bodyText]);

  const createCampaign = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.createCampaign({ name, templateId, segmentJson, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setName('');
      setBuilder(emptyBuilder);
      setStatusMessage('تم إنشاء الحملة كمسودة. راجع الجمهور ثم نفذ الحملة.');
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const updateCampaign = useMutation({
    mutationFn: async (payload: { campaignId: string; status: string }) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.updateCampaignStatus({ ...payload, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatusMessage('تم تحديث حالة الحملة.');
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const executeCampaign = useMutation({
    mutationFn: async (campaignId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.executeCampaign({ campaignId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data as { audienceCount?: number };
    },
    onSuccess: (result) => {
      setStatusMessage(`تم تنفيذ الحملة على ${result.audienceCount ?? 0} عميل وإضافة الرسائل إلى طابور واتساب.`);
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const toggleProduct = (nameValue: string) => {
    setBuilder((current) => ({
      ...current,
      productNames: current.productNames.includes(nameValue)
        ? current.productNames.filter((value) => value !== nameValue)
        : [...current.productNames, nameValue].slice(0, 6)
    }));
  };

  const campaignRows = campaigns.map((campaign) => [
    campaign.name,
    campaign.templateName || '—',
    campaign.status === 'draft' ? 'مسودة' : campaign.status === 'ready' ? 'جاهزة' : campaign.status === 'completed' ? 'مكتملة' : campaign.status,
    Number(campaign.logsCount ?? 0),
    Number(campaign.queuedCount ?? 0),
    Number(campaign.sentCount ?? 0),
    Number(campaign.failedCount ?? 0),
    <div key={campaign.id} className="flex flex-wrap gap-2">
      <button onClick={() => updateCampaign.mutate({ campaignId: campaign.id, status: 'ready' })} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">جاهزة</button>
      <button onClick={() => updateCampaign.mutate({ campaignId: campaign.id, status: 'draft' })} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">مسودة</button>
      <button onClick={() => executeCampaign.mutate(campaign.id)} className="rounded-lg bg-emerald-600 px-2 py-1 text-xs text-white">تنفيذ</button>
    </div>
  ]);

  return (
    <ModuleShell title="التسويق" subtitle="بناء شريحة واضح، معاينة جمهور، وتنفيذ حملة واتساب ثابت وآمن.">
      <StatGrid items={[
        { label: 'عدد الحملات', value: campaigns.length },
        { label: 'عدد القوالب', value: templates.length },
        { label: 'الحملات الجاهزة', value: campaigns.filter((row) => row.status === 'ready').length },
        { label: 'الجمهور المتوقع الآن', value: audienceEstimateQuery.isFetching ? '...' : (audienceEstimateQuery.data?.audienceCount ?? 0) }
      ]} />

      {(campaignsQuery.error || productsQuery.error || audienceEstimateQuery.error) ? (
        <div className="mb-5">
          <AlertPanel tone="error">
            تعذر تحميل جزء من بيانات التسويق. السبب: {String((campaignsQuery.error || productsQuery.error || audienceEstimateQuery.error) instanceof Error ? (campaignsQuery.error || productsQuery.error || audienceEstimateQuery.error).message : 'خطأ غير معروف')}
          </AlertPanel>
        </div>
      ) : null}
      {statusMessage ? <div className="mb-5"><AlertPanel tone="success">{statusMessage}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" placeholder="اسم الحملة" value={name} onChange={(e) => setName(e.target.value)} />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 md:col-span-2" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.length ? templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>) : <option value="">لا توجد قوالب</option>}
            </select>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={builder.customerType} onChange={(e) => setBuilder((current) => ({ ...current, customerType: e.target.value }))}>
              <option value="">كل التصنيفات</option>
              <option value="vip">VIP</option>
              <option value="wholesale">جملة</option>
              <option value="retail">قطاعي</option>
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="وسم العميل" value={builder.tag} onChange={(e) => setBuilder((current) => ({ ...current, tag: e.target.value }))} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="أقل رصيد" value={builder.minBalance} onChange={(e) => setBuilder((current) => ({ ...current, minBalance: e.target.value }))} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="أقل نقاط" value={builder.minPoints} onChange={(e) => setBuilder((current) => ({ ...current, minPoints: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={builder.onlyPositiveBalance} onChange={(e) => setBuilder((current) => ({ ...current, onlyPositiveBalance: e.target.checked }))} /> فقط العملاء أصحاب رصيد موجب</label>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold">المنتجات المختارة</h3>
              <span className="text-xs text-slate-500">{builder.productNames.length} منتج</span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {featuredProducts.map((product: any) => {
                const selected = builder.productNames.includes(product.name);
                return (
                  <button key={product.id} onClick={() => toggleProduct(product.name)} className={`rounded-2xl border p-3 text-right transition ${selected ? 'border-emerald-600 bg-emerald-950/10' : 'border-slate-800 bg-slate-950 hover:border-slate-600'}`}>
                    <div className="flex items-start gap-3">
                      <img src={product.imagePath} alt={product.name} className="h-16 w-16 rounded-xl border border-slate-800 object-cover" />
                      <div>
                        <div className="font-bold">{product.name}</div>
                        <div className="mt-1 text-xs text-slate-500">{product.sku}</div>
                        <div className="mt-2 text-xs text-emerald-300">{selected ? 'محدد داخل الحملة' : 'اضغط للإضافة'}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
              {!featuredProducts.length ? <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 p-6 text-center text-slate-500 md:col-span-2 xl:col-span-3">حتى 6 منتجات مع صورها</div> : null}
            </div>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-bold">عينة من الجمهور المتوقع</h3>
              <span className="text-sm text-emerald-300">{audienceEstimateQuery.data?.audienceCount ?? 0} عميل</span>
            </div>
            <div className="space-y-2">
              {(audienceEstimateQuery.data?.sample ?? []).map((row) => (
                <div key={row.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                  <div className="font-bold text-emerald-300">{row.name}</div>
                  <div className="text-slate-400">الرصيد: {Number(row.balance || 0).toFixed(2)} • النقاط: {Number(row.loyaltyPoints || 0)} • {row.whatsapp}</div>
                </div>
              ))}
              {!audienceEstimateQuery.data?.sample?.length ? <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 p-6 text-center text-slate-500">لا توجد عينة مطابقة للشريحة الحالية.</div> : null}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-2 font-bold">الشريحة الناتجة</h3>
            <textarea className="min-h-44 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs" value={segmentJson} onChange={(e) => setSegmentJson(e.target.value)} />
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-2 font-bold">معاينة الرسالة</h3>
            <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm leading-7 text-slate-200">{templatePreview || 'اختر قالبًا لعرض المعاينة.'}</div>
          </div>
          <button disabled={createCampaign.isPending || !name.trim() || !templateId} onClick={() => createCampaign.mutate()} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white disabled:opacity-50">{createCampaign.isPending ? 'جارٍ إنشاء الحملة...' : 'إنشاء حملة'}</button>
        </div>
      </div>

      <TableShell headers={['الاسم', 'القالب', 'الحالة', 'السجلات', 'في الطابور', 'تم الإرسال', 'فشل', 'إجراءات']} emptyText="لا توجد حملات حتى الآن" rows={campaignRows} />
    </ModuleShell>
  );
}
