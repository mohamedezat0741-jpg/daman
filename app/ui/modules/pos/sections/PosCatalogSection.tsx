import { AlertPanel } from '../../common/ModuleShell';
import type { Product } from '../shared';
import { formatMoney } from '../shared';

type Props = {
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  filteredProducts: Product[];
  cart: Array<{ id: string; qty: number }>;
  mutationPending: boolean;
  addToCart: (product: Product) => void;
};

export function PosCatalogSection({ isLoading, isError, errorMessage, filteredProducts, cart, mutationPending, addToCart }: Props) {
  return (
    <>
      {isError && <div className="mt-4"><AlertPanel tone="error">{errorMessage}</AlertPanel></div>}

      <div className="mt-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {isLoading && <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-slate-400">جارٍ تحميل المنتجات...</div>}
        {filteredProducts.map((product) => {
          const inCartQty = cart.find((item) => item.id === product.id)?.qty ?? 0;
          const atLimit = inCartQty >= product.qtyOnHand;
          return (
            <button
              key={product.id}
              onClick={() => addToCart(product)}
              disabled={product.qtyOnHand <= 0 || atLimit || mutationPending}
              className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-right transition hover:border-emerald-600 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {product.imagePath ? <img src={product.imagePath} alt={product.name} className="h-14 w-14 rounded-xl border border-slate-800 object-cover" /> : <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-slate-700 text-xs text-slate-500">بدون صورة</div>}
                  <div>
                    <div className="font-medium">{product.name}</div>
                    <div className="text-xs text-slate-500">{product.sku}</div>
                    <div className="text-xs text-slate-500">{product.barcode || '—'}</div>
                  </div>
                </div>
                <div className="text-left">
                  <div className="text-sm font-bold text-emerald-300">{formatMoney(product.price)}</div>
                  <div className={`mt-1 text-xs ${product.qtyOnHand > 0 ? 'text-slate-400' : 'text-rose-300'}`}>المتاح {product.qtyOnHand}</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}
