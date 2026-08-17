import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  FeasibilityAnalysisFilters,
  FeasibilityProductRow,
  FeasibilityScenarioInput,
  FeasibilityScenarioResult,
  QueryResult
} from '../../../../shared/types/ipc.js';

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'تعذر تنفيذ المحاكاة.');
  return result.data as T;
}

export type ScenarioFormState = {
  productId: string | null;
  sellingPrice: number | null;
  unitCost: number | null;
  quantity: number | null;
  discountPct: number;
  expectedReturnQty: number;
};

export function buildScenarioDefaults(product: FeasibilityProductRow | null): ScenarioFormState {
  return {
    productId: product?.productId ?? null,
    sellingPrice: product ? (product.averageSellingPrice || product.salePrice) : null,
    unitCost: product ? (product.averageCost || product.unitCost) : null,
    quantity: product ? Math.max(0, product.netSoldQty) : null,
    discountPct: 0,
    expectedReturnQty: product ? Math.max(0, product.returnedQty) : 0
  };
}

export function useFeasibilityScenario(
  filters: Required<Pick<FeasibilityAnalysisFilters, 'from' | 'to'>>,
  selectedProduct: FeasibilityProductRow | null
) {
  const [form, setForm] = useState<ScenarioFormState>(() => buildScenarioDefaults(selectedProduct));
  const [debouncedForm, setDebouncedForm] = useState<ScenarioFormState>(form);

  useEffect(() => {
    setForm(buildScenarioDefaults(selectedProduct));
  }, [selectedProduct?.productId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedForm(form), 280);
    return () => window.clearTimeout(timer);
  }, [form]);

  const queryInput = useMemo<FeasibilityScenarioInput | null>(() => {
    if (!debouncedForm.productId) return null;
    return {
      ...filters,
      productId: debouncedForm.productId,
      sellingPrice: debouncedForm.sellingPrice,
      unitCost: debouncedForm.unitCost,
      quantity: debouncedForm.quantity,
      discountPct: debouncedForm.discountPct,
      expectedReturnQty: debouncedForm.expectedReturnQty
    };
  }, [debouncedForm, filters]);

  const query = useQuery({
    queryKey: ['feasibility-scenario-v3', queryInput],
    enabled: Boolean(queryInput?.productId),
    queryFn: async () => ensureOk<FeasibilityScenarioResult>(await window.daman.simulateFeasibilityScenario(queryInput ?? {})),
    staleTime: 15_000,
    placeholderData: (previous) => previous
  });

  return {
    form,
    setForm,
    query
  };
}
