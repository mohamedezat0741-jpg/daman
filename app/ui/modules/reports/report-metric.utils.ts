import { formatMoney } from '../common/ModuleShell';

export type MetricDeltaPresentation = {
  label: string;
  currentValue: number;
  previousValue: number;
  currentDisplay: string;
  previousDisplay: string;
  deltaValue: number;
  deltaDisplay: string;
  changePercent: number;
  changePercentDisplay: string;
  direction: 'up' | 'down' | 'flat';
  arrow: string;
  tone: 'success' | 'danger' | 'neutral';
};

type FormatMetricDeltaOptions = {
  label?: string;
  format?: 'currency' | 'number';
  fractionDigits?: number;
  higherIsBetter?: boolean;
};

function formatNumericValue(value: number, fractionDigits = 0) {
  return new Intl.NumberFormat('ar-EG', {
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits
  }).format(value);
}

function formatMetricValue(value: number, format: 'currency' | 'number', fractionDigits: number) {
  return format === 'currency' ? formatMoney(value) : formatNumericValue(value, fractionDigits);
}

export function formatMetricDelta(current: number, previous?: number, options: FormatMetricDeltaOptions = {}): MetricDeltaPresentation | undefined {
  if (previous === undefined || previous === null) return undefined;
  const safeCurrent = Number(current ?? 0);
  const safePrevious = Number(previous ?? 0);
  const deltaValue = safeCurrent - safePrevious;
  const changePercent = safePrevious === 0 ? (safeCurrent === 0 ? 0 : 100) : (deltaValue / Math.abs(safePrevious)) * 100;
  const direction = deltaValue > 0 ? 'up' : deltaValue < 0 ? 'down' : 'flat';
  const higherIsBetter = options.higherIsBetter ?? true;
  const tone = direction === 'flat'
    ? 'neutral'
    : (higherIsBetter ? deltaValue > 0 : deltaValue < 0)
      ? 'success'
      : 'danger';
  const format = options.format ?? 'currency';
  const fractionDigits = options.fractionDigits ?? (format === 'currency' ? 2 : 0);

  return {
    label: options.label ?? 'الفترة السابقة',
    currentValue: safeCurrent,
    previousValue: safePrevious,
    currentDisplay: formatMetricValue(safeCurrent, format, fractionDigits),
    previousDisplay: formatMetricValue(safePrevious, format, fractionDigits),
    deltaValue,
    deltaDisplay: `${deltaValue >= 0 ? '+' : ''}${formatMetricValue(deltaValue, format, fractionDigits)}`,
    changePercent,
    changePercentDisplay: `${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(1)}%`,
    direction,
    arrow: direction === 'up' ? '↑' : direction === 'down' ? '↓' : '→',
    tone
  };
}
