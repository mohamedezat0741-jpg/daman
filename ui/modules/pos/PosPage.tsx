import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@ui/auth/AuthContext';
import {
  type CartLine,
  type Customer,
  type PaymentMethod,
  type Product,
  type SalesStaff,
  type StatusTone,
  type Terminal,
  type Wallet,
  denominations,
  PosSectionFallback
} from './shared';

const PosHeaderSection = lazy(async () => import('./sections/PosHeaderSection').then((m) => ({ default: m.PosHeaderSection })));
const PosCatalogSection = lazy(async () => import('./sections/PosCatalogSection').then((m) => ({ default: m.PosCatalogSection })));
const PosCartSection = lazy(async () => import('./sections/PosCartSection').then((m) => ({ default: m.PosCartSection })));

export function PosPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [search, setSearch] = useState('');
  const [cashCounter, setCashCounter] = useState<Record<string, number>>(() => Object.fromEntries(denominations.map((value) => [String(value), 0])));
  const [calculatorExpression, setCalculatorExpression] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [customerId, setCustomerId] = useState('cust-cash');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [walletId, setWalletId] = useState('wallet-vodafone');
  const [terminalId, setTerminalId] = useState('terminal-fawry');
  const [salesStaffId, setSalesStaffId] = useState('staff-1');
  const [redeemPoints, setRedeemPoints] = useState('0');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [status, setStatus] = useState<{ tone: StatusTone; message: string } | null>(null);
  const [lastCompletedSale, setLastCompletedSale] = useState<{ saleId: string; invoiceNo: string; total: number; customerName: string; canSendInvoice: boolean } | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['pos-bootstrap'],
    queryFn: async () => {
      const result = await window.daman.getPosBootstrap();
      if (!result.ok) throw new Error(result.error);
      return result.data as { products: Product[]; customers: Customer[]; wallets: Wallet[]; terminals: Terminal[]; salesStaff: SalesStaff[]; loyaltyConfig?: { enabled: boolean; amountPerPoint: number; pointValue: number } };
    }
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data?.products ?? [];
    return (data?.products ?? []).filter((product) =>
      [product.name, product.sku, product.barcode].some((value) => value?.toLowerCase().includes(q))
    );
  }, [data?.products, search]);

  const subtotal = cart.reduce((sum, line) => sum + line.qty * line.price, 0);
  const discountTotal = cart.reduce((sum, line) => sum + line.discount, 0);
  const total = subtotal - discountTotal;
  const selectedCustomer = (data?.customers ?? []).find((customer) => customer.id === customerId);
  const selectedStaff = (data?.salesStaff ?? []).find((staff) => staff.id === salesStaffId);
  const totalItems = cart.reduce((sum, line) => sum + line.qty, 0);
  const loyaltyConfig = data?.loyaltyConfig ?? { enabled: true, amountPerPoint: 10, pointValue: 0.05 };
  const redeemPointsValue = Math.max(0, Number(redeemPoints || 0));
  const redeemAmount = loyaltyConfig.enabled && selectedCustomer && customerId !== 'cust-cash'
    ? Math.min(redeemPointsValue * Number(loyaltyConfig.pointValue ?? 0), subtotal - discountTotal)
    : 0;
  const grandTotal = total - redeemAmount;
  const cartStockIssue = cart.find((line) => line.qty > line.qtyOnHand);
  const cartDiscountIssue = cart.find((line) => line.discount > line.qty * line.price);

  const paymentIssue = useMemo(() => {
    if (!cart.length) return 'السلة فارغة';
    if (grandTotal <= 0) return 'الصافي النهائي يجب أن يكون أكبر من صفر';
    if (cartStockIssue) return `الكمية المطلوبة للصنف ${cartStockIssue.name} أكبر من الرصيد المتاح`;
    if (cartDiscountIssue) return `خصم الصنف ${cartDiscountIssue.name} أكبر من قيمة السطر`;
    if (paymentMethod === 'credit' && customerId === 'cust-cash') return 'البيع الآجل يحتاج عميلًا حقيقيًا وليس عميل نقدي';
    if (redeemPointsValue > Number(selectedCustomer?.loyaltyPoints ?? 0)) return 'نقاط الولاء المطلوبة أكبر من رصيد العميل';
    if (paymentMethod === 'wallet' && !walletId) return 'اختر المحفظة قبل اعتماد البيع';
    if (paymentMethod === 'card' && !terminalId) return 'اختر ماكينة الدفع قبل اعتماد البيع';
    return null;
  }, [cart.length, cartDiscountIssue, cartStockIssue, customerId, grandTotal, paymentMethod, redeemPointsValue, selectedCustomer?.loyaltyPoints, terminalId, walletId]);

  const countedCashTotal = useMemo(() => denominations.reduce((sum, value) => sum + (Number(cashCounter[String(value)] || 0) * Number(value)), 0), [cashCounter]);
  const cashVariance = paymentMethod === 'cash' ? countedCashTotal - grandTotal : 0;

  const setDenominationCount = (denomination: number, count: number) => {
    setCashCounter((current) => ({ ...current, [String(denomination)]: Math.max(0, Number.isFinite(count) ? count : 0) }));
  };

  const appendCalculator = (value: string) => setCalculatorExpression((current) => `${current}${value}`);

  const updateLineQty = (lineId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((current) => current.filter((item) => item.id !== lineId));
      setStatus({ tone: 'warning', message: 'تم حذف الصنف من السلة لأن الكمية أصبحت صفرًا.' });
      return;
    }

    setCart((current) => current.map((item) => {
      if (item.id !== lineId) return item;
      if (nextQty > item.qtyOnHand) {
        setStatus({ tone: 'warning', message: `الحد الأقصى المتاح للصنف ${item.name} هو ${item.qtyOnHand}.` });
        return { ...item, qty: item.qtyOnHand };
      }
      return { ...item, qty: nextQty };
    }));
  };

  const updateLineDiscount = (lineId: string, nextDiscount: number) => {
    setCart((current) => current.map((item) => {
      if (item.id !== lineId) return item;
      const maxDiscount = item.qty * item.price;
      if (nextDiscount < 0) return { ...item, discount: 0 };
      if (nextDiscount > maxDiscount) {
        setStatus({ tone: 'warning', message: `خصم ${item.name} لا يمكن أن يتجاوز القيمة القصوى للسطر.` });
        return { ...item, discount: maxDiscount };
      }
      return { ...item, discount: nextDiscount };
    }));
  };

  const quickRedeem = (points: number) => {
    const current = Math.max(0, Number(redeemPoints || 0));
    const maxPoints = Math.max(0, Number(selectedCustomer?.loyaltyPoints ?? 0));
    setRedeemPoints(String(Math.min(maxPoints, current + points)));
  };

  const quickLineDiscount = (lineId: string, amount: number) => {
    const line = cart.find((entry) => entry.id === lineId);
    if (!line) return;
    updateLineDiscount(lineId, Number(line.discount || 0) + amount);
  };

  const removeLine = (lineId: string) => {
    const removed = cart.find((line) => line.id === lineId);
    setCart((current) => current.filter((item) => item.id !== lineId));
    if (removed) setStatus({ tone: 'warning', message: `تم حذف ${removed.name} من السلة.` });
  };

  const clearCart = () => {
    setCart([]);
    setRedeemPoints('0');
    setStatus({ tone: 'warning', message: 'تم مسح السلة بالكامل.' });
  };

  const addToCart = (product: Product) => {
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing) {
        if (existing.qty >= product.qtyOnHand) {
          setStatus({ tone: 'warning', message: `لا يمكن إضافة كمية أكبر من المتاح للصنف ${product.name}.` });
          return current;
        }
        return current.map((item) => item.id === product.id ? { ...item, qty: item.qty + 1 } : item);
      }
      if (product.qtyOnHand <= 0) {
        setStatus({ tone: 'error', message: `الصنف ${product.name} غير متاح بالمخزون حاليًا.` });
        return current;
      }
      return [...current, { ...product, qty: 1, discount: 0 }];
    });
    setStatus({ tone: 'success', message: `تمت إضافة ${product.name} إلى السلة.` });
  };

  const sendInvoiceMutation = useMutation({
    mutationFn: async (saleId: string) => {
      const result = await window.daman.sendInvoiceWhatsApp(saleId, actorUserId);
      if (!result.ok) throw new Error(result.error);
      return saleId;
    },
    onSuccess: () => setStatus({ tone: 'success', message: 'تم إرسال الفاتورة الأخيرة عبر واتساب.' }),
    onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message })
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      if (paymentIssue) throw new Error(paymentIssue);

      const paymentAmount = grandTotal;
      const payment = paymentMethod === 'wallet'
        ? { method: 'wallet', amount: paymentAmount, walletId }
        : paymentMethod === 'card'
          ? { method: 'card', amount: paymentAmount, terminalId }
          : paymentMethod === 'credit'
            ? { method: 'credit', amount: paymentAmount }
            : { method: 'cash', amount: paymentAmount };

      const payload = {
        storeId: 'store-main',
        warehouseId: 'wh-main',
        cashboxId: 'cashbox-main',
        customerId: customerId === 'cust-cash' ? undefined : customerId,
        userId: actorUserId,
        salesStaffId: salesStaffId || undefined,
        terminalId: paymentMethod === 'card' ? terminalId : undefined,
        lines: cart.map((line) => {
          const lineShare = subtotal > 0 ? (line.qty * line.price) / subtotal : 0;
          const loyaltyShare = Math.round((redeemAmount * lineShare) * 100) / 100;
          return {
            productId: line.id,
            sku: line.sku,
            name: line.name,
            qty: line.qty,
            price: line.price,
            discount: line.discount + loyaltyShare
          };
        }),
        payments: [payment],
        redeemPoints: redeemPointsValue
      };
      const result = await window.daman.createSale(payload);
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: async (result) => {
      if (result.printRequest) {
        const printResult = await window.daman.printDocument(result.printRequest);
        if (!printResult.ok) {
          setStatus({ tone: 'warning', message: `تم اعتماد البيع ${result.invoiceNo} لكن الطباعة فشلت: ${printResult.error}` });
          return;
        }
      }
      setStatus({ tone: 'success', message: `تم اعتماد البيع ${result.invoiceNo} بنجاح.` });
      setLastCompletedSale({
        saleId: result.saleId,
        invoiceNo: result.invoiceNo,
        total: result.total,
        customerName: selectedCustomer?.name ?? 'عميل نقدي',
        canSendInvoice: customerId !== 'cust-cash'
      });
      setCart([]);
      setRedeemPoints('0');
      setSearch('');
      void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
    },
    onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message })
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (event.key === 'F3') {
        event.preventDefault();
        setPaymentMethod('wallet');
      }
      if (event.key === 'F4') {
        event.preventDefault();
        setPaymentMethod('cash');
      }
      if (event.key === 'F5') {
        event.preventDefault();
        setPaymentMethod('card');
      }
      if (event.key === 'F6') {
        event.preventDefault();
        setCustomerId('cust-cash');
        setRedeemPoints('0');
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !mutation.isPending && !paymentIssue) {
        event.preventDefault();
        mutation.mutate();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mutation, paymentIssue]);

  return (
    <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <Suspense fallback={<PosSectionFallback>جارٍ تحميل أدوات شاشة البيع...</PosSectionFallback>}>
          <PosHeaderSection
            search={search}
            setSearch={setSearch}
            clearSearch={() => setSearch('')}
            clearCart={clearCart}
            searchRef={searchRef}
            customerId={customerId}
            setCustomerId={(value) => {
              setCustomerId(value);
              if (value === 'cust-cash') setRedeemPoints('0');
            }}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
            walletId={walletId}
            setWalletId={setWalletId}
            terminalId={terminalId}
            setTerminalId={setTerminalId}
            salesStaffId={salesStaffId}
            setSalesStaffId={setSalesStaffId}
            customers={data?.customers ?? []}
            salesStaff={data?.salesStaff ?? []}
            wallets={data?.wallets ?? []}
            terminals={data?.terminals ?? []}
            selectedCustomer={selectedCustomer}
            selectedStaff={selectedStaff}
          />
        </Suspense>

        <Suspense fallback={<PosSectionFallback>جارٍ تحميل كتالوج المنتجات...</PosSectionFallback>}>
          <PosCatalogSection
            isLoading={isLoading}
            isError={isError}
            errorMessage={(error as Error)?.message ?? 'تعذر تحميل البيانات'}
            filteredProducts={filteredProducts}
            cart={cart.map((line) => ({ id: line.id, qty: line.qty }))}
            mutationPending={mutation.isPending}
            addToCart={addToCart}
          />
        </Suspense>
      </section>

      <Suspense fallback={<PosSectionFallback>جارٍ تحميل السلة وملخص الدفع...</PosSectionFallback>}>
        <PosCartSection
          cart={cart}
          totalItems={totalItems}
          mutationPending={mutation.isPending}
          clearCart={clearCart}
          removeLine={removeLine}
          updateLineQty={updateLineQty}
          updateLineDiscount={updateLineDiscount}
          quickLineDiscount={quickLineDiscount}
          lastCompletedSale={lastCompletedSale}
          sendInvoicePending={sendInvoiceMutation.isPending}
          sendLastInvoice={(saleId) => sendInvoiceMutation.mutate(saleId)}
          cashCounter={cashCounter}
          setDenominationCount={setDenominationCount}
          countedCashTotal={countedCashTotal}
          cashVariance={cashVariance}
          paymentMethod={paymentMethod}
          calculatorExpression={calculatorExpression}
          setCalculatorExpression={setCalculatorExpression}
          appendCalculator={appendCalculator}
          loyaltyEnabled={loyaltyConfig.enabled}
          isCashCustomer={customerId === 'cust-cash'}
          redeemPoints={redeemPoints}
          setRedeemPoints={setRedeemPoints}
          quickRedeem={quickRedeem}
          redeemAmount={redeemAmount}
          subtotal={subtotal}
          discountTotal={discountTotal}
          grandTotal={grandTotal}
          paymentIssue={paymentIssue}
          submitSale={() => mutation.mutate()}
          status={status}
        />
      </Suspense>
    </div>
  );
}
