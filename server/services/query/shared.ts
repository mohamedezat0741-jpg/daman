export type SqlParam = string | number | null;

export function parseJsonSafely<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function clampPositiveInt(value: unknown, fallback: number, min = 1, max = 500) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(numeric)));
}

export interface FinancialConsistencyBucket {
  label: string;
  expected: number;
  actual: number;
  difference: number;
  ok: boolean;
}

export function roundMoney(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function buildConsistencyBucket(label: string, expected: number, actual: number): FinancialConsistencyBucket {
  const cleanExpected = roundMoney(expected ?? 0);
  const cleanActual = roundMoney(actual ?? 0);
  const difference = roundMoney(cleanActual - cleanExpected);
  return {
    label,
    expected: cleanExpected,
    actual: cleanActual,
    difference,
    ok: Math.abs(difference) < 0.01
  };
}
