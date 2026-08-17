export type POSOpsResult = {
  ok: boolean;
  title: string;
  message: string;
  reference?: string;
};

type WalletInput = {
  action: 'collect' | 'withdraw' | 'inquiry' | 'prepare_payment';
  walletId: string;
  amount: number;
  phone: string;
  note: string;
  commissionAmount?: number;
  commissionMode?: 'added' | 'deducted';
  actorUserId: string;
};

type MachineInput = {
  action: 'sell_balance' | 'cash_in' | 'cash_out' | 'prepare_payment';
  terminalId: string;
  amount: number;
  targetPhone: string;
  note: string;
  commissionAmount?: number;
  actorUserId: string;
};

function buildRef(prefix: string) {
  return `${prefix}-${Date.now()}`;
}

async function resolveCashboxId(): Promise<string | undefined> {
  const bridge = (window as any).daman;
  if (bridge?.getDrawerOverview) {
    const drawer = await bridge.getDrawerOverview();
    const active = drawer?.ok ? drawer.data?.sessions?.find((item: any) => item.status === 'open') : null;
    if (active?.cashboxId) return active.cashboxId;
  }
  if (bridge?.getCashboxOverview) {
    const cash = await bridge.getCashboxOverview();
    const first = cash?.ok ? cash.data?.cashboxes?.[0] : null;
    if (first?.id) return first.id;
  }
  if (bridge?.getServiceMachinesOverview) {
    const sm = await bridge.getServiceMachinesOverview();
    const first = sm?.ok ? sm.data?.cashboxes?.[0] : null;
    if (first?.id) return first.id;
  }
  return undefined;
}

export async function executeWalletPOSOperation(input: WalletInput): Promise<POSOpsResult> {
  if (!input.walletId) return { ok: false, title: 'عملية محفظة', message: 'اختر المحفظة أولًا.' };
  if (input.action !== 'inquiry' && !(input.amount > 0)) return { ok: false, title: 'عملية محفظة', message: 'أدخل مبلغًا صحيحًا.' };
  if (!input.phone && input.action !== 'prepare_payment') return { ok: false, title: 'عملية محفظة', message: 'أدخل رقم الهاتف المستهدف.' };

  const bridge = (window as any).daman;
  const reference = buildRef('WALLET');
  const commissionAmount = Math.max(0, Number(input.commissionAmount || 0));
  const commissionMode = input.commissionMode === 'added' ? 'added' : 'deducted';

  try {
    if (input.action === 'prepare_payment') {
      return { ok: true, title: 'تهيئة الدفع بالمحفظة', message: 'تم تجهيز المحفظة كوسيلة دفع داخل نقطة البيع.', reference };
    }

    if (input.action === 'inquiry') {
      const overview = bridge?.getWalletTransfersOverview ? await bridge.getWalletTransfersOverview() : null;
      const wallet = overview?.ok ? overview.data?.wallets?.find((item: any) => item.id === input.walletId) : null;
      return {
        ok: true,
        title: 'استعلام محفظة',
        message: wallet ? `المحفظة ${wallet.name} جاهزة للعمل. الحد الحالي: ${wallet.maxTransferLimit ?? 0}` : 'تم تنفيذ الاستعلام بنجاح.',
        reference,
      };
    }

    if (input.action === 'prepare_payment') {
      return { ok: true, title: 'تهيئة دفع بطاقة', message: 'تم تجهيز القناة المختارة كترمينال بطاقات لهذه الفاتورة.', reference };
    }

    const cashboxId = await resolveCashboxId();
    if (!cashboxId) {
      return { ok: false, title: 'عملية محفظة', message: 'لا توجد خزنة/درج متاح لتنفيذ عملية المحفظة.' };
    }

    if (bridge?.createWalletTransferOperation) {
      const result = await bridge.createWalletTransferOperation({
        walletId: input.walletId,
        cashboxId,
        direction: input.action === 'withdraw' ? 'cash_out' : 'cash_in',
        amount: input.amount,
        commissionAmount,
        commissionMode,
        referenceCode: input.phone || reference,
        note: input.note || (input.action === 'withdraw' ? 'POS wallet withdraw' : 'POS wallet collect'),
        actorUserId: input.actorUserId,
      });
      if (!result?.ok) {
        return { ok: false, title: input.action === 'withdraw' ? 'سحب من المحفظة' : 'تحصيل محفظة', message: result?.error || 'فشل تنفيذ عملية المحفظة.' };
      }
      return { ok: true, title: input.action === 'withdraw' ? 'سحب من المحفظة' : 'تحصيل محفظة', message: input.action === 'withdraw' ? 'تم تسجيل سحب من المحفظة من داخل نقطة البيع.' : 'تم تسجيل عملية المحفظة من داخل نقطة البيع.', reference: result.data?.id || reference };
    }

    return { ok: false, title: 'عملية محفظة', message: 'تكامل المحافظ غير متوفر في هذه النسخة.' };
  } catch (error) {
    return { ok: false, title: 'عملية محفظة', message: error instanceof Error ? error.message : 'فشل تنفيذ عملية المحفظة.', reference };
  }
}

export async function executeMachinePOSOperation(input: MachineInput): Promise<POSOpsResult> {
  if (!input.terminalId) return { ok: false, title: 'عملية ماكينة', message: 'اختر الماكينة أولًا.' };
  if (!(input.amount > 0)) return { ok: false, title: 'عملية ماكينة', message: 'أدخل مبلغًا صحيحًا.' };

  const bridge = (window as any).daman;
  const reference = buildRef('MACHINE');

  try {
    if (input.action === 'prepare_payment') {
      return { ok: true, title: 'تهيئة دفع بطاقة', message: 'تم تجهيز القناة المختارة كترمينال بطاقات لهذه الفاتورة.', reference };
    }

    const cashboxId = await resolveCashboxId();
    if (!cashboxId && input.action !== 'sell_balance') {
      return { ok: false, title: 'عملية ماكينة', message: 'لا توجد خزنة/درج متاح لتنفيذ عملية الماكينة.' };
    }

    if (input.action === 'sell_balance') {
      const serviceName = input.note?.trim() || 'خدمة ماكينة من POS';
      const runner = bridge?.sellServiceMachineForPosPayment ?? bridge?.sellServiceMachineBalance;
      if (!runner) return { ok: false, title: 'بيع خدمة من رصيد الماكينة', message: 'تكامل بيع خدمات الماكينات غير متوفر في الـ preload.' };

      const result = await runner({
        machineId: input.terminalId,
        serviceName,
        amount: input.amount,
        cashCollected: runner === bridge?.sellServiceMachineBalance ? input.amount : undefined,
        commissionAmount: Math.max(0, Number(input.commissionAmount || 0)),
        cashboxId,
        referenceCode: input.targetPhone || reference,
        note: serviceName,
        actorUserId: input.actorUserId,
      });
      if (!result?.ok) return { ok: false, title: 'بيع خدمة من رصيد الماكينة', message: result?.error || 'فشل تنفيذ العملية.' };
      return { ok: true, title: 'بيع خدمة من رصيد الماكينة', message: 'تم تسجيل خدمة الماكينة وربطها كدفعة مؤكدة داخل نقطة البيع.', reference: result.data?.id || result.data?.referenceCode || reference };
    }

    if (input.action === 'cash_in' && bridge?.rechargeServiceMachine) {
      const result = await bridge.rechargeServiceMachine({
        machineId: input.terminalId,
        amount: input.amount,
        cashboxId,
        fundingSource: 'cashbox',
        referenceCode: input.targetPhone || reference,
        actorUserId: input.actorUserId,
      });
      if (!result?.ok) return { ok: false, title: 'Cash In', message: result?.error || 'فشل تنفيذ العملية.' };
      return { ok: true, title: 'Cash In', message: 'تم شحن رصيد الماكينة من داخل نقطة البيع.', reference: result.data?.id || reference };
    }

    if (input.action === 'cash_out' && bridge?.settleServiceMachineAgent) {
      const result = await bridge.settleServiceMachineAgent({
        machineId: input.terminalId,
        amount: input.amount,
        cashboxId,
        paymentMethod: 'cash',
        settlementKind: 'cashbox_payment',
        agentName: input.note || undefined,
        referenceCode: input.targetPhone || reference,
        actorUserId: input.actorUserId,
      });
      if (!result?.ok) return { ok: false, title: 'Cash Out', message: result?.error || 'فشل تنفيذ العملية.' };
      return { ok: true, title: 'Cash Out', message: 'تم تسجيل سحب/تسوية الماكينة من داخل نقطة البيع.', reference: result.data?.id || reference };
    }

    return { ok: false, title: 'عملية ماكينة', message: 'تكامل الماكينات غير متوفر لهذه العملية.' };
  } catch (error) {
    return { ok: false, title: 'عملية ماكينة', message: error instanceof Error ? error.message : 'فشل تنفيذ عملية الماكينة.', reference };
  }
}
