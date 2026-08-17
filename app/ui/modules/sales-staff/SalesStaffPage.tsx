import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import type { SalesStaffRow, StaffReportSummary, StaffPayrollAdjustmentType, StaffIntelligenceActionRow, StaffIntelligenceSnapshot } from '@shared/types/ipc';
import { StaffIntelligencePanel } from './StaffIntelligencePanel';
import { StaffWorkScheduleSection } from './StaffWorkScheduleSection';
import { ModuleShell, formatMoney } from '../common/ModuleShell';

type StaffRole = SalesStaffRow['role'];
type StaffStatus = SalesStaffRow['status'];
type DrawerSessionLite = { id: string; cashboxId?: string | null; cashboxName?: string | null; status?: string | null };
type CashboxLite = { id: string; name?: string | null; code?: string | null };
type DrawerMode = 'inspect' | 'create' | 'edit' | 'operate';
type BoardFilter = 'all' | 'ready' | 'idle' | 'risk' | 'blocked' | 'attendance';

const roleLabels: Record<StaffRole, string> = {
  sales: 'مبيعات',
  cashier: 'كاشير',
  shift_lead: 'مسؤول شيفت',
  technician: 'فني',
  manager: 'مدير',
  other: 'أخرى'
};

const statusLabels: Record<StaffStatus, string> = {
  active: 'نشط',
  inactive: 'غير نشط',
  suspended: 'موقوف'
};

type CoreAttendanceStatus = NonNullable<SalesStaffRow['attendanceStatus']>;

const attendanceStatusLabels: Record<CoreAttendanceStatus, string> = {
  ABSENT: 'غائب',
  ATTENDANCE_OPEN: 'حاضر بدون خزنة',
  SHIFT_OPEN: 'شيفت خزنة مفتوح',
  BLOCKED: 'محجوب',
  PENDING_APPROVAL: 'بانتظار اعتماد'
};

function coreAttendanceStatus(row: SalesStaffRow): CoreAttendanceStatus {
  if (row.attendanceStatus) return row.attendanceStatus;
  if (row.activeShiftId) return 'SHIFT_OPEN';
  if (row.activeAttendanceOnlyId) return 'ATTENDANCE_OPEN';
  if (row.status !== 'active') return 'BLOCKED';
  return 'ABSENT';
}

function hasOpenAttendance(row: SalesStaffRow) {
  const status = coreAttendanceStatus(row);
  return status === 'SHIFT_OPEN' || status === 'ATTENDANCE_OPEN';
}

function isCashboxAttendance(row: SalesStaffRow) {
  return coreAttendanceStatus(row) === 'SHIFT_OPEN';
}

function isAttendanceOnly(row: SalesStaffRow) {
  return coreAttendanceStatus(row) === 'ATTENDANCE_OPEN';
}

function attendanceLabel(row: SalesStaffRow) {
  return attendanceStatusLabels[coreAttendanceStatus(row)] ?? 'غائب';
}

function attendanceDetail(row: SalesStaffRow) {
  const status = coreAttendanceStatus(row);
  if (status === 'SHIFT_OPEN') return 'حاضر — شيفت خزنة مفتوح باسم الموظف';
  if (status === 'ATTENDANCE_OPEN') return row.activeAttendanceOnlyStartedAt
    ? 'حاضر بدون خزنة منذ ' + new Date(row.activeAttendanceOnlyStartedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
    : 'حاضر بدون خزنة';
  if (status === 'BLOCKED') return 'محجوب من التشغيل';
  if (status === 'PENDING_APPROVAL') return 'بانتظار اعتماد المدير';
  return 'غائب — لا توجد جلسة حضور مفتوحة';
}

const emptyForm = {
  name: '',
  phone: '',
  role: 'sales' as StaffRole,
  baseSalary: '0',
  salaryMode: 'days_hours' as const,
  workingDaysPerMonth: '26',
  workingHoursPerDay: '8',
  status: 'active' as StaffStatus,
  userId: ''
};

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'تعذر تحميل البيانات');
  return result.data as T;
}

function shortId(value?: string | null) {
  if (!value) return '—';
  return value.length > 10 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

function staffState(row: SalesStaffRow) {
  const attendanceStatus = coreAttendanceStatus(row);
  if (row.status !== 'active' || attendanceStatus === 'BLOCKED') return { key: 'blocked', label: statusLabels[row.status] ?? 'محجوب', tone: 'danger', headline: 'محجوب', command: 'Review Status' } as const;
  if (attendanceStatus === 'PENDING_APPROVAL') return { key: 'risk', label: 'بانتظار اعتماد', tone: 'warn', headline: 'اعتماد مطلوب', command: 'Manager Approval' } as const;
  if (row.activeCashboxId && attendanceStatus !== 'SHIFT_OPEN') return { key: 'risk', label: 'خزنة بلا شيفت', tone: 'danger', headline: 'خطر رقابي', command: 'Fix Shift' } as const;
  if (attendanceStatus === 'SHIFT_OPEN' && row.activeCashboxId) return { key: 'ready', label: 'جاهز للبيع', tone: 'ok', headline: 'تشغيل مكتمل', command: 'Inspect' } as const;
  if (attendanceStatus === 'SHIFT_OPEN') return { key: 'partial', label: 'شيفت بلا خزنة', tone: 'warn', headline: 'تشغيل ناقص', command: 'Assign Cashbox' } as const;
  if (attendanceStatus === 'ATTENDANCE_OPEN') return { key: 'attendance', label: 'حاضر بدون خزنة', tone: 'ok', headline: 'حضور فقط', command: 'Inspect Attendance' } as const;
  return { key: 'idle', label: 'غائب', tone: 'warn', headline: 'غائب', command: 'Open Attendance' } as const;
}

function stateRank(row: SalesStaffRow) {
  const key = staffState(row).key;
  if (key === 'risk') return 0;
  if (key === 'partial') return 1;
  if (key === 'attendance') return 2;
  if (key === 'idle') return 3;
  if (key === 'ready') return 4;
  return 4;
}

function roleBadgeClass(role: StaffRole) {
  const map: Record<StaffRole, string> = {
    sales: 'border-sky-500/35 bg-sky-950/40 text-sky-100',
    cashier: 'border-emerald-500/35 bg-emerald-950/40 text-emerald-100',
    shift_lead: 'border-violet-500/35 bg-violet-950/40 text-violet-100',
    technician: 'border-orange-500/35 bg-orange-950/40 text-orange-100',
    manager: 'border-amber-500/35 bg-amber-950/40 text-amber-100',
    other: 'border-slate-600 bg-slate-900 text-slate-300'
  };
  return map[role];
}

function cardClass(row: SalesStaffRow, selected: boolean) {
  if (selected) return 'border-white/50 bg-white/[0.08] ring-2 ring-white/10';
  const state = staffState(row);
  if (state.tone === 'danger') return 'border-rose-400/60 bg-rose-950/25 shadow-rose-950/25';
  if (state.tone === 'warn') return 'border-amber-400/55 bg-amber-950/20 shadow-amber-950/20';
  if (state.tone === 'ok') return 'border-emerald-400/45 bg-emerald-950/20 shadow-emerald-950/20';
  return 'border-slate-800 bg-slate-950/80';
}

function dotClass(row: SalesStaffRow) {
  const state = staffState(row);
  if (state.tone === 'danger') return 'bg-rose-400 shadow-rose-500/50';
  if (state.tone === 'warn') return 'bg-amber-300 shadow-amber-500/50';
  if (state.tone === 'ok') return 'bg-emerald-400 shadow-emerald-500/50';
  return 'bg-slate-500';
}

const inputClass = 'w-full rounded-2xl border border-slate-700/80 bg-slate-950/90 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/10';
const actionButton = 'rounded-2xl px-4 py-3 text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-40';
const todayIso = () => new Date().toISOString().slice(0, 10);
const monthStartIso = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
const defaultReportPeriod = () => ({ from: monthStartIso(), to: todayIso() });
const emptyAdjustment = { type: 'deduction' as StaffPayrollAdjustmentType, amount: '', reason: '', effectiveDate: todayIso() };
const adjustmentLabels: Record<StaffPayrollAdjustmentType, string> = { deduction: 'خصم', fine: 'غرامة', bonus: 'مكافأة', allowance: 'بدل' };

export function SalesStaffPage() {
  const queryClient = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user?.id ?? '';
  const canManageStaff = hasPermission('sales_staff', 'manage');
  const canControlShift = hasPermission('sales_staff', 'shift_control');
  const canViewPayroll = hasPermission('staff_payroll', 'view');
  const canManagePayroll = hasPermission('staff_payroll', 'manage');
  const canApprovePayroll = hasPermission('staff_payroll', 'approve');
  const canPayPayroll = hasPermission('staff_payroll', 'pay');
  const canExportPayroll = hasPermission('staff_payroll', 'export');
  const canCorrectPayroll = hasPermission('staff_payroll', 'correct');
  const canViewIntelligence = hasPermission('workforce_intelligence', 'view');
  const canActOnIntelligence = hasPermission('workforce_intelligence', 'act');
  const [form, setForm] = useState(emptyForm);
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<DrawerMode | null>(null);
  const [assign, setAssign] = useState({ cashboxId: '', shiftId: '' });
  const [shiftTestMode, setShiftTestMode] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('all');
  const [status, setStatus] = useState('');
  const [reportPeriod, setReportPeriod] = useState(defaultReportPeriod);
  const [adjustment, setAdjustment] = useState(emptyAdjustment);
  const [payrollPeriod, setPayrollPeriod] = useState(defaultReportPeriod);
  const [paymentRef, setPaymentRef] = useState('');
  const [payrollCashboxId, setPayrollCashboxId] = useState('');
  const [payrollPaymentAmount, setPayrollPaymentAmount] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [qrPinForm, setQrPinForm] = useState({ qrCode: '', pin: '', direction: 'IN' as 'IN' | 'OUT' });
  const [latestQrPin, setLatestQrPin] = useState<any>(null);
  const [deviceForm, setDeviceForm] = useState({ name: 'جهاز بصمة رئيسي', location: '', deviceType: 'fingerprint' });
  const [biometricForm, setBiometricForm] = useState({ staffId: '', deviceId: '', externalStaffId: '', direction: 'IN' as 'IN' | 'OUT' });
  const [scannerForm, setScannerForm] = useState({ qrToken: '', deviceKey: 'attendance-desk-main', label: 'Attendance Desk Main Scanner' });
  const [latestCard, setLatestCard] = useState<any>(null);

  const staffQuery = useQuery({
    queryKey: ['sales-staff'],
    queryFn: async () => ensureOk<SalesStaffRow[]>(await window.daman.listSalesStaff())
  });

  const drawerQuery = useQuery({
    queryKey: ['drawer-overview'],
    queryFn: async () => ensureOk<{ sessions: DrawerSessionLite[] }>(await window.daman.getDrawerOverview())
  });

  const cashboxQuery = useQuery({
    queryKey: ['cashbox-overview'],
    queryFn: async () => ensureOk<{ cashboxes?: CashboxLite[]; boxes?: CashboxLite[] }>(await window.daman.getCashboxOverview())
  });

  const payrollRunsQuery = useQuery({
    queryKey: ['sales-staff-payroll-runs'],
    enabled: canViewPayroll,
    queryFn: async () => ensureOk<{ runs: any[] }>(await window.daman.listSalesStaffPayrollRuns())
  });

  const staffReportQuery = useQuery({
    queryKey: ['sales-staff-report', selectedStaffId, reportPeriod.from, reportPeriod.to],
    enabled: Boolean(selectedStaffId && drawerMode),
    queryFn: async () => ensureOk<StaffReportSummary>(await window.daman.getSalesStaffReport({ staffId: selectedStaffId, from: reportPeriod.from, to: reportPeriod.to }))
  });



  const intelligenceActionsQuery = useQuery({
    queryKey: ['sales-staff-intelligence-actions'],
    enabled: canViewIntelligence,
    queryFn: async () => ensureOk<StaffIntelligenceActionRow[]>(await window.daman.listSalesStaffIntelligenceActions({ status: 'active' }))
  });

  const staffIntelligenceQuery = useQuery({
    queryKey: ['sales-staff-intelligence', selectedStaffId, reportPeriod.from, reportPeriod.to],
    enabled: Boolean(canViewIntelligence && selectedStaffId && drawerMode),
    queryFn: async () => ensureOk<StaffIntelligenceSnapshot>(await window.daman.getSalesStaffIntelligence({ staffId: selectedStaffId, from: reportPeriod.from, to: reportPeriod.to }))
  });

  const attendanceIdentityQuery = useQuery({
    queryKey: ['attendance-identity-overview'],
    enabled: canControlShift,
    queryFn: async () => ensureOk<any>(await window.daman.getAttendanceIdentityOverview())
  });

  const attendanceLiveControlQuery = useQuery({
    queryKey: ['attendance-live-control'],
    enabled: canControlShift,
    refetchInterval: 10000,
    queryFn: async () => ensureOk<any>(await window.daman.getSalesStaffAttendanceLiveControl({ limit: 80 }))
  });

  const attendancePayrollRisksQuery = useQuery({
    queryKey: ['attendance-payroll-risks', payrollPeriod.from, payrollPeriod.to],
    enabled: canViewPayroll,
    queryFn: async () => ensureOk<any>(await window.daman.listSalesStaffAttendancePayrollRisks({ from: payrollPeriod.from, to: payrollPeriod.to }))
  });

  const invalidateAttendanceSurfaces = () => {
    void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
    void queryClient.invalidateQueries({ queryKey: ['sales-staff-report'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-identity-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-live-control'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-payroll-risks'] });
  };

  const data = staffQuery.data ?? [];
  const openSessions = (drawerQuery.data?.sessions ?? []).filter((item) => item.status === 'open');
  const cashboxes = (cashboxQuery.data?.cashboxes ?? cashboxQuery.data?.boxes ?? []) as CashboxLite[];
  const selectedStaff = data.find((row) => row.id === selectedStaffId) ?? null;
  const intelligenceActions = intelligenceActionsQuery.data ?? [];
  const selectedActions = selectedStaffId ? intelligenceActions.filter((action) => action.staffId === selectedStaffId) : [];

  const saveStaff = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const payload = {
        staffId: editingId ?? undefined,
        name: form.name,
        phone: form.phone || null,
        role: form.role,
        baseSalary: Number(form.baseSalary || 0),
        salaryMode: form.salaryMode,
        workingDaysPerMonth: Number(form.workingDaysPerMonth || 26),
        workingHoursPerDay: Number(form.workingHoursPerDay || 8),
        commissionSchemeId: null,
        userId: form.userId || null,
        status: form.status,
        actorUserId
      };
      const result = editingId ? await window.daman.updateSalesStaff(payload) : await window.daman.createSalesStaff(payload);
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم حفظ Staff Core بنجاح');
      closeDrawer();
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['cash-drawers'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const assignCashbox = useMutation({
    mutationFn: async () => {
      if (!selectedStaffId) throw new Error('اختر موظف أولاً');
      const result = await window.daman.assignSalesStaffToCashbox({ staffId: selectedStaffId, cashboxId: assign.cashboxId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تحديث مسؤولية الخزنة');
      setAssign((prev) => ({ ...prev, cashboxId: '' }));
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['cash-drawers'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const addAdjustment = useMutation({
    mutationFn: async () => {
      if (!selectedStaffId) throw new Error('اختر موظف أولاً');
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.addSalesStaffPayrollAdjustment({ staffId: selectedStaffId, type: adjustment.type, amount: Number(adjustment.amount || 0), reason: adjustment.reason, effectiveDate: adjustment.effectiveDate, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تسجيل الخصم/الغرامة في سجل الموظف');
      setAdjustment(emptyAdjustment);
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-report'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const createPayrollRun = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.createSalesStaffPayrollRun({ from: payrollPeriod.from, to: payrollPeriod.to, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم إنشاء مسيرة مرتبات draft للمراجعة');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-payroll-runs'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const approvePayrollRun = useMutation({
    mutationFn: async (runId: string) => {
      const result = await window.daman.approveSalesStaffPayrollRun({ runId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم اعتماد مسيرة المرتبات وقفلها');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-payroll-runs'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const payPayrollRun = useMutation({
    mutationFn: async (runId: string) => {
      const result = await window.daman.paySalesStaffPayrollRun({ runId, paymentRef, cashboxId: payrollCashboxId, amount: Number(payrollPaymentAmount || 0), actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تسجيل دفع مسيرة المرتبات');
      setPaymentRef('');
      setPayrollPaymentAmount('');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-payroll-runs'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['drawer-overview'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const exportPayrollCsv = useMutation({
    mutationFn: async (runId: string) => {
      const result = await window.daman.exportSalesStaffPayrollRunCsv({ runId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => setStatus('تم تصدير مسيرة المرتبات CSV'),
    onError: (error) => setStatus((error as Error).message)
  });

  const exportPayrollHtml = useMutation({
    mutationFn: async (runId: string) => {
      const result = await window.daman.exportSalesStaffPayrollRunHtml({ runId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => setStatus('تم تصدير مسيرة المرتبات HTML'),
    onError: (error) => setStatus((error as Error).message)
  });

  const createCorrectionRun = useMutation({
    mutationFn: async (runId: string) => {
      const result = await window.daman.createSalesStaffPayrollCorrectionRun({ sourceRunId: runId, reason: correctionReason, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setCorrectionReason('');
      setStatus('تم إنشاء مسيرة تصحيح Draft بدون كسر المسيرة الأصلية');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-payroll-runs'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });
  const generateIntelligenceActions = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.generateSalesStaffIntelligenceActions({ from: reportPeriod.from, to: reportPeriod.to, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم توليد قرارات الذكاء وربطها بالتشغيل');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-intelligence-actions'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-intelligence'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const resolveIntelligenceAction = useMutation({
    mutationFn: async (input: { actionId: string; status?: 'approved' | 'rejected' | 'resolved'; note?: string | null }) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.resolveSalesStaffIntelligenceAction({ ...input, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تحديث قرار الذكاء');
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-intelligence-actions'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const assignShift = useMutation({
    mutationFn: async () => {
      if (!selectedStaffId) throw new Error('اختر موظف أولاً');
      const result = assign.shiftId ? await window.daman.attachSalesStaffOpenShift({ staffId: selectedStaffId, shiftId: assign.shiftId, actorUserId }) : await window.daman.checkInSalesStaff({ staffId: selectedStaffId, cashboxId: assign.cashboxId, openingAmount: 0, actorUserId, testMode: shiftTestMode });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تحديث مسؤولية الشيفت');
      setAssign((prev) => ({ ...prev, shiftId: '' }));
      setShiftTestMode(false);
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['cash-drawers'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const closeShift = useMutation({
    mutationFn: async () => {
      if (!selectedStaffId) throw new Error('اختر موظف أولاً');
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const staff = data.find((row) => row.id === selectedStaffId);
      const result = await window.daman.checkOutSalesStaff({ staffId: selectedStaffId, shiftId: staff?.activeShiftId ?? null, cashboxId: staff?.activeCashboxId ?? null, closingAmount: 0, actorUserId, reason: 'تسجيل انصراف من Workforce' });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تسجيل الانصراف وإغلاق الشيفت');
      setAssign({ cashboxId: '', shiftId: '' });
      setDrawerMode(null);
      void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['drawer-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['sales-staff-report'] });
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const attendanceOnlyCheckIn = useMutation({
    mutationFn: async (staffId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.checkInSalesStaffAttendanceOnly({ staffId, actorUserId, reason: 'حضور بدون خزنة', testMode: shiftTestMode });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تسجيل حضور الموظف بدون خزنة');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const attendanceOnlyCheckOut = useMutation({
    mutationFn: async (staffId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.checkOutSalesStaffAttendanceOnly({ staffId, actorUserId, reason: 'انصراف بدون خزنة' });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم تسجيل انصراف الموظف بدون خزنة');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });


  const generateQrPin = useMutation({
    mutationFn: async (staffId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.generateSalesStaffAttendanceQrPin({ staffId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: (data) => {
      setLatestQrPin(data);
      setQrPinForm((prev) => ({ ...prev, qrCode: data.qrCode, pin: data.pin }));
      setStatus('تم توليد QR + PIN. اعرضهما للموظف مرة واحدة فقط.');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const verifyQrPinAttendance = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.verifySalesStaffQrPinAttendance({ ...qrPinForm, actorUserId, testMode: shiftTestMode });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus(qrPinForm.direction === 'IN' ? 'تم تسجيل حضور QR+PIN' : 'تم تسجيل انصراف QR+PIN');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const issueAttendanceCard = useMutation({
    mutationFn: async (staffId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.issueSalesStaffAttendanceCard({ staffId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: (data) => {
      setLatestCard(data);
      setStatus('تم إصدار كارت حضور جديد للموظف، وتم استبدال أي كارت سابق نشط له.');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const revokeAttendanceCard = useMutation({
    mutationFn: async (cardId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.revokeSalesStaffAttendanceCard({ cardId, actorUserId, reason: 'إبطال من إدارة الحضور' });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم إبطال QR Card.');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const renewAttendanceCard = useMutation({
    mutationFn: async (cardId: string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.renewSalesStaffAttendanceCard({ cardId, actorUserId, reason: 'تجديد من إدارة الحضور' });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: (data) => {
      setLatestCard(data);
      setStatus('تم تجديد كارت الحضور وإبطال الكارت السابق.');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const sendAttendanceCardWhatsApp = useMutation({
    mutationFn: async (input: { cardId: string; pin?: string | null; employeeCode?: string | null } | string) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const payload = typeof input === 'string' ? { cardId: input } : input;
      const result = await window.daman.sendSalesStaffAttendanceCardWhatsApp({ ...payload, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => { setStatus('تم تجهيز رسالة كارت الحضور وإرسالها إلى طابور واتساب.'); invalidateAttendanceSurfaces(); },
    onError: (error) => setStatus((error as Error).message)
  });

  const trustScannerDevice = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.trustSalesStaffAttendanceScannerDevice({ deviceKey: scannerForm.deviceKey, label: scannerForm.label, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم اعتماد جهاز Scanner كجهاز موثوق.');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const scanAttendanceCard = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.scanSalesStaffAttendanceCard({
        qrToken: scannerForm.qrToken,
        actorUserId,
        testMode: shiftTestMode,
        scannerLabel: scannerForm.label || attendanceDeskScannerLabel
      });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: (data) => {
      setScannerForm((prev) => ({ ...prev, qrToken: '' }));
      setStatus(`${data.action === 'IN' ? 'تم تسجيل حضور' : 'تم تسجيل انصراف'} ${data.staffName}${data.trustedDevice ? '' : ' — جهاز غير موثوق وتم فتح Flag'}`);
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const resolveAttendanceOverride = useMutation({
    mutationFn: async ({ overrideId, decision }: { overrideId: string; decision: 'approved' | 'rejected' }) => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.resolveSalesStaffAttendanceOverride({ overrideId, decision, resolutionNote: decision === 'approved' ? 'اعتماد مدير من Live Control' : 'رفض مدير من Live Control', actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: (result) => {
      setStatus('تم حسم طلب المدير: ' + result.status);
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const createAttendanceDevice = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.createSalesStaffAttendanceDevice({ ...deviceForm, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم إضافة جهاز حضور/بصمة');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const mapBiometric = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.mapSalesStaffBiometric({ staffId: biometricForm.staffId, deviceId: biometricForm.deviceId, externalStaffId: biometricForm.externalStaffId, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus('تم ربط كود البصمة بالموظف');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const ingestBiometricLog = useMutation({
    mutationFn: async () => {
      if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
      const result = await window.daman.ingestSalesStaffBiometricLog({ deviceId: biometricForm.deviceId, externalStaffId: biometricForm.externalStaffId, direction: biometricForm.direction, actorUserId });
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    onSuccess: () => {
      setStatus(biometricForm.direction === 'IN' ? 'تم استيراد حضور بصمة ومعالجته' : 'تم استيراد انصراف بصمة ومعالجته');
      invalidateAttendanceSurfaces();
    },
    onError: (error) => setStatus((error as Error).message)
  });
  const stats = useMemo(() => {
    const ready = data.filter((row) => staffState(row).key === 'ready').length;
    const risk = data.filter((row) => ['risk', 'partial'].includes(staffState(row).key)).length;
    const attendance = data.filter((row) => staffState(row).key === 'attendance').length;
    const idle = data.filter((row) => staffState(row).key === 'idle').length;
    const blocked = data.filter((row) => staffState(row).key === 'blocked').length;
    return { ready, risk, attendance, idle, blocked, total: data.length, openShifts: openSessions.length };
  }, [data, openSessions.length]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((row) => {
      const state = staffState(row).key;
      const matchFilter = filter === 'all' || filter === state || (filter === 'risk' && (state === 'risk' || state === 'partial'));
      if (!matchFilter) return false;
      if (!q) return true;
      return [row.name, row.phone, row.username, row.userId, row.activeCashboxName, row.activeCashboxId, row.activeShiftId, row.activeAttendanceOnlyId, roleLabels[row.role], statusLabels[row.status], staffState(row).label]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    }).sort((a, b) => stateRank(a) - stateRank(b) || a.name.localeCompare(b.name));
  }, [data, filter, search]);

  const commandAlerts = useMemo(() => {
    const alerts: Array<{ tone: 'danger' | 'warn' | 'ok'; title: string; description: string }> = [];
    const cashWithoutShift = data.filter((row) => row.activeCashboxId && !row.activeShiftId).length;
    if (cashWithoutShift) alerts.push({ tone: 'danger', title: 'خزنة بدون شيفت', description: 'ده خطر رقابي. الشيفت لازم يبقى anchor قبل مسؤولية الخزنة.' });
    if (!stats.openShifts) alerts.push({ tone: 'warn', title: 'لا يوجد شيفت مفتوح', description: 'أي بيع الآن سيخرج ناقص workforce context.' });
    if (stats.idle) alerts.push({ tone: 'warn', title: 'موظفون غائبون', description: 'لا تعتبرهم بلا تشغيل فقط. هم فعليًا لا يملكون شيفت ولا جلسة حضور.' });
    const blockingActions = intelligenceActions.filter((action) => action.enforcementLevel === 'block').length;
    const approvalActions = intelligenceActions.filter((action) => action.enforcementLevel === 'approval_required').length;
    if (blockingActions) alerts.push({ tone: 'danger', title: 'قرارات منع تلقائي', description: blockingActions + ' قرار ذكاء يمنع التشغيل أو الاعتماد حتى يتم حله.' });
    if (approvalActions) alerts.push({ tone: 'warn', title: 'قرارات تحتاج اعتماد', description: approvalActions + ' قرار ذكاء يحتاج مراجعة قبل الاعتماد المالي.' });
    if (!alerts.length) alerts.push({ tone: 'ok', title: 'التشغيل مضبوط', description: 'لا توجد فجوة واضحة في Staff context.' });
    return alerts;
  }, [data, stats, intelligenceActions]);

  const selectStaff = (row: SalesStaffRow, mode: DrawerMode = 'inspect') => {
    setSelectedStaffId(row.id);
    setEditingId(null);
    setAssign({ cashboxId: row.activeCashboxId ?? '', shiftId: row.activeShiftId ?? '' });
    setDrawerMode(mode);
    setStatus('');
  };

  const startCreate = () => {
    setSelectedStaffId(null);
    setEditingId(null);
    setForm(emptyForm);
    setDrawerMode('create');
    setStatus('');
  };

  const startEdit = (row: SalesStaffRow) => {
    setSelectedStaffId(row.id);
    setEditingId(row.id);
    setForm({
      name: row.name,
      phone: row.phone ?? '',
      role: row.role,
      baseSalary: String(row.baseSalary ?? 0),
      salaryMode: (row.salaryMode ?? 'days_hours') as typeof emptyForm.salaryMode,
      workingDaysPerMonth: String(row.workingDaysPerMonth ?? 26),
      workingHoursPerDay: String(row.workingHoursPerDay ?? 8),
      status: row.status,
      userId: row.userId ?? ''
    });
    setDrawerMode('edit');
    setStatus('');
  };

  const startOperate = (row: SalesStaffRow) => selectStaff(row, 'operate');

  const closeDrawer = () => {
    setDrawerMode(null);
    setEditingId(null);
    setForm(emptyForm);
  };

  const selectedCashboxName = (cashboxId?: string | null) => cashboxes.find((box) => box.id === cashboxId)?.name || cashboxId || '—';
  const selectedShiftName = (shiftId?: string | null) => openSessions.find((shift) => shift.id === shiftId)?.cashboxName || shortId(shiftId);

  return (
    <ModuleShell title="Workforce Command Center" subtitle="Single Surface للتشغيل فقط. الإعداد والتعديل يظهران كـ Drawer وقت القرار، مش فورم ثابت يسرق الشاشة.">
      <main className="min-h-[720px] space-y-5">
        <section className="overflow-hidden rounded-[32px] border border-slate-800 bg-slate-950/75 shadow-2xl shadow-black/20">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-gradient-to-l from-emerald-950/35 via-slate-950 to-slate-950 p-6">
            <div>
              <p className="text-xs font-bold tracking-[0.35em] text-emerald-300">SINGLE SURFACE</p>
              <h2 className="mt-2 text-3xl font-black text-white">Live Staff Operations</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">الشاشة دي للتشغيل فقط: حالة الموظف، الخطر، الشيفت، الخزنة، والقرار التالي. أي تعديل أو إنشاء يطلع في Drawer.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => generateIntelligenceActions.mutate()} disabled={generateIntelligenceActions.isPending} className="rounded-2xl border border-amber-400/50 bg-amber-300/10 px-5 py-3 text-sm font-black text-amber-100 hover:bg-amber-300/20 disabled:opacity-40">توليد قرارات الذكاء</button>
              <button onClick={startCreate} className="rounded-2xl bg-emerald-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-emerald-300">+ Add Staff</button>
            </div>
          </div>

          <div className="grid gap-3 border-b border-slate-800 p-4 md:grid-cols-5">
            <CommandMetric label="جاهز" value={stats.ready} hint="شيفت + خزنة" tone="ok" />
            <CommandMetric label="حضور فقط" value={stats.attendance} hint="بدون خزنة" tone="ok" />
            <CommandMetric label="خطر" value={stats.risk} hint="تشغيل ناقص" tone={stats.risk ? 'danger' : 'muted'} />
            <CommandMetric label="غائب" value={stats.idle} hint="لا شيفت ولا حضور" tone={stats.idle ? 'warn' : 'muted'} />
            <CommandMetric label="شيفتات مفتوحة" value={stats.openShifts} hint="جلسات حالية" tone={stats.openShifts ? 'ok' : 'warn'} />
          </div>

          <div className="grid gap-4 border-b border-slate-800 p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex flex-wrap gap-2">
              <FilterButton active={filter === 'all'} onClick={() => setFilter('all')} label="الكل" count={stats.total} />
              <FilterButton active={filter === 'risk'} onClick={() => setFilter('risk')} label="خطر" count={stats.risk} danger />
              <FilterButton active={filter === 'attendance'} onClick={() => setFilter('attendance')} label="حضور فقط" count={stats.attendance} />
              <FilterButton active={filter === 'idle'} onClick={() => setFilter('idle')} label="غائب" count={stats.idle} />
              <FilterButton active={filter === 'ready'} onClick={() => setFilter('ready')} label="جاهز" count={stats.ready} />
              <FilterButton active={filter === 'blocked'} onClick={() => setFilter('blocked')} label="محجوب" count={stats.blocked} />
            </div>
            <input className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="بحث: اسم، دور، خزنة، شيفت" />
          </div>

          <div className="grid gap-3 p-5 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredStaff.map((row) => (
              <StaffOperationCard
                key={row.id}
                row={row}
                selected={row.id === selectedStaffId}
                cashboxLabel={row.activeCashboxName || selectedCashboxName(row.activeCashboxId)}
                shiftLabel={selectedShiftName(row.activeShiftId)}
                onInspect={() => selectStaff(row, 'inspect')}
                onOperate={() => startOperate(row)}
              />
            ))}
            {!filteredStaff.length && <EmptyBlock title="لا توجد نتيجة تشغيل" description="غيّر الفلتر أو أضف Staff. بدون Staff واضح، البيع سيظل بلا owner." />}
          </div>
        </section>

        <section className="grid gap-3 xl:grid-cols-3">
          {commandAlerts.map((alert) => <WarningLine key={`${alert.tone}-${alert.title}`} {...alert} />)}
        </section>

        <AttendanceLiveControlSection
          overview={attendanceLiveControlQuery.data}
          payrollRisks={attendancePayrollRisksQuery.data}
          canControlShift={canControlShift}
          isBusy={resolveAttendanceOverride.isPending}
          onApprove={(overrideId) => resolveAttendanceOverride.mutate({ overrideId, decision: 'approved' })}
          onReject={(overrideId) => resolveAttendanceOverride.mutate({ overrideId, decision: 'rejected' })}
        />

        <AttendanceIdentitySection
          staff={data}
          overview={attendanceIdentityQuery.data}
          canControlShift={canControlShift}
          qrPinForm={qrPinForm}
          setQrPinForm={setQrPinForm}
          latestQrPin={latestQrPin}
          deviceForm={deviceForm}
          setDeviceForm={setDeviceForm}
          biometricForm={biometricForm}
          setBiometricForm={setBiometricForm}
          scannerForm={scannerForm}
          setScannerForm={setScannerForm}
          latestCard={latestCard}
          isBusy={generateQrPin.isPending || verifyQrPinAttendance.isPending || issueAttendanceCard.isPending || revokeAttendanceCard.isPending || renewAttendanceCard.isPending || sendAttendanceCardWhatsApp.isPending || trustScannerDevice.isPending || scanAttendanceCard.isPending || createAttendanceDevice.isPending || mapBiometric.isPending || ingestBiometricLog.isPending}
          onGenerateQrPin={(staffId) => generateQrPin.mutate(staffId)}
          onVerifyQrPin={() => verifyQrPinAttendance.mutate()}
          onIssueCard={(staffId) => issueAttendanceCard.mutate(staffId)}
          onRevokeCard={(cardId) => revokeAttendanceCard.mutate(cardId)}
          onRenewCard={(cardId) => renewAttendanceCard.mutate(cardId)}
          onSendCardWhatsApp={(cardId) => sendAttendanceCardWhatsApp.mutate(cardId)}
          onTrustScannerDevice={() => trustScannerDevice.mutate()}
          onScanCard={() => scanAttendanceCard.mutate()}
          onCreateDevice={() => createAttendanceDevice.mutate()}
          onMapBiometric={() => mapBiometric.mutate()}
          onIngestBiometric={() => ingestBiometricLog.mutate()}
        />

        <StaffWorkScheduleSection
          selectedStaff={selectedStaff}
          actorUserId={actorUserId}
          canManage={canManageStaff}
        />

        <section className="rounded-[32px] border border-slate-800 bg-slate-950/75 p-5 shadow-2xl shadow-black/20">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-[0.3em] text-amber-300">PAYROLL RUN</p>
              <h3 className="mt-2 text-2xl font-black text-white">مسيرات المرتبات النهائية</h3>
              <p className="mt-1 text-sm leading-6 text-slate-500">ده قفل رسمي للمرتب: draft للمراجعة، approved للقفل، paid للدفع. التقدير داخل الـ Drawer مش مرتب نهائي.</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-[150px_150px_auto]">
              <input type="date" className={inputClass} value={payrollPeriod.from} onChange={(event) => setPayrollPeriod({ ...payrollPeriod, from: event.target.value })} />
              <input type="date" className={inputClass} value={payrollPeriod.to} onChange={(event) => setPayrollPeriod({ ...payrollPeriod, to: event.target.value })} />
              <button disabled={!canManagePayroll || createPayrollRun.isPending} onClick={() => createPayrollRun.mutate()} className={`${actionButton} bg-amber-300 text-slate-950 hover:bg-amber-200`}>{createPayrollRun.isPending ? 'جارٍ الإنشاء...' : 'إنشاء Draft'}</button>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            {((payrollRunsQuery.data?.runs ?? []) as any[]).map((run) => (
              <div key={run.id} className="grid gap-3 rounded-3xl border border-slate-800 bg-slate-950/70 p-4 xl:grid-cols-[1fr_auto]">
                <div className="grid gap-3 md:grid-cols-5">
                  <ReportMetric label="الفترة" value={`${run.periodStart} → ${run.periodEnd}`} hint={(run.runType === 'correction' ? 'تصحيح / ' : '') + run.status} />
                  <ReportMetric label="الموظفين" value={run.staffCount ?? 0} hint="داخل المسيرة" />
                  <ReportMetric label="الإجمالي" value={formatMoney(run.grossTotal ?? 0)} hint="قبل القفل" />
                  <ReportMetric label="خصومات" value={formatMoney(run.deductionsTotal ?? 0)} hint="خصم + غرامة" />
                  <ReportMetric label="الصافي" value={formatMoney(run.netTotal ?? 0)} hint={(run.paymentStatus || 'unpaid') + ' / متبقي ' + formatMoney(run.outstandingAmount ?? run.netTotal ?? 0)} strong />
                </div>
                <div className="flex min-w-[240px] flex-col gap-2">
                  <select className={inputClass} value={payrollCashboxId} onChange={(event) => setPayrollCashboxId(event.target.value)}>

                    <option value="">اختر خزنة الدفع</option>

                    {cashboxes.map((box) => <option key={box.id} value={box.id}>{box.name}</option>)}

                  </select>

                  <input className={inputClass} value={paymentRef} onChange={(event) => setPaymentRef(event.target.value)} placeholder="مرجع الدفع اختياري" />
                  <input className={inputClass} value={payrollPaymentAmount} onChange={(event) => setPayrollPaymentAmount(event.target.value)} placeholder="قيمة الدفع: اتركها فارغة لدفع المتبقي" />
                  <div className="grid grid-cols-2 gap-2">
                    <button disabled={!canExportPayroll || exportPayrollCsv.isPending} onClick={() => exportPayrollCsv.mutate(run.id)} className={`${actionButton} bg-slate-800 text-slate-100 hover:bg-slate-700`}>CSV</button>
                    <button disabled={!canExportPayroll || exportPayrollHtml.isPending} onClick={() => exportPayrollHtml.mutate(run.id)} className={`${actionButton} bg-slate-800 text-slate-100 hover:bg-slate-700`}>HTML</button>
                  </div>
                  {run.status === 'draft' && <button disabled={!canApprovePayroll || approvePayrollRun.isPending} onClick={() => approvePayrollRun.mutate(run.id)} className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>اعتماد وقفل</button>}
                  {run.status === 'approved' && <button disabled={!canPayPayroll || payPayrollRun.isPending || !payrollCashboxId} onClick={() => payPayrollRun.mutate(run.id)} className={`${actionButton} bg-sky-500 text-white hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50`}>{payPayrollRun.isPending ? 'جارٍ الدفع...' : ((run.paymentStatus === 'partial') ? 'دفع المتبقي / دفعة جزئية' : 'دفع من الخزنة')}</button>}
                  {(run.status === 'approved' || run.status === 'paid') && run.runType !== 'correction' && <><input className={inputClass} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} placeholder="سبب التصحيح الرسمي" /><button disabled={!canCorrectPayroll || createCorrectionRun.isPending || correctionReason.trim().length < 5} onClick={() => createCorrectionRun.mutate(run.id)} className={`${actionButton} bg-rose-500 text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50`}>إنشاء تصحيح</button></>}
                  {run.status === 'paid' && <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-center text-sm font-black text-emerald-100">مدفوع</div>}
                </div>
              </div>
            ))}
            {!((payrollRunsQuery.data?.runs ?? []) as any[]).length && <EmptyBlock title="لا توجد مسيرات مرتبات" description="أنشئ Draft بعد مراجعة ساعات العمل والخصومات. لا تدفع من الأرقام التقديرية." />}
          </div>
        </section>
      </main>

      {status && <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-300">{status}</div>}

      {drawerMode && (
        <CommandDrawer
          mode={drawerMode}
          form={form}
          setForm={setForm}
          selectedStaff={selectedStaff}
          assign={assign}
          setAssign={setAssign}
          shiftTestMode={shiftTestMode}
          setShiftTestMode={setShiftTestMode}
          cashboxes={cashboxes}
          openSessions={openSessions}
          selectedCashboxName={selectedCashboxName}
          selectedShiftName={selectedShiftName}
          saveStaff={() => saveStaff.mutate()}
          assignCashbox={() => assignCashbox.mutate()}
          assignShift={() => assignShift.mutate()}
          closeShift={() => closeShift.mutate()}
          attendanceOnlyCheckIn={() => selectedStaffId && attendanceOnlyCheckIn.mutate(selectedStaffId)}
          attendanceOnlyCheckOut={() => selectedStaffId && attendanceOnlyCheckOut.mutate(selectedStaffId)}
          isSaving={saveStaff.isPending}
          isAssigning={assignCashbox.isPending || assignShift.isPending || closeShift.isPending || attendanceOnlyCheckIn.isPending || attendanceOnlyCheckOut.isPending}
          canManageStaff={canManageStaff}
          canControlShift={canControlShift}
          canViewPayroll={canViewPayroll}
          canManagePayroll={canManagePayroll}
          canApprovePayroll={canApprovePayroll}
          canPayPayroll={canPayPayroll}
          canExportPayroll={canExportPayroll}
          canCorrectPayroll={canCorrectPayroll}
          canViewIntelligence={canViewIntelligence}
          canActOnIntelligence={canActOnIntelligence}
          startEdit={selectedStaff ? () => startEdit(selectedStaff) : undefined}
          startOperate={selectedStaff ? () => startOperate(selectedStaff) : undefined}
          report={staffReportQuery.data ?? null}
          intelligence={staffIntelligenceQuery.data ?? null}
          intelligenceActions={selectedActions}
          resolveIntelligenceAction={(input) => resolveIntelligenceAction.mutate(input)}
          isResolvingIntelligenceAction={resolveIntelligenceAction.isPending}
          reportPeriod={reportPeriod}
          setReportPeriod={setReportPeriod}
          adjustment={adjustment}
          setAdjustment={setAdjustment}
          addAdjustment={() => addAdjustment.mutate()}
          isAddingAdjustment={addAdjustment.isPending}
          status={status}
          close={closeDrawer}
        />
      )}
    </ModuleShell>
  );
}

function StaffOperationCard({ row, selected, cashboxLabel, shiftLabel, onInspect, onOperate }: { row: SalesStaffRow; selected: boolean; cashboxLabel: string; shiftLabel: string; onInspect: () => void; onOperate: () => void }) {
  const state = staffState(row);
  const primaryLabel = state.key === 'ready' ? 'عرض السياق' : state.key === 'attendance' ? 'عرض الحضور' : state.key === 'blocked' ? 'مراجعة الحالة' : state.key === 'idle' ? 'تسجيل حضور' : state.key === 'partial' ? 'ربط خزنة' : 'إصلاح التشغيل';
  return (
    <article onClick={onInspect} className={`cursor-pointer rounded-[30px] border p-5 shadow-lg transition hover:-translate-y-0.5 ${cardClass(row, selected)}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className={`h-3.5 w-3.5 rounded-full shadow-lg ${dotClass(row)}`} />
            <span className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">{state.headline}</span>
          </div>
          <h3 className="mt-3 text-2xl font-black text-white">{row.name}</h3>
          <p className="mt-1 text-xs font-bold text-slate-400">{roleLabels[row.role]} · {attendanceLabel(row)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className={`rounded-full border px-2.5 py-1 text-xs ${roleBadgeClass(row.role)}`}>{roleLabels[row.role]}</span>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300">{state.label}</span>
          </div>
        </div>
        {state.tone === 'danger' && <span className="rounded-2xl bg-rose-400 px-3 py-1 text-xs font-black text-slate-950">STOP</span>}
        {state.tone === 'warn' && <span className="rounded-2xl bg-amber-300 px-3 py-1 text-xs font-black text-slate-950">FIX</span>}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <MiniInfo label="الحضور" value={attendanceLabel(row)} emphasis={!hasOpenAttendance(row) && row.status === 'active'} />
        <MiniInfo label="الخزنة" value={cashboxLabel} emphasis={!row.activeCashboxId && row.status === 'active'} />
        <MiniInfo label="مبيعات اليوم" value={formatMoney(row.todaySalesTotal ?? row.salesTotal ?? 0)} />
        <MiniInfo label="عدد الفواتير" value={row.todaySalesCount ?? row.salesCount ?? 0} />
      </div>

      {(state.key === 'risk' || state.key === 'partial' || state.key === 'idle') && (
        <InlineAlert title={state.label} description={state.key === 'idle' ? 'الموظف نشط لكن بلا شيفت ولا خزنة. ده فراغ تشغيلي.' : 'التشغيل ناقص. افتح Drawer وخد قرار محدد.'} />
      )}

      <div className="mt-5 grid grid-cols-[1fr_auto] gap-2">
        <button
          onClick={(event) => { event.stopPropagation(); onOperate(); }}
          className={`${actionButton} ${state.tone === 'danger' ? 'bg-rose-400 text-slate-950 hover:bg-rose-300' : state.tone === 'warn' ? 'bg-amber-300 text-slate-950 hover:bg-amber-200' : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'}`}
        >{primaryLabel}</button>
        <button
          onClick={(event) => { event.stopPropagation(); onInspect(); }}
          className={`${actionButton} border border-slate-700 text-slate-200 hover:bg-slate-800`}
        >فتح</button>
      </div>
    </article>
  );
}

function CommandDrawer(props: {
  mode: DrawerMode;
  form: typeof emptyForm;
  setForm: (form: typeof emptyForm) => void;
  selectedStaff: SalesStaffRow | null;
  assign: { cashboxId: string; shiftId: string };
  setAssign: (assign: { cashboxId: string; shiftId: string }) => void;
  shiftTestMode: boolean;
  setShiftTestMode: (enabled: boolean) => void;
  cashboxes: CashboxLite[];
  openSessions: DrawerSessionLite[];
  selectedCashboxName: (cashboxId?: string | null) => string;
  selectedShiftName: (shiftId?: string | null) => string;
  saveStaff: () => void;
  assignCashbox: () => void;
  assignShift: () => void;
  closeShift: () => void;
  attendanceOnlyCheckIn: () => void;
  attendanceOnlyCheckOut: () => void;
  isSaving: boolean;
  isAssigning: boolean;
  canManageStaff: boolean;
  canControlShift: boolean;
  canViewPayroll: boolean;
  canManagePayroll: boolean;
  canApprovePayroll: boolean;
  canPayPayroll: boolean;
  canExportPayroll: boolean;
  canCorrectPayroll: boolean;
  canViewIntelligence: boolean;
  canActOnIntelligence: boolean;
  report: StaffReportSummary | null;
  intelligence: StaffIntelligenceSnapshot | null;
  intelligenceActions: StaffIntelligenceActionRow[];
  resolveIntelligenceAction: (input: { actionId: string; status?: 'approved' | 'rejected' | 'resolved'; note?: string | null }) => void;
  isResolvingIntelligenceAction: boolean;
  reportPeriod: { from: string; to: string };
  setReportPeriod: (period: { from: string; to: string }) => void;
  adjustment: typeof emptyAdjustment;
  setAdjustment: (adjustment: typeof emptyAdjustment) => void;
  addAdjustment: () => void;
  isAddingAdjustment: boolean;
  status?: string;
  startEdit?: () => void;
  startOperate?: () => void;
  close: () => void;
}) {
  const isForm = props.mode === 'create' || props.mode === 'edit';
  const selectedState = props.selectedStaff ? staffState(props.selectedStaff) : null;
  const title = props.mode === 'create' ? 'Add Staff' : props.mode === 'edit' ? 'Edit Staff' : props.mode === 'operate' ? 'Operational Decision' : 'Staff Context';
  const [tab, setTab] = useState<'context' | 'operations' | 'report' | 'payroll' | 'intelligence'>(props.mode === 'operate' ? 'operations' : 'context');

  return (
    <div className="fixed inset-0 z-50 flex justify-start bg-slate-950/75 backdrop-blur-md" onMouseDown={props.close}>
      <aside className="h-full w-full max-w-[560px] overflow-y-auto border-r border-slate-700 bg-slate-950 shadow-[24px_0_80px_rgba(0,0,0,0.45)]" onMouseDown={(event) => event.stopPropagation()}>
        <div className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/95 p-5 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-[0.28em] text-emerald-300">DECISION DRAWER</p>
              <h3 className="mt-2 text-2xl font-black text-white">{title}</h3>
              <p className="mt-1 text-sm text-slate-500">سياق قرار سريع. التفاصيل الثقيلة في Tabs، مش scroll طويل يخنق الشاشة.</p>
            </div>
            <button onClick={props.close} className="rounded-2xl border border-slate-700 px-4 py-2 text-sm font-bold text-slate-300 hover:bg-slate-800">إغلاق</button>
          </div>
        </div>

        <div className="space-y-5 p-5">
          {props.status && <div className="rounded-2xl border border-amber-400/30 bg-amber-950/20 px-4 py-3 text-sm font-bold leading-6 text-amber-100">{props.status}</div>}
          {!isForm && props.selectedStaff && (
            <div className={`rounded-[28px] border p-5 ${cardClass(props.selectedStaff, true)}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Selected operator</span>
                  <h4 className="mt-2 text-2xl font-black text-white">{props.selectedStaff.name}</h4>
                    <p className="mt-1 text-xs font-bold text-slate-400">{roleLabels[props.selectedStaff.role]} · {attendanceLabel(props.selectedStaff)}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className={`rounded-full border px-2.5 py-1 text-xs ${roleBadgeClass(props.selectedStaff.role)}`}>{roleLabels[props.selectedStaff.role]}</span>
                    {selectedState && <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300">{selectedState.label}</span>}
                  </div>
                </div>
                <span className={`mt-1 h-4 w-4 rounded-full shadow-lg ${dotClass(props.selectedStaff)}`} />
              </div>
              <div className="mt-5 space-y-2 text-sm">
                <Row label="الحضور" value={attendanceDetail(props.selectedStaff)} />
                <Row label="الشيفت" value={props.selectedShiftName(props.selectedStaff.activeShiftId)} />
                <Row label="الخزنة" value={props.selectedStaff.activeCashboxName || props.selectedCashboxName(props.selectedStaff.activeCashboxId)} />
                <Row label="المستخدم" value={props.selectedStaff.username || props.selectedStaff.userId || 'غير مربوط'} />
                <Row label="مبيعات اليوم" value={`${formatMoney(props.selectedStaff.todaySalesTotal ?? props.selectedStaff.salesTotal ?? 0)} / ${props.selectedStaff.todaySalesCount ?? props.selectedStaff.salesCount ?? 0}`} />
                <Row label="نظام المرتب" value={`${props.selectedStaff.workingDaysPerMonth ?? 26} يوم × ${props.selectedStaff.workingHoursPerDay ?? 8} ساعة`} />
                <Row label="اليومية / الساعة" value={`${formatMoney(props.selectedStaff.dailyRate ?? 0)} / ${formatMoney(props.selectedStaff.hourlyRate ?? 0)}`} />
                <Row label="إجمالي المبيعات" value={`${formatMoney(props.selectedStaff.salesTotal ?? 0)} / ${props.selectedStaff.salesCount ?? 0}`} />
                <Row label="آخر بيع" value={props.selectedStaff.lastSaleAt ? new Date(props.selectedStaff.lastSaleAt).toLocaleString('ar-EG') : '—'} />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button disabled={!props.startOperate} onClick={() => { props.startOperate?.(); setTab('operations'); }} className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>تشغيل</button>
                <button disabled={!props.startEdit} onClick={props.startEdit} className={`${actionButton} border border-slate-700 text-slate-200 hover:bg-slate-800`}>تعديل</button>
              </div>
            </div>
          )}

          {!isForm && props.selectedStaff && (
            <div className="grid grid-cols-5 gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-2">
              <DrawerTabButton active={tab === 'context'} onClick={() => setTab('context')} label="السياق" />
              <DrawerTabButton active={tab === 'operations'} onClick={() => setTab('operations')} label="التشغيل" />
              <DrawerTabButton active={tab === 'report'} onClick={() => setTab('report')} label="التقرير" disabled={!props.canViewPayroll} />
              <DrawerTabButton active={tab === 'payroll'} onClick={() => setTab('payroll')} label="المرتب" disabled={!props.canManagePayroll} />
              <DrawerTabButton active={tab === 'intelligence'} onClick={() => setTab('intelligence')} label="الذكاء" disabled={!props.canViewIntelligence} />
            </div>
          )}

          {!isForm && props.selectedStaff && props.canViewIntelligence && tab === 'intelligence' && (
            <StaffIntelligencePanel
              snapshot={props.intelligence}
              actions={props.intelligenceActions}
              resolveAction={props.resolveIntelligenceAction}
              isResolving={props.isResolvingIntelligenceAction}
            />
          )}

          {!isForm && props.selectedStaff && props.canViewPayroll && tab === 'report' && props.report && (
            <StaffPerformanceReport report={props.report} period={props.reportPeriod} setPeriod={props.setReportPeriod} />
          )}

          {props.selectedStaff && !isForm && props.canManagePayroll && tab === 'payroll' && (
            <PayrollAdjustmentPanel adjustment={props.adjustment} setAdjustment={props.setAdjustment} addAdjustment={props.addAdjustment} isAdding={props.isAddingAdjustment} />
          )}

          {isForm && (
            <div className="space-y-3">
              <Field label="اسم الموظف"><input className={inputClass} value={props.form.name} onChange={(event) => props.setForm({ ...props.form, name: event.target.value })} /></Field>
              <Field label="الهاتف"><input className={inputClass} value={props.form.phone} onChange={(event) => props.setForm({ ...props.form, phone: event.target.value })} /></Field>
              <Field label="الدور"><select className={inputClass} value={props.form.role} onChange={(event) => props.setForm({ ...props.form, role: event.target.value as StaffRole })}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field label="الراتب الأساسي"><input className={inputClass} value={props.form.baseSalary} onChange={(event) => props.setForm({ ...props.form, baseSalary: event.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="أيام العمل / شهر"><input className={inputClass} value={props.form.workingDaysPerMonth} onChange={(event) => props.setForm({ ...props.form, workingDaysPerMonth: event.target.value })} /></Field>
                <Field label="ساعات العمل / يوم"><input className={inputClass} value={props.form.workingHoursPerDay} onChange={(event) => props.setForm({ ...props.form, workingHoursPerDay: event.target.value })} /></Field>
              </div>
              <Field label="طريقة حساب المرتب"><select className={inputClass} value={props.form.salaryMode} onChange={(event) => props.setForm({ ...props.form, salaryMode: event.target.value as typeof emptyForm.salaryMode })}><option value="days_hours">أيام + ساعات</option><option value="days">بالأيام فقط</option><option value="hours">بالساعات فقط</option><option value="fixed_monthly">شهري ثابت مع خصم غياب</option></select></Field>
              <Field label="الحالة"><select className={inputClass} value={props.form.status} onChange={(event) => props.setForm({ ...props.form, status: event.target.value as StaffStatus })}>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field label="User ID اختياري"><input className={inputClass} value={props.form.userId} onChange={(event) => props.setForm({ ...props.form, userId: event.target.value })} placeholder="فارغ = Staff مستقل عن users" /></Field>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <button disabled={!props.canManageStaff || !props.form.name.trim() || props.isSaving} onClick={props.saveStaff} className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>{props.isSaving ? 'جارٍ الحفظ...' : 'حفظ'}</button>
                <button onClick={props.close} className={`${actionButton} border border-slate-700 text-slate-300 hover:bg-slate-800`}>إلغاء</button>
              </div>
            </div>
          )}

          {props.selectedStaff && tab === 'operations' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-4 text-sm leading-6 text-emerald-100">Unified Staff Session: الحضور = موظف + دور + شيفت + خزنة. كل حركة مالية هتتسجل باسم الموظف الظاهر هنا.</div>
              {!props.selectedStaff.activeShiftId && !isAttendanceOnly(props.selectedStaff) && <>
                <div className="rounded-2xl border border-sky-500/25 bg-sky-950/15 p-4 text-sm leading-6 text-sky-100">لو الموظف محتاج حضور فقط بدون خزنة، استخدم الزر الأزرق. لو هيبيع ويمسك خزنة، اختار الخزنة وافتح شيفت.</div>
                <button disabled={!props.canControlShift || props.isAssigning} onClick={props.attendanceOnlyCheckIn} className={`${actionButton} w-full bg-sky-400 text-slate-950 hover:bg-sky-300`}>تسجيل حضور فقط بدون خزنة</button>
                <Field label="تسجيل حضور على خزنة"><select className={inputClass} value={props.assign.cashboxId} onChange={(event) => props.setAssign({ ...props.assign, cashboxId: event.target.value })}><option value="">اختر خزنة الحضور/الشيفت</option>{props.cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name || cashbox.code || cashbox.id}</option>)}</select></Field>
                <Field label="أو ربط شيفت مفتوح"><select className={inputClass} value={props.assign.shiftId} onChange={(event) => props.setAssign({ ...props.assign, shiftId: event.target.value })}><option value="">اختياري — اختر شيفت مفتوح</option>{props.openSessions.map((session) => <option key={session.id} value={session.id}>{session.cashboxName || session.cashboxId || session.id} · {shortId(session.id)}</option>)}</select></Field>
                {!props.assign.shiftId && <label className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-950/15 px-4 py-3 text-xs font-bold text-amber-100"><span>Test Mode: اختبار قصير لا يدخل Payroll النهائي</span><input type="checkbox" checked={props.shiftTestMode} onChange={(event) => props.setShiftTestMode(event.target.checked)} /></label>}
                <button disabled={!props.canControlShift || (!props.assign.shiftId && !props.assign.cashboxId) || props.isAssigning} onClick={props.assignShift} className={`${actionButton} w-full bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>{props.assign.shiftId ? 'ربط شيفت مفتوح باسم الموظف' : 'تسجيل حضور وفتح شيفت'}</button>
              </>}
              {props.selectedStaff.activeShiftId == null && isAttendanceOnly(props.selectedStaff) && <>
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-4 text-sm text-emerald-100">الموظف حاضر بدون خزنة. لو محتاج يتحول للبيع، سجل انصرافه أولًا ثم افتح شيفت خزنة من نفس الشاشة.</div>
                <button disabled={!props.canControlShift || props.isAssigning} onClick={props.attendanceOnlyCheckOut} className={`${actionButton} w-full bg-rose-500 text-white hover:bg-rose-400`}>تسجيل انصراف حضور فقط</button>
              </>}
              {props.selectedStaff.activeShiftId && !props.selectedStaff.activeCashboxId && <>
                <Field label="ربط خزنة بالشيفت الحالي"><select className={inputClass} value={props.assign.cashboxId} onChange={(event) => props.setAssign({ ...props.assign, cashboxId: event.target.value })}><option value="">اختر خزنة</option>{props.cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name || cashbox.code || cashbox.id}</option>)}</select></Field>
                <button disabled={!props.canControlShift || !props.assign.cashboxId || props.isAssigning} onClick={props.assignCashbox} className={`${actionButton} w-full bg-sky-500 text-white hover:bg-sky-400`}>ربط الخزنة باسم الموظف</button>
              </>}
              {props.selectedStaff.activeShiftId && <>
                <div className="rounded-2xl border border-slate-700 bg-slate-950/80 p-4 text-sm text-slate-300">الشيفت مفتوح باسم <b className="text-white">{props.selectedStaff.name}</b> ({roleLabels[props.selectedStaff.role]}) على خزنة: <b className="text-white">{props.selectedStaff.activeCashboxName || props.selectedCashboxName(props.selectedStaff.activeCashboxId)}</b></div>
                <button disabled={!props.canControlShift || props.isAssigning} onClick={props.closeShift} className={`${actionButton} w-full bg-rose-500 text-white hover:bg-rose-400`}>تسجيل انصراف وإغلاق الشيفت</button>
              </>}
            </div>
          )}

          {props.mode === 'inspect' && !props.selectedStaff && <EmptyBlock title="لا يوجد موظف مختار" description="اختار كارت من اللوحة أو أضف Staff جديد." />}
        </div>
      </aside>
    </div>
  );
}

function DrawerTabButton({ active, onClick, label, disabled = false }: { active: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return <button disabled={disabled} onClick={onClick} className={`rounded-xl px-3 py-2 text-xs font-black transition ${disabled ? 'cursor-not-allowed text-slate-700 opacity-50' : active ? 'bg-emerald-400 text-slate-950' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`}>{label}</button>;
}

function StaffPerformanceReport({ report, period, setPeriod }: { report: StaffReportSummary; period: { from: string; to: string }; setPeriod: (period: { from: string; to: string }) => void }) {
  return <section className="rounded-[28px] border border-slate-800 bg-slate-950/70 p-5">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold tracking-[0.25em] text-emerald-300">STAFF REPORT</p><h4 className="mt-2 text-xl font-black text-white">تقرير الموظف</h4></div><div className="grid grid-cols-2 gap-2 text-xs"><input type="date" className={inputClass} value={period.from} onChange={(event) => setPeriod({ ...period, from: event.target.value })} /><input type="date" className={inputClass} value={period.to} onChange={(event) => setPeriod({ ...period, to: event.target.value })} /></div></div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      <ReportMetric label="أيام العمل" value={`${report.attendance.workedDays} / ${report.attendance.expectedDays}`} hint={'رصيد يومي ' + (report.attendance.workedDayCredits ?? report.attendance.workedDays) + ' / كامل ' + (report.attendance.fullWorkedDays ?? 0)} />
      <ReportMetric label="ساعات العمل" value={report.attendance.hoursWorked.toFixed(2)} hint={'متوقع ' + report.attendance.expectedHours.toFixed(2) + ' / ناقص ' + report.attendance.missingHours.toFixed(2) + ' / مدفوع ' + (report.attendance.payableRegularHours ?? report.attendance.hoursWorked).toFixed(2)} />
      <ReportMetric label="مبيعات الفترة" value={formatMoney(report.sales.total)} hint={String(report.sales.count) + ' فاتورة'} />
      <ReportMetric label="مستحق بالأيام" value={formatMoney(report.payroll.earnedByDays)} hint={'يومية = ' + formatMoney(report.payroll.dailyRate)} />
      <ReportMetric label="مستحق بالساعات" value={formatMoney(report.payroll.earnedByHours)} hint={'ساعة = ' + formatMoney(report.payroll.hourlyRate)} />
      <ReportMetric label="إضافي / غياب" value={`${formatMoney(report.payroll.overtimeAmount)} / ${formatMoney(report.payroll.attendancePenalty)}`} hint={'نمط: ' + report.payroll.salaryMode} />
      <ReportMetric label="صافي تقديري" value={formatMoney(report.payroll.netEstimated)} hint={'خصم ' + formatMoney(report.payroll.deductions) + ' / إضافة ' + formatMoney(report.payroll.additions)} strong />
    </div>
    <AttendanceDebugPanel report={report} />
    <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/70 p-3"><div className="mb-2 text-sm font-black text-slate-200">آخر خصومات / إضافات</div>{report.adjustments.length ? report.adjustments.slice(0, 5).map((item) => <div key={item.id} className="flex items-center justify-between border-b border-slate-800 py-2 text-xs last:border-0"><span className="font-bold text-slate-200">{adjustmentLabels[item.type]} · {item.reason}</span><span className={item.type === 'bonus' || item.type === 'allowance' ? 'text-emerald-300' : 'text-rose-300'}>{formatMoney(item.amount)}</span></div>) : <div className="text-sm text-slate-500">لا توجد خصومات أو غرامات في الفترة.</div>}</div>
  </section>;
}

function AttendanceDebugPanel({ report }: { report: StaffReportSummary }) {
  const debug = report.attendanceDebug;
  if (!debug) return null;
  const issueTone = (severity: string) => severity === 'error' ? 'text-rose-200 border-rose-500/35 bg-rose-950/20' : severity === 'warning' ? 'text-amber-100 border-amber-500/35 bg-amber-950/20' : 'text-slate-300 border-slate-700 bg-slate-950/70';
  return <div className="mt-4 rounded-2xl border border-sky-500/25 bg-sky-950/10 p-3">
    <div className="flex items-center justify-between gap-3"><div><div className="text-sm font-black text-sky-100">Attendance Debug</div><div className="mt-1 text-[11px] text-slate-500">{debug.debug.formulaVersion}</div></div><div className="rounded-xl border border-slate-700 px-2 py-1 text-[11px] text-slate-300">{debug.sessions.length} session</div></div>
    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2"><span className="text-slate-500">رصيد الأيام</span><div className="font-black text-slate-100">{debug.workedDayCredits} / {debug.expectedDays}</div></div>
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2"><span className="text-slate-500">مشاكل التحقق</span><div className={debug.issues.some((i) => i.severity === 'error') ? 'font-black text-rose-200' : 'font-black text-emerald-200'}>{debug.issues.length}</div></div>
    </div>
    {debug.issues.length ? <div className="mt-3 space-y-2">{debug.issues.slice(0, 4).map((issue, index) => <div key={issue.code + index} className={`rounded-xl border p-2 text-[11px] leading-5 ${issueTone(issue.severity)}`}><b>{issue.code}</b> · {issue.message}</div>)}</div> : <div className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-950/10 p-2 text-[11px] text-emerald-100">لا توجد مشاكل تحقق في جلسات الحضور.</div>}
    {debug.dayBreakdown.length ? <div className="mt-3 max-h-28 overflow-auto rounded-xl border border-slate-800">{debug.dayBreakdown.slice(-6).map((day) => <div key={day.date} className="flex items-center justify-between border-b border-slate-800 px-2 py-1 text-[11px] last:border-0"><span className="text-slate-400">{day.date}</span><span className="font-bold text-slate-100">{day.hours}h / {day.dayCredit}d</span></div>)}</div> : null}
  </div>;
}

function PayrollAdjustmentPanel({ adjustment, setAdjustment, addAdjustment, isAdding }: { adjustment: typeof emptyAdjustment; setAdjustment: (adjustment: typeof emptyAdjustment) => void; addAdjustment: () => void; isAdding: boolean }) {
  return <section className="rounded-[28px] border border-amber-500/25 bg-amber-950/10 p-5"><p className="text-xs font-bold tracking-[0.25em] text-amber-300">PAYROLL CONTROL</p><h4 className="mt-2 text-xl font-black text-white">خصم / غرامة / إضافة</h4><p className="mt-1 text-xs leading-5 text-slate-500">أي خصم بدون سبب واضح = عبث محاسبي. الحركة هنا بتدخل audit.</p><div className="mt-4 grid gap-3"><select className={inputClass} value={adjustment.type} onChange={(event) => setAdjustment({ ...adjustment, type: event.target.value as StaffPayrollAdjustmentType })}>{Object.entries(adjustmentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><input className={inputClass} value={adjustment.amount} onChange={(event) => setAdjustment({ ...adjustment, amount: event.target.value })} placeholder="القيمة" /><input type="date" className={inputClass} value={adjustment.effectiveDate} onChange={(event) => setAdjustment({ ...adjustment, effectiveDate: event.target.value })} /><textarea className={`${inputClass} min-h-[86px]`} value={adjustment.reason} onChange={(event) => setAdjustment({ ...adjustment, reason: event.target.value })} placeholder="سبب واضح: غياب بدون إذن، تلف عهدة، مكافأة أداء..." /><button disabled={isAdding || !adjustment.reason.trim() || Number(adjustment.amount || 0) <= 0} onClick={addAdjustment} className={`${actionButton} bg-amber-300 text-slate-950 hover:bg-amber-200`}>{isAdding ? 'جارٍ التسجيل...' : 'تسجيل الحركة'}</button></div></section>;
}

function ReportMetric({ label, value, hint, strong = false }: { label: string; value: ReactNode; hint: string; strong?: boolean }) {
  return <div className={`rounded-2xl border p-3 ${strong ? 'border-emerald-400/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-950/70'}`}><div className="text-[11px] text-slate-500">{label}</div><div className="mt-1 text-lg font-black text-slate-100">{value}</div><div className="mt-1 text-[11px] text-slate-500">{hint}</div></div>;
}
function AttendanceLiveControlSection({ overview, stats, payrollRisks, canControlShift, isBusy, onApprove, onReject }: { overview?: any; stats?: { scans: number; blocked: number; fraud: number; overrides: number; openSessions: number }; payrollRisks?: any; canControlShift: boolean; isBusy: boolean; onApprove: (overrideId: string) => void; onReject: (overrideId: string) => void }) {
  const summary = overview?.summary ?? {};
  const pending = overview?.pendingOverrides ?? [];
  const events = overview?.recentEvents ?? [];
  const devices = overview?.devices ?? [];
  const risks = payrollRisks?.rows ?? [];
  return (
    <section className="rounded-[32px] border border-cyan-500/20 bg-cyan-950/10 p-5 shadow-2xl shadow-black/20">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-cyan-300">LIVE CONTROL</p>
          <h3 className="mt-2 text-2xl font-black text-white">مركز التحكم الحي للحضور</h3>
          <p className="mt-1 text-sm leading-6 text-slate-500">شاشة التشغيل فقط: حالة الموظف، الخطر، الشيفت، الخزنة، والقرار التالي.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-5">
          <CommandMetric label="حاضر الآن" value={stats?.openSessions ?? summary.activeCount ?? 0} hint="جلسات مفتوحة" tone="ok" />
          <CommandMetric label="قرارات تحتاج اعتماد" value={stats?.overrides ?? summary.pendingOverrides ?? 0} hint="معلقة" tone={(stats?.overrides ?? summary.pendingOverrides ?? 0) ? 'warn' : 'ok'} />
          <CommandMetric label="لوحة المخاطر" value={stats?.fraud ?? summary.openFraudFlags ?? 0} hint="مفتوحة" tone={(stats?.fraud ?? summary.openFraudFlags ?? 0) ? 'danger' : 'ok'} />
          <CommandMetric label="تم منع scan من جهاز غير معتمد." value={stats?.blocked ?? summary.todayBlocked ?? 0} hint="اليوم" tone={(stats?.blocked ?? summary.todayBlocked ?? 0) ? 'danger' : 'ok'} />
          <CommandMetric label="المسح اليوم" value={stats?.scans ?? summary.todayScans ?? 0} hint="عدد المحاولات" tone="warn" />
        </div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-3">
          <div className="text-sm font-black text-white">طلبات المدير المعلقة</div>
          <div className="grid gap-3 md:grid-cols-2">
            {pending.slice(0, 6).map((item: any) => <div key={item.id} className="rounded-2xl border border-amber-500/25 bg-amber-950/10 p-3"><div className="text-sm font-black text-amber-100">{item.staffName}</div><div className="mt-1 text-xs text-slate-500">Risk {item.riskScore ?? 0} • {item.requestReason}</div><div className="mt-3 grid grid-cols-2 gap-2"><button disabled={!canControlShift || isBusy} onClick={() => onApprove(item.id)} className="rounded-xl bg-emerald-400 px-3 py-2 text-xs font-black text-slate-950 disabled:opacity-40">اعتماد</button><button disabled={!canControlShift || isBusy} onClick={() => onReject(item.id)} className="rounded-xl bg-rose-500 px-3 py-2 text-xs font-black text-white disabled:opacity-40">رفض</button></div></div>)}
            {!pending.length && <div className="text-sm text-slate-500">لا توجد طلبات معلقة.</div>}
          </div>
        </div>
        <div className="space-y-3">
          <div className="text-sm font-black text-white">آخر قرارات الحضور</div>
          <div className="space-y-2">
            {events.slice(0, 8).map((event: any) => <div key={event.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-3"><div className="flex items-center justify-between gap-2"><span className="text-sm font-black text-slate-100">{event.staffName || 'System'}</span><span className="text-[11px] text-slate-500">{event.enforcementAction}</span></div><div className="mt-1 text-xs text-slate-500">{event.eventType} • Risk {event.riskScore ?? 0}</div></div>)}
            {!events.length && <div className="text-sm text-slate-500">لا توجد أحداث بعد.</div>}
          </div>
        </div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-[1fr_0.9fr]">
        <div className="rounded-3xl border border-amber-500/25 bg-amber-950/10 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-amber-300">PAYROLL RISK BINDING</p>
          <div className="mt-3 space-y-2 text-sm leading-6">
            {risks.slice(0, 6).map((risk: any) => <div key={risk.staffId} className="rounded-2xl border border-amber-500/25 bg-amber-950/20 p-3 text-amber-100">{risk.staffName} • Flags {risk.fraudFlags} • Pending Overrides {risk.pendingOverrides}</div>)}
            {!risks.length && <div className="text-sm text-slate-500">لا توجد مخاطر مرتب مفتوحة للفترة الحالية.</div>}
          </div>
        </div>
        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-slate-400">TRUSTED DEVICES</p>
          <div className="mt-3 max-h-[220px] space-y-2 overflow-auto text-xs">
            {devices.slice(0, 8).map((device: any) => <div key={device.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-3 text-slate-300"><b>{device.label || `جهاز ${String(device.deviceKey || '').slice(-8)}`}</b><br />Device Key: {String(device.deviceKey || '').slice(0, 8)}...<br />Status: {device.status}</div>)}
            {!devices.length && <div className="text-slate-500">لا توجد أجهزة Scanner مرئية.</div>}
          </div>
        </div>
      </div>
    </section>
  );
}

function AttendanceIdentitySection({
  staff,
  overview,
  canControlShift,
  qrPinForm,
  setQrPinForm,
  latestQrPin,
  deviceForm,
  setDeviceForm,
  biometricForm,
  setBiometricForm,
  scannerForm,
  setScannerForm,
  latestCard,
  isBusy,
  onGenerateQrPin,
  onVerifyQrPin,
  onIssueCard,
  onRevokeCard,
  onRenewCard,
  onSendCardWhatsApp,
  onTrustScannerDevice,
  onApproveScannerDevice,
  onRejectScannerDevice,
  onCreateDevice,
  onMapBiometric,
  onIngestBiometric
}: {
  staff: SalesStaffRow[];
  overview: any;
  canControlShift: boolean;
  qrPinForm: { qrCode: string; pin: string; direction: 'IN' | 'OUT' };
  setQrPinForm: (value: { qrCode: string; pin: string; direction: 'IN' | 'OUT' }) => void;
  latestQrPin: any;
  deviceForm: { name: string; location: string; deviceType: string };
  setDeviceForm: (value: { name: string; location: string; deviceType: string }) => void;
  biometricForm: { staffId: string; deviceId: string; externalStaffId: string; direction: 'IN' | 'OUT' };
  setBiometricForm: (value: { staffId: string; deviceId: string; externalStaffId: string; direction: 'IN' | 'OUT' }) => void;
  scannerForm: { qrToken: string; deviceKey: string; label: string };
  setScannerForm: (value: { qrToken: string; deviceKey: string; label: string }) => void;
  latestCard: any;
  isBusy: boolean;
  onGenerateQrPin: (staffId: string) => void;
  onVerifyQrPin: () => void;
  onIssueCard: (staffId: string) => void;
  onRevokeCard: (cardId: string) => void;
  onRenewCard: (cardId: string) => void;
  onSendCardWhatsApp: (input: { cardId: string; pin?: string | null; employeeCode?: string | null } | string) => void;
  onTrustScannerDevice: () => void;
  onApproveScannerDevice: (deviceId: string) => void;
  onRejectScannerDevice: (deviceId: string) => void;
  onCreateDevice: () => void;
  onMapBiometric: () => void;
  onIngestBiometric: () => void;
}) {
  const devices = overview?.devices ?? [];
  const flags = overview?.flags ?? [];
  const recentLogs = overview?.recentLogs ?? [];
  const credentials = overview?.credentials ?? [];
  const cards = overview?.cards ?? [];
  const scannerDevices = overview?.scannerDevices ?? [];
  const mappings = overview?.mappings ?? [];
  const selectedStaffId = biometricForm.staffId || staff[0]?.id || '';
  const selectedStaff = staff.find((row) => row.id === selectedStaffId) ?? null;
  const pendingScannerDevices = scannerDevices.filter((device: any) => device.status === 'pending' || device.status === 'blocked');
  const latestQrPinPreview = latestQrPin?.staffId === selectedStaffId ? latestQrPin : null;
  const latestCardPreview = latestCard?.staffId === selectedStaffId ? latestCard : null;
  const reviewCard = latestCardPreview || latestQrPinPreview
    ? {
        staffName: latestCardPreview?.staffName || latestQrPinPreview?.staffName || selectedStaff?.name || 'غير معروف',
        staffCode: latestCardPreview?.staffCode || latestQrPinPreview?.staffCode || selectedStaffId || null,
        qrValue: latestCardPreview?.qrToken || latestQrPinPreview?.qrCode || null,
        pin: latestQrPinPreview?.pin || null,
        issuedAt: latestCardPreview?.issuedAt || latestQrPinPreview?.createdAt || null,
        cardId: latestCardPreview?.cardId || null
      }
    : null;

  return (
    <section className="rounded-[32px] border border-cyan-500/20 bg-slate-950/75 p-5 shadow-2xl shadow-black/20">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-cyan-300">IDENTITY ATTENDANCE</p>
          <h3 className="mt-2 text-2xl font-black text-white">Identity Tools + Fingerprint Sync</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">هذا الجزء للهوية فقط: إصدار QR/PIN وكروت الحضور، اعتماد أجهزة السكانر، وربط البصمة. تسجيل الحضور اليدوي يظل داخل Attendance Desk فقط.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-black">
          <span className="rounded-2xl border border-cyan-500/30 bg-cyan-950/25 px-4 py-3 text-cyan-100">أجهزة {devices.length}</span>
          <span className="rounded-2xl border border-emerald-500/30 bg-emerald-950/25 px-4 py-3 text-emerald-100">QR+PIN نشط {credentials.length}</span>
          <span className="rounded-2xl border border-violet-500/30 bg-violet-950/25 px-4 py-3 text-violet-100">Cards {cards.filter((c: any) => c.status === 'active').length}</span>
          <span className="rounded-2xl border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-rose-100">Flags {flags.length}</span>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-sm leading-6 text-amber-100">
        هذا القسم لم يعد يعمل كمنضدة حضور ثانية. احتفظ به لإصدار الكروت، إعادة إرسال واتساب، إعداد الأجهزة الموثوقة، ومراجعة الهوية/الاحتيال.
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-4">
        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4 xl:col-span-2">
          <p className="text-xs font-bold tracking-[0.25em] text-emerald-300">QR + PIN</p>
          <h4 className="mt-2 text-lg font-black text-white">Identity Tools + Fingerprint Sync</h4>
          <div className="mt-4 grid gap-3">
            <select className={inputClass} value={selectedStaffId} onChange={(e) => setBiometricForm({ ...biometricForm, staffId: e.target.value })}>
              {staff.map((row) => <option key={row.id} value={row.id}>{row.name} • {roleLabels[row.role]}</option>)}
            </select>
            <div className="grid gap-3 md:grid-cols-2">
              <button disabled={!canControlShift || isBusy || !selectedStaffId} onClick={() => onGenerateQrPin(selectedStaffId)} className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}>توليد QR + PIN</button>
              <button disabled={!canControlShift || isBusy || !selectedStaffId} onClick={() => onIssueCard(selectedStaffId)} className={`${actionButton} border border-violet-500/40 text-violet-100 hover:bg-violet-500/10`}>إصدار كارت للموظف</button>
            </div>
            {latestQrPinPreview && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs leading-6 text-emerald-100">
                <b>Last issued QR for review only</b><br />
                <b>Last issued PIN for review only</b><br />
                <span className="text-emerald-300/70">اعرضه مرة واحدة فقط. PIN لا يخزن نصيًا.</span>
              </div>
            )}
            <input className={inputClass} value={qrPinForm.qrCode} onChange={(e) => setQrPinForm({ ...qrPinForm, qrCode: e.target.value })} placeholder="QR Code" />
            <input className={inputClass} value={qrPinForm.pin} onChange={(e) => setQrPinForm({ ...qrPinForm, pin: e.target.value })} placeholder="PIN" />
            <select className={inputClass} value={qrPinForm.direction} onChange={(e) => setQrPinForm({ ...qrPinForm, direction: e.target.value as 'IN' | 'OUT' })}><option value="IN">حضور</option><option value="OUT">انصراف</option></select>
            <button disabled={!canControlShift || isBusy || !qrPinForm.qrCode || !qrPinForm.pin} onClick={onVerifyQrPin} className={`${actionButton} bg-cyan-400 text-slate-950 hover:bg-cyan-300`}>تنفيذ QR+PIN</button>
          </div>

          <div className="mt-4">
            {reviewCard ? (
              <AttendanceCardReview
                staffName={reviewCard.staffName}
                staffCode={reviewCard.staffCode}
                qrValue={reviewCard.qrValue}
                pin={reviewCard.pin}
                issuedAt={reviewCard.issuedAt}
                cardId={reviewCard.cardId}
                isBusy={isBusy}
                onSendWhatsApp={() => {
                  if (!reviewCard.cardId) return;
                  onSendCardWhatsApp({
                    cardId: reviewCard.cardId,
                    pin: reviewCard.pin,
                    employeeCode: reviewCard.staffCode
                  });
                }}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/50 p-4 text-sm text-slate-500">
                اختر موظفًا، ثم اضغط <b>توليد QR + PIN</b> وبعدها <b>إصدار كارت للموظف</b> لعرض آخر كارت صادر للمراجعة.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-violet-500/20 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-violet-300">DEVICE TRUST</p>
          <h4 className="mt-2 text-lg font-black text-white">طلبات اعتماد الأجهزة</h4>
          <div className="mt-4 grid gap-3">
            <input className={inputClass} value={scannerForm.label} onChange={(e) => setScannerForm({ ...scannerForm, label: e.target.value, qrToken: scannerForm.qrToken, deviceKey: scannerForm.deviceKey })} placeholder="إضافة جهاز" />
            <button disabled={!canControlShift || isBusy || !scannerForm.label.trim()} onClick={onTrustScannerDevice} className={`${actionButton} border border-violet-500/40 text-violet-100 hover:bg-violet-500/10`}>اعتماد الجهاز كموثوق</button>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-3 text-xs leading-5 text-slate-400">هوية الجهاز تدار محليًا من Electron. يعرض هذا القسم اسم العرض فقط، وليس مفتاح الثقة الكامل.</div>
            <div className="max-h-[220px] space-y-2 overflow-auto">
              {pendingScannerDevices.slice(0, 8).map((device: any) => <div key={device.id} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-xs leading-5 text-slate-300"><b>{device.label || `جهاز ${String(device.deviceKey || '').slice(-8)}`}</b><br />{String(device.deviceKey || '').slice(0, 8)}...<br />الحالة: {device.status}<div className="mt-2 grid grid-cols-2 gap-1"><button disabled={isBusy || !canControlShift} onClick={() => onApproveScannerDevice(device.id)} className="rounded-xl border border-emerald-500/30 px-2 py-1 text-emerald-100 disabled:opacity-40">اعتماد</button><button disabled={isBusy || !canControlShift} onClick={() => onRejectScannerDevice(device.id)} className="rounded-xl border border-rose-500/30 px-2 py-1 text-rose-100 disabled:opacity-40">رفض</button></div></div>)}
              {!pendingScannerDevices.length && <div className="rounded-2xl border border-slate-800 p-3 text-xs text-slate-500">لا توجد طلبات اعتماد أجهزة معلقة.</div>}
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-sky-300">FINGERPRINT SYNC</p>
          <h4 className="mt-2 text-lg font-black text-white">جهاز + ربط + سجل</h4>
          <div className="mt-4 grid gap-3">
            <input className={inputClass} value={deviceForm.name} onChange={(e) => setDeviceForm({ ...deviceForm, name: e.target.value })} placeholder="إضافة جهاز" />
            <input className={inputClass} value={deviceForm.location} onChange={(e) => setDeviceForm({ ...deviceForm, location: e.target.value })} placeholder="المكان / الفرع" />
            <button disabled={!canControlShift || isBusy || !deviceForm.name.trim()} onClick={onCreateDevice} className={`${actionButton} bg-sky-400 text-slate-950 hover:bg-sky-300`}>إضافة جهاز</button>
            <select className={inputClass} value={biometricForm.deviceId} onChange={(e) => setBiometricForm({ ...biometricForm, deviceId: e.target.value })}><option value="">اختر جهاز</option>{devices.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <select className={inputClass} value={biometricForm.staffId} onChange={(e) => setBiometricForm({ ...biometricForm, staffId: e.target.value })}><option value="">اختر موظف</option>{staff.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
            <input className={inputClass} value={biometricForm.externalStaffId} onChange={(e) => setBiometricForm({ ...biometricForm, externalStaffId: e.target.value })} placeholder="كود الموظف على جهاز البصمة" />
            <button disabled={!canControlShift || isBusy || !biometricForm.deviceId || !biometricForm.staffId || !biometricForm.externalStaffId} onClick={onMapBiometric} className={`${actionButton} border border-sky-500/40 text-sky-100 hover:bg-sky-500/10`}>ربط الموظف بالبصمة</button>
            <select className={inputClass} value={biometricForm.direction} onChange={(e) => setBiometricForm({ ...biometricForm, direction: e.target.value as 'IN' | 'OUT' })}><option value="IN">IN / حضور</option><option value="OUT">OUT / انصراف</option></select>
            <button disabled={!canControlShift || isBusy || !biometricForm.deviceId || !biometricForm.externalStaffId} onClick={onIngestBiometric} className={`${actionButton} bg-indigo-400 text-slate-950 hover:bg-indigo-300`}>مزامنة بصمة</button>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-rose-300">ANTI-FRAUD TRACE</p>
          <h4 className="mt-2 text-lg font-black text-white">سجل + Flags</h4>
          <div className="mt-4 max-h-[360px] space-y-2 overflow-auto">
            {cards.slice(0, 6).map((card: any) => <div key={card.cardId} className="rounded-2xl border border-violet-500/20 bg-violet-950/10 p-3 text-xs leading-5 text-violet-100"><b>{card.staffName}</b><br />{card.status}<div className="mt-2 grid grid-cols-3 gap-1"><button disabled={isBusy || card.status !== 'active'} onClick={() => onSendCardWhatsApp(card.cardId)} className="rounded-xl border border-emerald-500/30 px-2 py-1 text-emerald-100 disabled:opacity-40">WhatsApp</button><button disabled={isBusy} onClick={() => onRenewCard(card.cardId)} className="rounded-xl border border-amber-500/30 px-2 py-1 text-amber-100 disabled:opacity-40">تجديد</button><button disabled={isBusy || card.status !== 'active'} onClick={() => onRevokeCard(card.cardId)} className="rounded-xl border border-rose-500/30 px-2 py-1 text-rose-100 disabled:opacity-40">إبطال</button></div></div>)}
            {flags.map((flag: any) => <div key={flag.id} className="rounded-2xl border border-rose-500/25 bg-rose-950/15 p-3 text-xs leading-5 text-rose-100"><b>{flag.staffName}</b><br />{flag.code} • {flag.message}</div>)}
            {!flags.length && !cards.length && <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/10 p-3 text-xs text-emerald-100">لا توجد Flags مفتوحة.</div>}
            {recentLogs.slice(0, 6).map((log: any) => <div key={log.id} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-xs leading-5 text-slate-300"><b>{log.deviceName || log.deviceId}</b> • {log.direction}<br />{log.externalStaffId} • {log.occurredAt}<br />{log.processingError ? <span className="text-rose-300">{log.processingError}</span> : <span className="text-emerald-300">processed</span>}</div>)}
          </div>
          <div className="mt-3 text-[11px] leading-5 text-slate-500">Mappings active: {mappings.length}. الجهاز لا يكتب في Payroll مباشرة؛ أي سجل يتحول أولًا إلى Attendance Session.</div>
        </div>
      </div>
    </section>
  );
}

function AttendanceCardReview({
  staffName,
  staffCode,
  qrValue,
  pin,
  issuedAt,
  cardId,
  isBusy,
  onSendWhatsApp
}: {
  staffName: string;
  staffCode?: string | null;
  qrValue?: string | null;
  pin?: string | null;
  issuedAt?: string | null;
  cardId?: string | null;
  isBusy: boolean;
  onSendWhatsApp: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function renderQr() {
      if (!qrValue) {
        setQrDataUrl(null);
        return;
      }
      try {
        const qrModule = await import('qrcode');
        const toDataUrl =
          typeof (qrModule as any).toDataURL === 'function'
            ? (qrModule as any).toDataURL
            : typeof (qrModule as any).default?.toDataURL === 'function'
            ? (qrModule as any).default.toDataURL
            : null;
        if (!toDataUrl) throw new Error('QR renderer unavailable');
        const url = await toDataUrl(qrValue, { errorCorrectionLevel: 'M', margin: 1, width: 220 });
        if (!cancelled) setQrDataUrl(url);
      } catch {
        if (!cancelled) setQrDataUrl(null);
      }
    }

    void renderQr();
    return () => {
      cancelled = true;
    };
  }, [qrValue]);

  return (
    <div className="rounded-[28px] border border-violet-500/25 bg-gradient-to-br from-slate-950 via-slate-900 to-violet-950/20 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-[0.25em] text-violet-300">DAMAN POS</p>
          <h5 className="mt-2 text-xl font-black text-white">كارت حضور الموظف</h5>
          <p className="mt-1 text-sm text-slate-400">استخدم هذا الكارت لتسجيل الحضور والانصراف من محطة الحضور المعتمدة.</p>
        </div>
        <div className="rounded-2xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
          {issuedAt ? new Date(issuedAt).toLocaleString('ar-EG') : 'بانتظار الإصدار'}
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[220px_1fr]">
        <div className="flex min-h-[220px] items-center justify-center rounded-3xl border border-slate-700 bg-white p-3">
          {qrDataUrl ? <img src={qrDataUrl} alt="Attendance QR Code" className="h-[200px] w-[200px] rounded-2xl" /> : <div className="text-center text-sm text-slate-500">سيظهر QR Code هنا بعد الإصدار</div>}
        </div>

        <div className="grid gap-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-500">الموظف</div>
            <div className="mt-1 text-lg font-black text-white">{staffName}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-xs text-slate-500">الكود</div>
              <div className="mt-1 font-bold text-slate-100">{staffCode || 'غير متاح'}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-xs text-slate-500">PIN</div>
              <div className="mt-1 font-mono text-lg font-black tracking-[0.25em] text-emerald-200">{pin || 'غير متاح بعد'}</div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-xs text-slate-500">تاريخ الإصدار</div>
            <div className="mt-1 font-bold text-slate-100">{issuedAt ? new Date(issuedAt).toLocaleString('ar-EG') : 'غير متاح'}</div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              disabled={!cardId || isBusy}
              onClick={onSendWhatsApp}
              className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-black text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              إرسال الكارت عبر WhatsApp
            </button>
            {!pin ? <div className="self-center text-xs text-amber-300">ولّد QR + PIN أولًا حتى يظهر الـ PIN داخل الكارت والرسالة.</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function AttendanceDeskSection({ canControlShift, isBusy, onRefresh }: { canControlShift: boolean; isBusy: boolean; onRefresh: () => void }) {
  const [qrInput, setQrInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string; code?: string } | null>(null);
  const [lastScan, setLastScan] = useState<{ staffName: string; actionLabel: string | null; attendanceStateLabel: string | null } | null>(null);

  const scanMutation = useMutation({
    mutationFn: async (qrToken: string) => {
      const result = await window.daman.scanSalesStaffAttendanceCard({
        qrToken,
        scannerLabel: attendanceDeskScannerLabel,
        metadata: {
          appContext: 'staff_management_attendance_desk',
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          platform: window.daman.platform || 'unknown'
        }
      });
      if (!result.ok) {
        const error = new Error(result.error || 'فشل في قراءة البطاقة') as Error & { code?: string };
        error.code = result.code;
        throw error;
      }
      return result.data as any;
    },
    onSuccess: (data) => {
      const staffName = data?.staffName || 'غير معروف';
      const actionLabel = data?.action === 'IN' ? 'حضور' : data?.action === 'OUT' ? 'انصراف' : null;
      const attendanceStateLabel = backendAttendanceStateLabel(data?.result?.after?.status ?? data?.result?.status ?? data?.attendanceState);
      setFeedback({
        type: 'success',
        message: actionLabel ? `تم تسجيل ${actionLabel} للموظف` : 'تم تنفيذ حركة الحضور بنجاح'
      });
      setLastScan({ staffName, actionLabel, attendanceStateLabel });
      setQrInput('');
      onRefresh();
    },
    onError: (error: Error & { code?: string }) => {
      setFeedback({
        type: 'error',
        code: error.code,
        message: error.code === 'DEVICE_UNTRUSTED'
          ? 'هذا الجهاز غير معتمد. اعتمد الجهاز من طلبات اعتماد الأجهزة أولًا.'
          : error.code === 'DEVICE_ID_MISSING'
          ? 'تعذر تحديد هوية الجهاز. أعد تشغيل النظام أو تواصل مع المدير.'
          : error.message
      });
      setQrInput('');
    }
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!qrInput.trim()) {
      setFeedback({ type: 'error', message: 'امسح QR هنا أولًا...' });
      return;
    }
    setFeedback(null);
    scanMutation.mutate(qrInput.trim());
  };

  return (
    <section className="rounded-[32px] border border-emerald-500/20 bg-slate-950/75 p-5 shadow-2xl shadow-black/20">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-emerald-300">ATTENDANCE DESK</p>
          <h3 className="mt-2 text-2xl font-black text-white">محطة الحضور - Attendance Desk</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">مسح QR لتسجيل حضور أو انصراف بعد اعتماد الجهاز</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-black">
          <span className="rounded-2xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-slate-300">{attendanceDeskScannerLabel}</span>
        </div>
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-emerald-300">QR SCAN</p>
          <h4 className="mt-2 text-lg font-black text-white">ماسح QR للموظف</h4>
          <form onSubmit={handleSubmit} className="mt-4 grid gap-3">
            <input
              type="password"
              className={inputClass}
              value={qrInput}
              onChange={(event) => setQrInput(event.target.value)}
              placeholder="امسح QR هنا..."
              disabled={scanMutation.isPending}
            />
            <button
              type="submit"
              disabled={!canControlShift || isBusy || scanMutation.isPending}
              className={`${actionButton} bg-emerald-400 text-slate-950 hover:bg-emerald-300`}
            >
              {scanMutation.isPending ? 'جارٍ المسح...' : 'مسح وتسجيل'}
            </button>
          </form>

          {feedback && (
            <div className={`mt-4 rounded-2xl border p-3 text-sm leading-6 ${
              feedback.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-100'
                : feedback.code === 'DEVICE_UNTRUSTED'
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-100'
                : 'border-rose-500/30 bg-rose-950/20 text-rose-100'
            }`}>
              {feedback.message}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-4">
          <p className="text-xs font-bold tracking-[0.25em] text-sky-300">LAST SCAN</p>
          <h4 className="mt-2 text-lg font-black text-white">آخر مسح تم</h4>
          <div className="mt-4 space-y-3">
            {lastScan ? (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-sm leading-6 text-emerald-100">
                <b>{lastScan.staffName}</b><br />
                {lastScan.actionLabel ? `${lastScan.actionLabel} - تم التسجيل بنجاح` : 'تم تنفيذ الحركة بنجاح'}
                {lastScan.attendanceStateLabel ? <><br />الحالة: {lastScan.attendanceStateLabel}</> : null}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-500">
                لم يتم مسح أي QR بعد
              </div>
            )}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-3 text-xs leading-5 text-slate-400">
              هذا الجهاز يعمل كمحطة حضور تشغيلية داخل إدارة الموظفين.<br />
              هوية الجهاز تدار محليًا من Electron.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
function CommandMetric({ label, value, hint, tone }: { label: string; value: number; hint: string; tone: 'ok' | 'warn' | 'danger' | 'muted' }) {
  const cls = tone === 'danger' ? 'border-rose-500/40 bg-rose-950/25 text-rose-100' : tone === 'warn' ? 'border-amber-500/40 bg-amber-950/25 text-amber-100' : tone === 'ok' ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-100' : 'border-slate-800 bg-slate-950/70 text-slate-300';
  return <div className={`rounded-3xl border p-4 ${cls}`}><div className="text-xs opacity-70">{label}</div><div className="mt-2 text-3xl font-black">{value}</div><div className="mt-1 text-xs opacity-60">{hint}</div></div>;
}

function FilterButton({ active, onClick, label, count, danger = false }: { active: boolean; onClick: () => void; label: string; count: number; danger?: boolean }) {
  const activeClass = danger ? 'border-rose-400/70 bg-rose-950/35 text-rose-100' : 'border-emerald-400/60 bg-emerald-950/30 text-emerald-100';
  return <button onClick={onClick} className={`rounded-2xl border px-4 py-2 text-sm font-bold transition ${active ? activeClass : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'}`}>{label} <span className="text-xs opacity-60">{count}</span></button>;
}

function MiniInfo({ label, value, emphasis = false }: { label: string; value: ReactNode; emphasis?: boolean }) {
  return <div className={`rounded-2xl border p-3 ${emphasis ? 'border-amber-400/40 bg-amber-950/20' : 'border-slate-800 bg-slate-950/60'}`}><div className="text-[11px] text-slate-500">{label}</div><div className="mt-1 truncate font-bold text-slate-200">{value || '—'}</div></div>;
}

function InlineAlert({ title, description }: { title: string; description: string }) {
  return <div className="mt-4 rounded-2xl border border-amber-500/35 bg-amber-950/25 p-3 text-amber-100"><div className="text-sm font-black">{title}</div><div className="mt-1 text-xs opacity-80">{description}</div></div>;
}

function WarningLine({ tone, title, description }: { tone: 'danger' | 'warn' | 'ok'; title: string; description: string }) {
  const cls = tone === 'danger' ? 'border-rose-500/35 bg-rose-950/25 text-rose-100' : tone === 'warn' ? 'border-amber-500/35 bg-amber-950/25 text-amber-100' : 'border-emerald-500/35 bg-emerald-950/20 text-emerald-100';
  return <div className={`rounded-3xl border p-4 ${cls}`}><div className="text-sm font-black">{title}</div><div className="mt-1 text-xs leading-5 opacity-80">{description}</div></div>;
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-500">{label}</span><span className="max-w-[260px] truncate font-bold text-slate-200">{value}</span></div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="space-y-2 text-xs text-slate-400"><span>{label}</span>{children}</label>;
}

function EmptyBlock({ title, description }: { title: string; description: string }) {
  return <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center"><div className="font-black text-slate-200">{title}</div><p className="mt-2 text-sm leading-6 text-slate-500">{description}</p></div>;
}
