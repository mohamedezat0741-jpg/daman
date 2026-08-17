// Mobile Compatibility Center — React Query hooks. Server-side pagination + stable query keys; no full-catalog load.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  unwrap,
  type SearchResults,
  type DeviceProfileResult,
  type DeviceProductsPage,
  type ProductResult,
  type CompatibilityWarning,
  type WorkshopRecord,
} from '../utils/compatibility-ui';

export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function useCatalogSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ['mobile-compatibility', 'search', q],
    enabled: q.length >= 1,
    queryFn: () => unwrap<SearchResults>(window.daman.mobileCompatibilitySearchCatalog({ query: q, limit: 20 })),
  });
}

export function useDeviceProfile(catalogRowId: string | null) {
  return useQuery({
    queryKey: ['mobile-compatibility', 'device', catalogRowId],
    enabled: Boolean(catalogRowId),
    queryFn: () => unwrap<DeviceProfileResult>(window.daman.mobileCompatibilityGetDeviceProfile({ catalogRowId })),
  });
}

export function useDeviceProducts(
  catalogRowId: string | null,
  filters: { category?: string; sourceOrg?: string },
  page: number,
  pageSize = 20,
) {
  return useQuery({
    queryKey: ['mobile-compatibility', 'device-products', catalogRowId, filters.category ?? '', filters.sourceOrg ?? '', page],
    enabled: Boolean(catalogRowId),
    queryFn: () =>
      unwrap<DeviceProductsPage>(
        window.daman.mobileCompatibilityGetDeviceCompatibleProducts({
          catalogRowId,
          category: filters.category,
          sourceOrg: filters.sourceOrg,
          limit: pageSize,
          offset: page * pageSize,
        }),
      ),
  });
}

export function useProductDevices(partId: string | null) {
  return useQuery({
    queryKey: ['mobile-compatibility', 'product-devices', partId],
    enabled: Boolean(partId),
    queryFn: () =>
      unwrap<{ available: boolean; devices: Array<{ model: string; brand: string; status: ProductResult['status'] }> }>(
        window.daman.mobileCompatibilityGetProductCompatibleDevices({ partId }),
      ),
  });
}

export function useCompatibilityWarnings(catalogRowId: string | null, partId: string | null) {
  return useQuery({
    queryKey: ['mobile-compatibility', 'warnings', catalogRowId, partId],
    enabled: Boolean(catalogRowId),
    queryFn: () =>
      unwrap<{ available: boolean; warnings: CompatibilityWarning[] }>(
        window.daman.mobileCompatibilityGetCompatibilityWarnings({ catalogRowId, partId }),
      ),
  });
}

export function useWorkshopHistory(catalogRowId: string | null, partId?: string | null) {
  return useQuery({
    queryKey: ['mobile-compatibility', 'workshop-history', catalogRowId, partId ?? ''],
    enabled: Boolean(catalogRowId),
    queryFn: () =>
      unwrap<{ rows: WorkshopRecord[] }>(
        window.daman.mobileCompatibilityGetWorkshopHistory({ catalogRowId, partId, limit: 50 }),
      ),
  });
}

export function useCreateWorkshopVerification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      unwrap<{ id: string; overallResult: string; needsReview: boolean }>(
        window.daman.mobileCompatibilityCreateWorkshopVerification(input),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mobile-compatibility', 'workshop-history'] }),
  });
}

export function useLinkProductToDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      unwrap<{ id: string }>(window.daman.mobileCompatibilityLinkProductToDevice(input)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mobile-compatibility'] }),
  });
}
