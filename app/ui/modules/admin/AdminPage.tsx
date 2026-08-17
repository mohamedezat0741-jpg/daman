import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ModuleShell, StatGrid, TableShell, AlertPanel, formatMoney, formatDateTime } from '../common/ModuleShell'
import { useEffect, useMemo, useState } from 'react';
import type { AdminOverview, AdminPermissionMatrix, CashboxOverview, CustomerRow, FinancialControlActionDetail, FinancialControlActionListResponse, FinancialControlConsoleRow, SupplierListRow, SystemHealthSummary, WalletsOverview } from '@shared/types/ipc';
import { expandPermissionCodes } from '@shared/auth/permission-engine';
type BackupRow = {
  id: string;
  fileName: string;
  createdAt: string;
  verifiedAt: string | null;
  status: 'verified' | 'unverified' | 'missing' | 'stale';
  sourceType: string;
  actualSize: number | null;
  fileSize: number | null;
  restoreCount: number | null;
  lastRestoredAt: string | null;
  exists: boolean;
  canRestore: boolean;
};

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

function formatBytes(value: number | null | undefined) {
  const size = Number(value ?? 0);
  if (!size) return '0 B';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function statusLabel(status: BackupRow['status']) {
  switch (status) {
    case 'verified': return 'متحقق';
    case 'unverified': return 'غير متحقق';
    case 'missing': return 'الملف مفقود';
    case 'stale': return 'الملف تغيّر';
    default: return status;
  }
}

function statusTone(status: BackupRow['status']): 'success' | 'warning' | 'error' | 'neutral' {
  switch (status) {
    case 'verified': return 'success';
    case 'unverified':
    case 'stale': return 'warning';
    case 'missing': return 'error';
    default: return 'neutral';
  }
}

function actionKindLabel(kind: FinancialControlConsoleRow['actionKind']) {
  switch (kind) {
    case 'reversal': return 'عكس';
    case 'reconciliation': return 'تسوية';
    case 'adjustment': return 'تصحيح';
    default: return kind;
  }
}

function actionStatusTone(status: FinancialControlConsoleRow['status']): 'success' | 'warning' | 'error' | 'neutral' {
  switch (status) {
    case 'executed': return 'success';
    case 'skipped': return 'warning';
    case 'failed': return 'error';
    default: return 'neutral';
  }
}

function actionStatusLabel(status: FinancialControlConsoleRow['status']) {
  switch (status) {
    case 'executed': return 'تم';
    case 'skipped': return 'متجاوز';
    case 'failed': return 'فشل';
    default: return status;
  }
}


const MODULE_LABELS: Record<string, string> = {
  admin: 'الإدارة',
  audit: 'سجل المراجعة',
  dashboard: 'الرئيسية',
  expenses: 'المصروفات',
  financial_control: 'التحكم المالي',
  pos: 'نقطة البيع',
  perfumes: 'العطور',
  cashbox: 'الخزنة',
  products: 'المنتجات',
  purchases: 'المشتريات',
  reports: 'التقارير',
  repairs: 'الصيانة',
  service_machines: 'خدمات الماكينات',
  settings: 'الإعدادات',
  stock_count: 'الجرد',
  suppliers: 'الموردون',
  categories: 'التصنيفات',
  wallets: 'المحافظ',
  wallet_transfers: 'تحويلات المحافظ',
  terminals: 'الأجهزة ونقاط التشغيل',
  main_cashbox: 'الخزنة الرئيسية',
  customers: 'العملاء',
};

const ACTION_LABELS: Record<string, string> = {
  view: 'عرض',
  manage: 'إدارة',
  create: 'إنشاء',
  edit: 'تعديل',
  delete: 'حذف',
  post: 'ترحيل',
  approve: 'اعتماد',
  reconcile: 'تسوية',
  close_session: 'إغلاق الجلسة',
  create_sale: 'إنشاء بيع',
  create_category: 'إنشاء بند',
  adjust: 'تعديل مالي',
  export_reports: 'تصدير التقارير',
  manage_catalog: 'إدارة الكتالوج',
  manage_formula: 'إدارة التركيبات',
  manage_packaging: 'إدارة التعبئة',
  manage_production: 'إدارة الإنتاج',
  manage_purchases: 'إدارة المشتريات',
  manage_raw_materials: 'إدارة المواد الخام',
  manage_recommendations: 'إدارة التوصيات',
  print_labels: 'طباعة الملصقات',
  manage_settings: 'إدارة الإعدادات',
};

function prettifyPermissionLabel(value: string) {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\w/g, (m) => m.toUpperCase());
}

function moduleLabel(moduleKey: string) {
  return MODULE_LABELS[moduleKey] ?? prettifyPermissionLabel(moduleKey);
}

function actionLabel(actionKey: string) {
  return ACTION_LABELS[actionKey] ?? prettifyPermissionLabel(actionKey);
}

function riskLabel(risk?: string) {
  switch (risk) {
    case 'critical': return 'حرج';
    case 'high': return 'مرتفع';
    case 'medium': return 'متوسط';
    case 'low': return 'منخفض';
    default: return '—';
  }
}

function riskToneClass(risk?: string) {
  switch (risk) {
    case 'critical': return 'bg-rose-500/15 text-rose-300 border-rose-800';
    case 'high': return 'bg-amber-500/15 text-amber-300 border-amber-800';
    case 'medium': return 'bg-sky-500/15 text-sky-300 border-sky-800';
    default: return 'bg-slate-800 text-slate-300 border-slate-700';
  }
}

function reasonCodeLabel(code: string | null | undefined) {
  switch (code) {
    case 'manual_adjustment': return 'تسوية يدوية';
    case 'payment_correction': return 'تصحيح دفعة';
    case 'expense_correction': return 'تصحيح مصروف';
    case 'balance_correction': return 'تصحيح رصيد';
    case 'opening_balance_fix': return 'إصلاح رصيد افتتاحي';
    case 'reconciliation_correction': return 'تصحيح تسوية';
    default: return code ?? '—';
  }
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'warning' | 'neutral'; text: string } | null>(null);
  const [editingUserId, setEditingUserId] = useState('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [passwordUserId, setPasswordUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('role-cashier');
  const [permissionSearch, setPermissionSearch] = useState('');
  const [expandedPermissionGroups, setExpandedPermissionGroups] = useState<string[]>([]);
  const [selectedTemplateCode, setSelectedTemplateCode] = useState('');
  const [copySourceRoleId, setCopySourceRoleId] = useState('');
  const [showChangedOnly, setShowChangedOnly] = useState(false);
  const [showEnabledOnly, setShowEnabledOnly] = useState(false);
  const [lastPermissionsSavedAt, setLastPermissionsSavedAt] = useState<string | null>(null);
  const [treasuryAccountType, setTreasuryAccountType] = useState<'cashbox' | 'wallet'>('cashbox');
  const [treasuryAccountId, setTreasuryAccountId] = useState('');
  const [treasuryDirection, setTreasuryDirection] = useState<'in' | 'out'>('in');
  const [treasuryAmount, setTreasuryAmount] = useState('0');
  const [treasuryReasonCode, setTreasuryReasonCode] = useState<'payment_correction' | 'expense_correction' | 'balance_correction' | 'manual_adjustment'>('manual_adjustment');
  const [treasuryReferenceCode, setTreasuryReferenceCode] = useState('');
  const [treasuryNote, setTreasuryNote] = useState('');
  const [partnerType, setPartnerType] = useState<'customer' | 'supplier'>('customer');
  const [partnerId, setPartnerId] = useState('');
  const [partnerEntryType, setPartnerEntryType] = useState<'debit' | 'credit'>('debit');
  const [partnerAmount, setPartnerAmount] = useState('0');
  const [partnerReasonCode, setPartnerReasonCode] = useState<'opening_balance_fix' | 'reconciliation_correction' | 'manual_adjustment'>('manual_adjustment');
  const [partnerNote, setPartnerNote] = useState('');
  const [controlSearch, setControlSearch] = useState('');
  const [controlActionKind, setControlActionKind] = useState<'all' | 'reversal' | 'reconciliation' | 'adjustment'>('all');
  const [controlStatus, setControlStatus] = useState<'all' | 'executed' | 'skipped' | 'failed'>('all');
  const [controlRuleKey, setControlRuleKey] = useState('');
  const [controlTargetEntityType, setControlTargetEntityType] = useState('');
  const [controlPage, setControlPage] = useState(1);
  const [selectedFinancialControlActionId, setSelectedFinancialControlActionId] = useState('');

  const { data: health } = useQuery({
    queryKey: ['system-health'],
    queryFn: async () => ensureOk<SystemHealthSummary>(await window.daman.getSystemHealth())
  });

  const { data: admin } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: async () => ensureOk<AdminOverview>(await window.daman.getAdminOverview())
  });

  const { data: financialControlHistory } = useQuery({
    queryKey: ['admin-financial-control-history', controlSearch, controlActionKind, controlStatus, controlRuleKey, controlTargetEntityType, controlPage],
    queryFn: async () => ensureOk<FinancialControlActionListResponse>(await window.daman.getFinancialControlHistory({
      search: controlSearch,
      actionKind: controlActionKind,
      status: controlStatus,
      ruleKey: controlRuleKey || undefined,
      targetEntityType: controlTargetEntityType || undefined,
      page: controlPage,
      pageSize: 20
    }))
  });

  const { data: selectedFinancialControlAction } = useQuery({
    queryKey: ['admin-financial-control-action', selectedFinancialControlActionId],
    queryFn: async () => ensureOk<FinancialControlActionDetail>(await window.daman.getFinancialControlActionDetails(selectedFinancialControlActionId)),
    enabled: Boolean(selectedFinancialControlActionId)
  });

  const { data: backups } = useQuery({
    queryKey: ['system-backups'],
    queryFn: async () => ensureOk<BackupRow[]>(await window.daman.listBackups())
  });

  const { data: permissionMatrix } = useQuery({
    queryKey: ['admin-permission-matrix'],
    queryFn: async () => ensureOk<AdminPermissionMatrix>(await window.daman.getAdminPermissionMatrix())
  });

  const { data: cashboxOverview } = useQuery({
    queryKey: ['admin-cashboxes'],
    queryFn: async () => ensureOk<CashboxOverview>(await window.daman.getCashboxOverview())
  });

  const { data: walletsOverview } = useQuery({
    queryKey: ['admin-wallets'],
    queryFn: async () => ensureOk<WalletsOverview>(await window.daman.listWallets())
  });

  const { data: customersLookup } = useQuery({
    queryKey: ['admin-customers-adjustments'],
    queryFn: async () => ensureOk<{ items?: CustomerRow[] } | CustomerRow[]>(await window.daman.listCustomers({ page: 1, pageSize: 200, paginated: true }))
  });

  const { data: suppliersLookup } = useQuery({
    queryKey: ['admin-suppliers-adjustments'],
    queryFn: async () => ensureOk<SupplierListRow[]>(await window.daman.listSuppliers())
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['system-health'] });
    await queryClient.invalidateQueries({ queryKey: ['system-backups'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-permission-matrix'] });
  };

  const resetForm = () => {
    setEditingUserId('');
    setUsername('');
    setFullName('');
    setPassword('');
    setRoleIds([]);
  };

  const backup = useMutation({
    mutationFn: async () => ensureOk<{ fileName: string }>(await window.daman.createBackup()),
    onSuccess: async (result) => {
      setMessage({ tone: 'success', text: `تم إنشاء النسخة الاحتياطية: ${result.fileName}` });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const verifyBackup = useMutation({
    mutationFn: async (backupId: string) => ensureOk<{ fileName: string; isValid: boolean }>(await window.daman.verifyBackup(backupId)),
    onSuccess: async (result) => {
      setMessage({ tone: result.isValid ? 'success' : 'error', text: result.isValid ? `تم التحقق من النسخة: ${result.fileName}` : `فشل التحقق من النسخة: ${result.fileName}` });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const restoreBackup = useMutation({
    mutationFn: async (backupId: string) => ensureOk<{ restoredFileName: string; guardBackup: { fileName: string } }>(await window.daman.restoreBackup(backupId)),
    onSuccess: async (result) => {
      setMessage({ tone: 'warning', text: `تمت الاستعادة من ${result.restoredFileName} وتم إنشاء نقطة أمان قبل الاستعادة باسم ${result.guardBackup.fileName}` });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const importBackupMutation = useMutation({
    mutationFn: async () => ensureOk<{ canceled?: boolean; fileName?: string; originalFileName?: string; mediaIncluded?: boolean; sourceKind?: 'database_file' | 'bundle' }>(await window.daman.importBackup()),
    onSuccess: async (result) => {
      if (result?.canceled) {
        setMessage({ tone: 'neutral', text: 'تم إلغاء استيراد ملف النسخة' });
        return;
      }
      const importedName = result.fileName ?? 'نسخة غير معروفة';
      const sourceName = result.originalFileName ? ` من الملف ${result.originalFileName}` : '';
      const sourceKindLabel = result.sourceKind === 'bundle' ? 'كحزمة كاملة' : 'كملف قاعدة بيانات';
      const mediaNote = result.mediaIncluded ? ' مع الوسائط المرافقة' : ' بدون وسائط مرافقة';
      setMessage({ tone: 'success', text: `تم استيراد النسخة ${importedName}${sourceName} ${sourceKindLabel}${mediaNote}` });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const handleImportBackup = () => {
    importBackupMutation.mutate();
  };

  const exportBackup = useMutation({
    mutationFn: async (backupId: string) => ensureOk<{ canceled?: boolean; filePath?: string }>(await window.daman.exportBackup(backupId)),
    onSuccess: (result) => {
      if (result?.canceled) {
        setMessage({ tone: 'neutral', text: 'تم إلغاء حفظ نسخة التصدير' });
        return;
      }
      setMessage({ tone: 'success', text: 'تم حفظ نسخة احتياطية خارجية بنجاح' });
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const repair = useMutation({
    mutationFn: async () => ensureOk<{ repairedAt: string }>(await window.daman.repairDatabase()),
    onSuccess: async (result) => {
      setMessage({ tone: 'success', text: `تم فحص وإصلاح القاعدة في ${formatDateTime(result.repairedAt)}` });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const saveUser = useMutation({
    mutationFn: async () => {
      if (editingUserId) {
        return ensureOk(await window.daman.updateAdminUser({ userId: editingUserId, username, fullName }));
      }
      return ensureOk(await window.daman.createAdminUser({ username, fullName, password, roleIds }));
    },
    onSuccess: async () => {
      setMessage({ tone: 'success', text: editingUserId ? 'تم تحديث المستخدم' : 'تم إنشاء المستخدم' });
      resetForm();
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const toggleUser = useMutation({
    mutationFn: async (payload: { userId: string; isActive: boolean }) => ensureOk(await window.daman.setAdminUserActive(payload)),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تحديث حالة المستخدم' });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const saveRoles = useMutation({
    mutationFn: async (payload: { userId: string; roleIds: string[] }) => ensureOk(await window.daman.setAdminUserRoles(payload)),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تحديث أدوار المستخدم' });
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const savePassword = useMutation({
    mutationFn: async () => ensureOk(await window.daman.setAdminUserPassword({ userId: passwordUserId, password: newPassword })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تغيير كلمة المرور' });
      setPasswordUserId('');
      setNewPassword('');
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const saveRolePermissions = useMutation({
    mutationFn: async (payload: { roleId: string; permissionIds: string[] }) => ensureOk(await window.daman.setAdminRolePermissions(payload)),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تحديث صلاحيات الدور' });
      setLastPermissionsSavedAt(new Date().toISOString());
      setShowChangedOnly(false);
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const applyRoleTemplateMutation = useMutation({
    mutationFn: async (payload: { roleId: string; templateCode: string }) => ensureOk(await window.daman.applyAdminRoleTemplate({ ...payload, actorUserId: '' })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تطبيق القالب الجاهز على الدور الحالي' });
      setSelectedTemplateCode('');
      setLastPermissionsSavedAt(new Date().toISOString());
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const copyRolePermissionsMutation = useMutation({
    mutationFn: async (payload: { sourceRoleId: string; targetRoleId: string }) => ensureOk(await window.daman.copyAdminRolePermissions({ ...payload, actorUserId: '' })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم نسخ صلاحيات الدور بنجاح' });
      setCopySourceRoleId('');
      setLastPermissionsSavedAt(new Date().toISOString());
      await refresh();
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const createTreasuryAdjustment = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createTreasuryAdjustment({
      accountType: treasuryAccountType,
      accountId: treasuryAccountId,
      direction: treasuryDirection,
      amount: Number(treasuryAmount || 0),
      reasonCode: treasuryReasonCode,
      referenceCode: treasuryReferenceCode.trim() || undefined,
      note: treasuryNote.trim() || undefined
    })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم إنشاء تسوية خزنة/محفظة بنجاح' });
      setTreasuryAmount('0');
      setTreasuryReferenceCode('');
      setTreasuryNote('');
      await queryClient.invalidateQueries({ queryKey: ['admin-cashboxes'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      await queryClient.invalidateQueries({ queryKey: ['reports', 'finance'] });
      await queryClient.invalidateQueries({ queryKey: ['reports', 'consistency'] });
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const createPartnerAdjustment = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createPartnerAdjustment({
      partnerType,
      partnerId,
      entryType: partnerEntryType,
      amount: Number(partnerAmount || 0),
      reasonCode: partnerReasonCode,
      note: partnerNote.trim() || undefined
    })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم إنشاء تسوية طرف بنجاح' });
      setPartnerAmount('0');
      setPartnerNote('');
      await queryClient.invalidateQueries({ queryKey: ['admin-customers-adjustments'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-suppliers-adjustments'] });
      await queryClient.invalidateQueries({ queryKey: ['reports', 'finance'] });
      await queryClient.invalidateQueries({ queryKey: ['reports', 'consistency'] });
    },
    onError: (error) => setMessage({ tone: 'error', text: (error as Error).message })
  });

  const selectedPasswordUser = useMemo(() => (admin?.users ?? []).find((item) => item.id === passwordUserId) ?? null, [admin, passwordUserId]);
  const persistedRolePermissions = useMemo(() => (
    permissionMatrix?.rolePermissions ?? []
  ).filter((row) => row.roleId === selectedRoleId).map((row) => row.permissionId), [permissionMatrix, selectedRoleId]);
  const [draftRolePermissions, setDraftRolePermissions] = useState<string[]>([]);

  useEffect(() => {
    setDraftRolePermissions(persistedRolePermissions);
  }, [persistedRolePermissions, selectedRoleId]);

  const selectedRolePermissions = draftRolePermissions;
  const hasPermissionChanges = useMemo(() => {
    if (persistedRolePermissions.length !== draftRolePermissions.length) return true;
    const persistedSet = new Set(persistedRolePermissions);
    return draftRolePermissions.some((id) => !persistedSet.has(id));
  }, [persistedRolePermissions, draftRolePermissions]);

  const filteredPermissions = useMemo(() => {
    const search = permissionSearch.trim().toLowerCase();
    return (permissionMatrix?.permissions ?? []).filter((row) => {
      if (!search) return true;
      return [row.code, row.moduleKey, row.actionKey, row.labelAr ?? '', row.descriptionAr ?? '', moduleLabel(row.moduleKey), actionLabel(row.actionKey)]
        .some((value) => value.toLowerCase().includes(search));
    });
  }, [permissionMatrix, permissionSearch]);

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, typeof filteredPermissions>();
    for (const permission of filteredPermissions) {
      const wasChecked = persistedRolePermissions.includes(permission.id);
      const isChecked = selectedRolePermissions.includes(permission.id);
      const isChanged = wasChecked !== isChecked;
      if (showChangedOnly && !isChanged) continue;
      if (showEnabledOnly && !isChecked) continue;
      const key = permission.moduleKey;
      const current = groups.get(key) ?? [];
      current.push(permission);
      groups.set(key, current);
    }
    return Array.from(groups.entries())
      .map(([moduleKey, permissions]) => ({
        moduleKey,
        moduleLabel: moduleLabel(moduleKey),
        permissions: [...permissions].sort((a, b) => actionLabel(a.actionKey).localeCompare(actionLabel(b.actionKey), 'ar')),
      }))
      .sort((a, b) => a.moduleLabel.localeCompare(b.moduleLabel, 'ar'));
  }, [filteredPermissions, persistedRolePermissions, selectedRolePermissions, showChangedOnly, showEnabledOnly]);
  const latestBackup = backups?.[0] ?? null;
  const changedPermissionCount = useMemo(() => {
    const persistedSet = new Set(persistedRolePermissions);
    const draftSet = new Set(draftRolePermissions);
    const all = new Set([...persistedRolePermissions, ...draftRolePermissions]);
    let count = 0;
    for (const id of all) {
      if (persistedSet.has(id) !== draftSet.has(id)) count += 1;
    }
    return count;
  }, [persistedRolePermissions, draftRolePermissions]);
  const enabledPermissionCount = selectedRolePermissions.length;
  const roleOptions = permissionMatrix?.roles ?? admin?.roles ?? [];
  const selectedRoleName = roleOptions.find((role) => role.id === selectedRoleId)?.nameAr ?? '—';
  const effectivePermissionCodes = useMemo(() => {
    const permissionRows = permissionMatrix?.permissions ?? [];
    const selectedSet = new Set(selectedRolePermissions);
    const directCodes = permissionRows
      .filter((row) => selectedSet.has(row.id))
      .map((row) => String(row.code ?? '').trim())
      .filter(Boolean);
    return Array.from(expandPermissionCodes(directCodes)).sort((a, b) => a.localeCompare(b));
  }, [permissionMatrix, selectedRolePermissions]);
  const effectivePermissionRows = useMemo(() => {
    const codeSet = new Set(effectivePermissionCodes);
    return (permissionMatrix?.permissions ?? []).filter((row) => codeSet.has(row.code));
  }, [permissionMatrix, effectivePermissionCodes]);
  const effectivePermissionGroups = useMemo(() => {
    const groups = new Map<string, typeof effectivePermissionRows>();
    for (const permission of effectivePermissionRows) {
      const key = permission.moduleKey;
      const current = groups.get(key) ?? [];
      current.push(permission);
      groups.set(key, current);
    }
    return Array.from(groups.entries()).map(([moduleKey, permissions]) => ({
      moduleKey,
      moduleLabel: moduleLabel(moduleKey),
      permissions: permissions.sort((a, b) => String(a.labelAr ?? actionLabel(a.actionKey)).localeCompare(String(b.labelAr ?? actionLabel(b.actionKey)), 'ar')),
    })).sort((a, b) => a.moduleLabel.localeCompare(b.moduleLabel, 'ar'));
  }, [effectivePermissionRows]);
  const criticalDraftPermissionCount = useMemo(() => {
    const selectedSet = new Set(selectedRolePermissions);
    return (permissionMatrix?.permissions ?? []).filter((row) => selectedSet.has(row.id) && (row.risk === 'critical' || row.risk === 'high')).length;
  }, [permissionMatrix, selectedRolePermissions]);
  const templateOptions = [
    { code: 'template-admin', label: 'مدير النظام' },
    { code: 'template-cashier', label: 'كاشير' },
    { code: 'template-inventory', label: 'مسؤول مخزون' },
    { code: 'template-finance', label: 'مسؤول مالي' },
  ];
  const cashboxes = cashboxOverview?.cashboxes ?? [];
  const wallets = walletsOverview?.wallets ?? [];
  const customers = Array.isArray(customersLookup) ? customersLookup : (customersLookup?.items ?? []);
  const suppliers = suppliersLookup ?? [];
  const treasuryOptions = treasuryAccountType === 'cashbox' ? cashboxes : wallets;
  const partnerOptions = partnerType === 'customer' ? customers : suppliers;
  const financialControlSnapshot = admin?.financialControlSnapshot;
  const recentFinancialControlActions = admin?.recentFinancialControlActions ?? [];
  const financialControlRows = financialControlHistory?.items ?? recentFinancialControlActions;
  const financialControlRuleOptions = useMemo(() => Array.from(new Set(financialControlRows.map((row) => row.ruleKey))).sort((a, b) => a.localeCompare(b)), [financialControlRows]);
  const financialControlEntityOptions = useMemo(() => Array.from(new Set(financialControlRows.map((row) => row.targetEntityType))).sort((a, b) => a.localeCompare(b)), [financialControlRows]);

  return (
    <ModuleShell title="الإدارة" subtitle="إدارة المستخدمين وصحة النظام مع نسخ احتياطي واستعادة ومراجعة جاهزية التشغيل.">
      <StatGrid items={[
        { label: 'حالة التهيئة', value: health?.initialized ? 'مهيأ' : 'ناقص' },
        { label: 'جاهزية الـ Seed', value: health?.coreSeedReady ? 'جاهز' : 'ناقص' },
        { label: 'المستخدمون', value: admin?.users?.length ?? 0 },
        { label: 'الأدوار', value: admin?.roles?.length ?? 0 },
        { label: 'النسخ الاحتياطية', value: backups?.length ?? health?.backups ?? 0 },
        { label: 'آخر نسخة', value: latestBackup ? formatDateTime(latestBackup.createdAt) : 'لا يوجد' },
        { label: 'حجم القاعدة', value: formatBytes(health?.databaseSize) },
        { label: 'حالة آخر نسخة', value: latestBackup ? statusLabel(latestBackup.status) : '—' }
      ]} />
      {message ? <div className="mb-4"><AlertPanel tone={message.tone}>{message.text}</AlertPanel></div> : null}

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
        <div><span className="text-slate-500">قاعدة البيانات:</span> {health?.databasePath ?? '—'}</div>
        <div className="mt-2"><span className="text-slate-500">مجلد النسخ:</span> {health?.backupsDir ?? '—'}</div>
        <div className="mt-2"><span className="text-slate-500">عدد الجداول:</span> {health?.tables?.length ?? 0}</div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={() => backup.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">إنشاء نسخة احتياطية</button>
          <button onClick={handleImportBackup} className="rounded-xl bg-sky-700 px-4 py-2 font-bold text-white hover:bg-sky-600">استيراد ملف نسخة</button>
          <button onClick={() => repair.mutate()} className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500">إصلاح وتهيئة النظام</button>
          <button onClick={() => void refresh()} className="rounded-xl bg-slate-800 px-4 py-2 font-bold text-white hover:bg-slate-700">تحديث الحالة</button>
        </div>
      </div>

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">مركز النسخ والاستعادة</h3>
            <p className="mt-1 text-sm text-slate-400">النسخة غير المتحققة لا تُستعاد. يمكن استيراد ملف نسخة خارجي بعد فحص سلامته، والاستعادة تنشئ نقطة أمان قبل الاستبدال حتى لا تدمّر القاعدة وتجلس تبص عليها.</p>
          </div>
        </div>
        <TableShell
          headers={['الملف', 'النوع', 'الإنشاء', 'الحالة', 'الحجم', 'آخر استعادة', 'الإجراءات']}
          emptyText="لا توجد نسخ احتياطية"
          rows={(backups ?? []).map((row) => [
            <div key={`${row.id}-file`}>
              <div className="font-medium text-slate-100">{row.fileName}</div>
              <div className="mt-1 text-xs text-slate-500">عدد مرات الاستعادة: {row.restoreCount ?? 0}</div>
            </div>,
            row.sourceType,
            formatDateTime(row.createdAt),
            <div key={`${row.id}-status`}><AlertPanel tone={statusTone(row.status)}>{statusLabel(row.status)}</AlertPanel></div>,
            formatBytes(row.actualSize ?? row.fileSize),
            row.lastRestoredAt ? formatDateTime(row.lastRestoredAt) : '—',
            <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
              <button onClick={() => verifyBackup.mutate(row.id)} className="rounded-xl border border-sky-700 px-3 py-1 text-xs text-sky-200">تحقق</button>
              <button onClick={() => exportBackup.mutate(row.id)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">تصدير</button>
              <button
                disabled={!row.canRestore || row.status !== 'verified'}
                onClick={() => {
                  if (!window.confirm(`سيتم استبدال قاعدة البيانات الحالية بالنسخة ${row.fileName}. سيتم إنشاء نقطة أمان قبل الاستعادة. أكمل؟`)) return;
                  restoreBackup.mutate(row.id);
                }}
                className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200 disabled:opacity-40"
              >استعادة</button>
            </div>
          ])}
        />
      </div>

      <div className="mb-5 grid gap-5 xl:grid-cols-[1fr_1fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-bold">{editingUserId ? 'تعديل مستخدم' : 'إنشاء مستخدم'}</h3>
            {editingUserId ? <button onClick={resetForm} className="rounded-xl border border-slate-700 px-3 py-2 text-sm">إلغاء</button> : null}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="اسم الدخول" value={username} onChange={(e) => setUsername(e.target.value)} />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الاسم الكامل" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            {!editingUserId ? <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كلمة المرور" value={password} onChange={(e) => setPassword(e.target.value)} /> : <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-400">الأدوار تُعدَّل من الجدول مباشرة</div>}
            {!editingUserId ? (
              <div className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2">
                <div className="mb-2 text-sm text-slate-400">الأدوار</div>
                <div className="flex flex-wrap gap-2">
                  {(admin?.roles ?? []).map((role) => {
                    const checked = roleIds.includes(role.id);
                    return (
                      <label key={role.id} className={`rounded-xl border px-3 py-2 text-sm ${checked ? 'border-emerald-600 bg-emerald-950 text-emerald-200' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>
                        <input
                          type="checkbox"
                          className="ml-2"
                          checked={checked}
                          onChange={(e) => setRoleIds((current) => e.target.checked ? [...current, role.id] : current.filter((item) => item !== role.id))}
                        />
                        {role.nameAr}
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
          <button disabled={saveUser.isPending || !username.trim() || !fullName.trim() || (!editingUserId && (!password.trim() || !roleIds.length))} onClick={() => saveUser.mutate()} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">{editingUserId ? 'حفظ التعديل' : 'إنشاء المستخدم'}</button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <h3 className="mb-4 text-lg font-bold">تغيير كلمة المرور</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={passwordUserId} onChange={(e) => setPasswordUserId(e.target.value)}>
              <option value="">اختر مستخدمًا</option>
              {(admin?.users ?? []).map((user) => <option key={user.id} value={user.id}>{user.fullName} ({user.username})</option>)}
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="كلمة المرور الجديدة" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          {selectedPasswordUser ? <div className="mt-3 text-sm text-slate-400">سيتم تحديث كلمة مرور: {selectedPasswordUser.fullName}</div> : null}
          <button disabled={savePassword.isPending || !passwordUserId || !newPassword.trim()} onClick={() => savePassword.mutate()} className="mt-4 rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ كلمة المرور</button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div>
          <h3 className="mb-3 text-lg font-bold">المستخدمون</h3>
          <TableShell
            headers={['اسم الدخول', 'الاسم', 'الحالة', 'الأدوار', 'إجراءات']}
            emptyText="لا يوجد مستخدمون"
            rows={(admin?.users ?? []).map((row) => [
              row.username,
              row.fullName,
              row.isActive ? 'نشط' : 'موقوف',
              row.roles ?? '—',
              <div key={`${row.id}-actions`} className="flex flex-wrap gap-2">
                <button onClick={() => { setEditingUserId(row.id); setUsername(row.username); setFullName(row.fullName); setPassword(''); setRoleIds([]); }} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">تعديل</button>
                <button onClick={() => toggleUser.mutate({ userId: row.id, isActive: !row.isActive })} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">{row.isActive ? 'إيقاف' : 'تفعيل'}</button>
                <button onClick={() => {
                  const nextRoleIds = row.roleCodes.includes('admin') ? ['role-cashier'] : ['role-admin'];
                  saveRoles.mutate({ userId: row.id, roleIds: nextRoleIds });
                }} className="rounded-xl border border-sky-700 px-3 py-1 text-xs text-sky-200">تبديل الدور</button>
              </div>
            ])}
          />
        </div>
        <div>
          <h3 className="mb-3 text-lg font-bold">الأدوار</h3>
          <TableShell headers={['الكود', 'الاسم', 'عدد الصلاحيات']} emptyText="لا توجد أدوار" rows={(admin?.roles ?? []).map((row) => [row.code, row.nameAr, row.permissionsCount])} />
        </div>
      </div>



      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-4">
            <h3 className="text-lg font-bold">تصحيح خزنة / محفظة</h3>
            <p className="mt-1 text-sm text-slate-400">دي منطقة خطيرة. أي عبث هنا لازم يكون مقصود ومُوثق، وإلا أنت بتخرّب الأرقام بإيدك.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={treasuryAccountType} onChange={(e) => { setTreasuryAccountType(e.target.value as 'cashbox' | 'wallet'); setTreasuryAccountId(''); }}>
              <option value="cashbox">خزنة</option>
              <option value="wallet">محفظة</option>
            </select>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={treasuryAccountId} onChange={(e) => setTreasuryAccountId(e.target.value)}>
              <option value="">اختر الحساب</option>
              {treasuryOptions.map((row) => <option key={row.id} value={row.id}>{row.name} — {formatMoney(Number(row.balance || 0))}</option>)}
            </select>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={treasuryDirection} onChange={(e) => setTreasuryDirection(e.target.value as 'in' | 'out')}>
              <option value="in">إضافة رصيد</option>
              <option value="out">سحب رصيد</option>
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المبلغ" value={treasuryAmount} onChange={(e) => setTreasuryAmount(e.target.value)} />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={treasuryReasonCode} onChange={(e) => setTreasuryReasonCode(e.target.value as 'payment_correction' | 'expense_correction' | 'balance_correction' | 'manual_adjustment')}>
              <option value="manual_adjustment">تسوية يدوية</option>
              <option value="balance_correction">تصحيح رصيد</option>
              <option value="payment_correction">تصحيح دفعة</option>
              <option value="expense_correction">تصحيح مصروف</option>
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="مرجع اختياري" value={treasuryReferenceCode} onChange={(e) => setTreasuryReferenceCode(e.target.value)} />
            <textarea className="md:col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" rows={3} placeholder="سبب واضح للتسوية" value={treasuryNote} onChange={(e) => setTreasuryNote(e.target.value)} />
          </div>
          <button disabled={createTreasuryAdjustment.isPending || !treasuryAccountId || Number(treasuryAmount || 0) <= 0 || !treasuryNote.trim()} onClick={() => createTreasuryAdjustment.mutate()} className="mt-4 rounded-xl bg-rose-600 px-4 py-2 font-bold text-white disabled:opacity-50">تنفيذ تسوية الخزنة / المحفظة</button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="mb-4">
            <h3 className="text-lg font-bold">تصحيح عميل / مورد</h3>
            <p className="mt-1 text-sm text-slate-400">ده لتعديل أرصدة الأطراف عند أخطاء فعلية فقط. استخدامه كبديل للشغل الصحيح تصرف فاشل.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={partnerType} onChange={(e) => { setPartnerType(e.target.value as 'customer' | 'supplier'); setPartnerId(''); }}>
              <option value="customer">عميل</option>
              <option value="supplier">مورد</option>
            </select>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              <option value="">اختر الطرف</option>
              {partnerOptions.map((row) => <option key={row.id} value={row.id}>{row.name} — {formatMoney(Number(row.balance || 0))}</option>)}
            </select>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={partnerEntryType} onChange={(e) => setPartnerEntryType(e.target.value as 'debit' | 'credit')}>
              <option value="debit">مدين</option>
              <option value="credit">دائن</option>
            </select>
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المبلغ" value={partnerAmount} onChange={(e) => setPartnerAmount(e.target.value)} />
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={partnerReasonCode} onChange={(e) => setPartnerReasonCode(e.target.value as 'opening_balance_fix' | 'reconciliation_correction' | 'manual_adjustment')}>
              <option value="manual_adjustment">تسوية يدوية</option>
              <option value="reconciliation_correction">تصحيح تسوية</option>
              <option value="opening_balance_fix">إصلاح رصيد افتتاحي</option>
            </select>
            <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-400">سيُنشأ أثر واضح في دفتر الطرف وسجل التحكم المالي.</div>
            <textarea className="md:col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" rows={3} placeholder="سبب واضح للتسوية" value={partnerNote} onChange={(e) => setPartnerNote(e.target.value)} />
          </div>
          <button disabled={createPartnerAdjustment.isPending || !partnerId || Number(partnerAmount || 0) <= 0 || !partnerNote.trim()} onClick={() => createPartnerAdjustment.mutate()} className="mt-4 rounded-xl bg-amber-600 px-4 py-2 font-bold text-white disabled:opacity-50">تنفيذ تسوية الطرف</button>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">لوحة التحكم المالي</h3>
            <p className="mt-1 text-sm text-slate-400">هنا تشوف آخر عمليات العكس والتصحيح بشكل واضح بدل ما تتخبط في اللوجات الخلفية وتقول النظام ضيعك.</p>
          </div>
        </div>
        <StatGrid items={[
          { label: 'قواعد العكس', value: financialControlSnapshot?.supportedReversalRules ?? 0 },
          { label: 'عكس منفذ', value: financialControlSnapshot?.executedReversals ?? 0 },
          { label: 'عكس متجاوز', value: financialControlSnapshot?.skippedReversals ?? 0 },
          { label: 'تصحيحات منفذة', value: financialControlSnapshot?.executedAdjustments ?? 0 },
          { label: 'قيمة التصحيحات', value: formatMoney(financialControlSnapshot?.adjustmentAmountTotal ?? 0) },
          { label: 'تسويات منفذة', value: financialControlSnapshot?.executedReconciliations ?? 0 }
        ]} />
        <div className="mt-4 grid gap-3 md:grid-cols-5">
          <input
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"
            placeholder="بحث: قاعدة / هدف / ملاحظة / منفذ"
            value={controlSearch}
            onChange={(e) => { setControlSearch(e.target.value); setControlPage(1); }}
          />
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={controlActionKind} onChange={(e) => { setControlActionKind(e.target.value as typeof controlActionKind); setControlPage(1); }}>
            <option value="all">كل الأنواع</option>
            <option value="reversal">عكس</option>
            <option value="reconciliation">تسوية</option>
            <option value="adjustment">تصحيح</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={controlStatus} onChange={(e) => { setControlStatus(e.target.value as typeof controlStatus); setControlPage(1); }}>
            <option value="all">كل الحالات</option>
            <option value="executed">تم</option>
            <option value="skipped">متجاوز</option>
            <option value="failed">فشل</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={controlRuleKey} onChange={(e) => { setControlRuleKey(e.target.value); setControlPage(1); }}>
            <option value="">كل القواعد</option>
            {financialControlRuleOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={controlTargetEntityType} onChange={(e) => { setControlTargetEntityType(e.target.value); setControlPage(1); }}>
            <option value="">كل الأهداف</option>
            {financialControlEntityOptions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="mt-4">
          <TableShell
            headers={['النوع', 'القاعدة', 'الهدف', 'المبلغ / السبب', 'الحالة', 'المنفذ', 'التوقيت', 'تفاصيل']}
            emptyText="لا توجد عمليات تحكم مالي بعد"
            rows={financialControlRows.map((row) => [
              actionKindLabel(row.actionKind),
              <div key={`${row.id}-rule`}>
                <div className="font-medium text-slate-100">{row.ruleKey}</div>
                <div className="mt-1 text-xs text-slate-500">{row.targetRefType ?? row.targetEntityType}</div>
              </div>,
              <div key={`${row.id}-target`}>
                <div className="font-medium text-slate-100">{row.targetEntityType}</div>
                <div className="mt-1 break-all text-xs text-slate-500">{row.targetEntityId}</div>
              </div>,
              <div key={`${row.id}-meta`}>
                <div className="font-medium text-slate-100">{row.amount == null ? '—' : formatMoney(row.amount)}</div>
                <div className="mt-1 text-xs text-slate-400">{reasonCodeLabel(row.reasonCode)}</div>
                <div className="mt-1 text-xs text-slate-500">{row.note?.trim() || 'بدون ملاحظة'}</div>
              </div>,
              <div key={`${row.id}-status`}><AlertPanel tone={actionStatusTone(row.status)}>{actionStatusLabel(row.status)}</AlertPanel></div>,
              row.createdByName ?? row.createdBy,
              formatDateTime(row.createdAt),
              <button
                key={`${row.id}-open`}
                onClick={() => setSelectedFinancialControlActionId(row.id)}
                className="rounded-xl border border-sky-700 px-3 py-2 text-xs text-sky-200"
              >فتح</button>
            ])}
          />
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 text-sm text-slate-400">
          <div>عدد النتائج: {financialControlHistory?.total ?? financialControlRows.length} — صفحة {financialControlHistory?.page ?? 1} من {financialControlHistory?.totalPages ?? 1}</div>
          <div className="flex items-center gap-2">
            <button
              className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-50"
              disabled={(financialControlHistory?.page ?? 1) <= 1}
              onClick={() => setControlPage((current) => Math.max(1, current - 1))}
            >السابق</button>
            <button
              className="rounded-xl border border-slate-700 px-3 py-2 disabled:opacity-50"
              disabled={(financialControlHistory?.page ?? 1) >= (financialControlHistory?.totalPages ?? 1)}
              onClick={() => setControlPage((current) => current + 1)}
            >التالي</button>
          </div>
        </div>
        {selectedFinancialControlAction ? (
          <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold">تفاصيل العملية المالية</h4>
                <p className="mt-1 text-xs text-slate-400">{selectedFinancialControlAction.ruleKey} — {actionKindLabel(selectedFinancialControlAction.actionKind)}</p>
              </div>
              <button className="rounded-xl border border-slate-700 px-3 py-2 text-xs" onClick={() => setSelectedFinancialControlActionId('')}>إغلاق</button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="text-slate-400">الهدف</div>
                <div className="mt-1 font-medium">{selectedFinancialControlAction.targetEntityType}</div>
                <div className="mt-1 break-all text-xs text-slate-500">{selectedFinancialControlAction.targetEntityId}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="text-slate-400">المرجع</div>
                <div className="mt-1 font-medium">{selectedFinancialControlAction.targetRefType ?? '—'}</div>
                <div className="mt-1 break-all text-xs text-slate-500">{selectedFinancialControlAction.targetReferenceId ?? '—'}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="text-slate-400">المبلغ / السبب</div>
                <div className="mt-1 font-medium">{selectedFinancialControlAction.amount == null ? '—' : formatMoney(selectedFinancialControlAction.amount)}</div>
                <div className="mt-1 text-xs text-slate-500">{reasonCodeLabel(selectedFinancialControlAction.reasonCode)}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="text-slate-400">المنفذ / الحالة</div>
                <div className="mt-1 font-medium">{selectedFinancialControlAction.createdByName ?? selectedFinancialControlAction.createdBy}</div>
                <div className="mt-1 text-xs text-slate-500">{actionStatusLabel(selectedFinancialControlAction.status)} — {formatDateTime(selectedFinancialControlAction.createdAt)}</div>
              </div>
              <div className="md:col-span-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="text-slate-400">الملاحظة</div>
                <div className="mt-1 whitespace-pre-wrap text-slate-200">{selectedFinancialControlAction.note?.trim() || 'بدون ملاحظة'}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm md:col-span-2">
                <div className="text-slate-400">Correlation ID</div>
                <div className="mt-1 break-all font-mono text-xs text-slate-300">{selectedFinancialControlAction.correlationId ?? '—'}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm md:col-span-2">
                <div className="text-slate-400">Metadata</div>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs text-slate-300">{JSON.stringify(selectedFinancialControlAction.metadata ?? {}, null, 2)}</pre>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm md:col-span-2">
                <div className="text-slate-400">Adjustment Metadata</div>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs text-slate-300">{JSON.stringify(selectedFinancialControlAction.adjustmentMetadata ?? {}, null, 2)}</pre>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm md:col-span-2">
                <div className="text-slate-400">Audit Correlation</div>
                {(selectedFinancialControlAction.relatedAuditLogs?.length ?? 0) ? (
                  <div className="mt-2 overflow-x-auto">
                    <table className="min-w-full text-right text-xs text-slate-300">
                      <thead>
                        <tr className="text-slate-500">
                          <th className="px-2 py-2">الإجراء</th>
                          <th className="px-2 py-2">الموديول</th>
                          <th className="px-2 py-2">الكيان</th>
                          <th className="px-2 py-2">المنفذ</th>
                          <th className="px-2 py-2">الوقت</th>
                          <th className="px-2 py-2">Correlation</th>
                          <th className="px-2 py-2">المعرف</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedFinancialControlAction.relatedAuditLogs?.map((row) => (
                          <tr key={row.id} className="border-t border-slate-800">
                            <td className="px-2 py-2">{row.actionType}</td>
                            <td className="px-2 py-2">{row.moduleKey}</td>
                            <td className="px-2 py-2">
                              <div>{row.entityType}</div>
                              <div className="mt-1 break-all text-[11px] text-slate-500">{row.entityId}</div>
                            </td>
                            <td className="px-2 py-2">{row.actorName}</td>
                            <td className="px-2 py-2 break-all font-mono text-[11px] text-slate-500">{row.correlationId ?? '—'}</td>
                            <td className="px-2 py-2">{formatDateTime(row.createdAt)}</td>
                            <td className="px-2 py-2 break-all text-[11px] text-slate-500">{row.id}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <div className="mt-2 text-xs text-slate-500">لا يوجد ترابط audit واضح لهذه العملية حتى الآن.</div>}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h3 className="text-lg font-bold">مصفوفة الصلاحيات</h3>
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
              {roleOptions.map((role) => <option key={role.id} value={role.id}>{role.nameAr}</option>)}
            </select>
            <input
              value={permissionSearch}
              onChange={(e) => setPermissionSearch(e.target.value)}
              placeholder="ابحث باسم القسم أو الإجراء أو الكود"
              className="min-w-[260px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
            />
            <button
              onClick={() => saveRolePermissions.mutate({ roleId: selectedRoleId, permissionIds: selectedRolePermissions })}
              disabled={!hasPermissionChanges || saveRolePermissions.isPending}
              className="rounded-xl border border-emerald-700 px-3 py-2 text-sm text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
            >{saveRolePermissions.isPending ? 'جارٍ الحفظ...' : 'حفظ الصلاحيات الحالية'}</button>
            <button
              type="button"
              onClick={() => setDraftRolePermissions(persistedRolePermissions)}
              disabled={!hasPermissionChanges || saveRolePermissions.isPending}
              className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
            >التراجع عن التعديلات</button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-100">الدور الحالي: {selectedRoleName}</div>
              <div className="text-xs text-slate-400">
                آخر حفظ: {lastPermissionsSavedAt ? formatDateTime(lastPermissionsSavedAt) : 'لم يتم الحفظ بعد'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${showChangedOnly ? 'border-amber-700 bg-amber-500/10 text-amber-200' : 'border-slate-700 text-slate-300'}`}>
                <input type="checkbox" checked={showChangedOnly} onChange={(e) => setShowChangedOnly(e.target.checked)} />
                عرض التغييرات فقط
              </label>
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${showEnabledOnly ? 'border-emerald-700 bg-emerald-500/10 text-emerald-200' : 'border-slate-700 text-slate-300'}`}>
                <input type="checkbox" checked={showEnabledOnly} onChange={(e) => setShowEnabledOnly(e.target.checked)} />
                عرض المفعّل فقط
              </label>
              <span className={`rounded-full px-3 py-2 text-xs ${hasPermissionChanges ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                {hasPermissionChanges ? `يوجد ${changedPermissionCount} تعديل غير محفوظ` : 'كل التعديلات محفوظة'}
              </span>
              <span className="rounded-full bg-slate-800 px-3 py-2 text-xs text-slate-300">المفعّل الآن: {enabledPermissionCount}</span>
            </div>
          </div>
        </div>

        <div className="mb-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-3">
            <div className="mb-2 text-sm font-bold">تطبيق قالب جاهز</div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedTemplateCode}
                onChange={(e) => setSelectedTemplateCode(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
              >
                <option value="">اختر قالبًا</option>
                {templateOptions.map((template) => <option key={template.code} value={template.code}>{template.label}</option>)}
              </select>
              <button
                type="button"
                className="rounded-xl border border-emerald-700 px-3 py-2 text-sm text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => {
                  const ok = window.confirm('سيتم استبدال الصلاحيات الحالية لهذا الدور. هل تريد المتابعة؟');
                  if (!ok) return;
                  applyRoleTemplateMutation.mutate({ roleId: selectedRoleId, templateCode: selectedTemplateCode });
                }}
                disabled={!selectedTemplateCode || applyRoleTemplateMutation.isPending}
              >{applyRoleTemplateMutation.isPending ? 'جارٍ التطبيق...' : 'تطبيق القالب'}</button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-3">
            <div className="mb-2 text-sm font-bold">نسخ الصلاحيات من دور آخر</div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={copySourceRoleId}
                onChange={(e) => setCopySourceRoleId(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
              >
                <option value="">اختر الدور المصدر</option>
                {roleOptions.filter((role) => role.id !== selectedRoleId).map((role) => <option key={role.id} value={role.id}>{role.nameAr}</option>)}
              </select>
              <button
                type="button"
                className="rounded-xl border border-sky-700 px-3 py-2 text-sm text-sky-200 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => {
                  const ok = window.confirm('سيتم استبدال الصلاحيات الحالية لهذا الدور بالصلاحيات المنسوخة. هل تريد المتابعة؟');
                  if (!ok) return;
                  copyRolePermissionsMutation.mutate({ sourceRoleId: copySourceRoleId, targetRoleId: selectedRoleId });
                }}
                disabled={!copySourceRoleId || copyRolePermissionsMutation.isPending}
              >{copyRolePermissionsMutation.isPending ? 'جارٍ النسخ...' : 'نسخ من الدور'}</button>
            </div>
          </div>
        </div>

        <div className="mb-4 grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
            <div className="text-sm font-bold text-slate-100">قراءة الدور الحالي</div>
            <div className="mt-2 text-xs text-slate-400">هذا هو الناتج الفعلي للمسودة الحالية بعد التوسيع، وليس مجرد السطور المحفوظة في الجدول.</div>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex items-center justify-between"><span className="text-slate-400">الدور</span><span className="font-bold text-slate-100">{selectedRoleName}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">المحفوظ مباشرة</span><span className="font-bold text-slate-100">{persistedRolePermissions.length}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">المفعل الآن في المسودة</span><span className="font-bold text-slate-100">{enabledPermissionCount}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">التغييرات غير المحفوظة</span><span className="font-bold text-amber-300">{changedPermissionCount}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">الصلاحيات الحساسة في المسودة</span><span className="font-bold text-rose-300">{criticalDraftPermissionCount}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">الوصول الفعلي بعد التوسيع</span><span className="font-bold text-emerald-300">{effectivePermissionRows.length}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">إضافات فعلية بعد التوسيع</span><span className="font-bold text-sky-300">{Math.max(0, effectivePermissionRows.length - persistedRolePermissions.length)}</span></div>
            </div>
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-400">المشكلة القديمة كانت أن المستخدم يضغط حفظ ولا يعرف النتيجة الفعلية. هنا أنت ترى الناتج النهائي للدور بشكل مباشر.</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-100">الصلاحيات الفعلية الحالية للدور</div>
                <div className="text-xs text-slate-400">عرض قراءة واضح لما سيملكه الدور فعليًا.</div>
              </div>
              <div className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">{effectivePermissionGroups.length} قسم</div>
            </div>
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {effectivePermissionGroups.map((group) => (
                <div key={`effective-${group.moduleKey}`} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="mb-2 text-sm font-bold text-slate-100">{group.moduleLabel}</div>
                  <div className="flex flex-wrap gap-2">
                    {group.permissions.map((row) => (
                      <span key={`effective-${row.id}`} className={`rounded-full border px-2.5 py-1 text-xs ${riskToneClass(row.risk)}`}>
                        {row.labelAr ?? actionLabel(row.actionKey)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {!effectivePermissionGroups.length ? <div className="text-sm text-slate-500">لا توجد صلاحيات فعالة لهذا الدور.</div> : null}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {groupedPermissions.length ? groupedPermissions.map((group) => {
            const groupIds = group.permissions.map((item) => item.id);
            const selectedCount = groupIds.filter((id) => selectedRolePermissions.includes(id)).length;
            const changedCount = group.permissions.filter((item) => persistedRolePermissions.includes(item.id) !== selectedRolePermissions.includes(item.id)).length;
            const fullySelected = selectedCount === groupIds.length && groupIds.length > 0;
            const expanded = expandedPermissionGroups.includes(group.moduleKey) || permissionSearch.trim().length > 0 || showChangedOnly;
            return (
              <div key={group.moduleKey} className="rounded-2xl border border-slate-800 bg-slate-900/40">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
                  <div>
                    <div className="text-base font-bold">{group.moduleLabel}</div>
                    <div className="text-xs text-slate-400">{selectedCount} / {group.permissions.length} مفعلة{changedCount ? ` • ${changedCount} تعديل` : ''}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = Array.from(new Set([...selectedRolePermissions, ...groupIds]));
                        setDraftRolePermissions(next);
                      }}
                      className="rounded-lg border border-emerald-700 px-3 py-1 text-xs text-emerald-200"
                    >تفعيل الكل</button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = selectedRolePermissions.filter((id) => !groupIds.includes(id));
                        setDraftRolePermissions(next);
                      }}
                      className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-300"
                    >إلغاء الكل</button>
                    <button
                      type="button"
                      onClick={() => setExpandedPermissionGroups((current) => current.includes(group.moduleKey) ? current.filter((item) => item !== group.moduleKey) : [...current, group.moduleKey])}
                      className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-300"
                    >{expanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}</button>
                    <span className={`rounded-full px-3 py-1 text-xs ${fullySelected ? 'bg-emerald-500/15 text-emerald-300' : selectedCount > 0 ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-800 text-slate-300'}`}>
                      {fullySelected ? 'مفعل بالكامل' : selectedCount > 0 ? 'تخصيص جزئي فعّال' : 'غير مفعل'}
                    </span>
                  </div>
                </div>

                {expanded ? (
                  group.permissions.length ? (
                  <div className="overflow-x-auto px-4 py-3">
                    <table className="min-w-full text-right text-sm">
                      <thead>
                        <tr className="text-slate-400">
                          <th className="px-3 py-2">مفعل</th>
                          <th className="px-3 py-2">الصلاحية</th>
                          <th className="px-3 py-2">الوصف</th>
                          <th className="px-3 py-2">الخطورة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.permissions.map((row) => {
                          const wasChecked = persistedRolePermissions.includes(row.id);
                          const isChecked = selectedRolePermissions.includes(row.id);
                          const isChanged = wasChecked !== isChecked;
                          return (
                            <tr key={row.id} className={`border-t border-slate-800 ${isChanged ? 'bg-amber-500/5' : ''}`}>
                              <td className="px-3 py-3 align-top">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? Array.from(new Set([...selectedRolePermissions, row.id]))
                                      : selectedRolePermissions.filter((item) => item !== row.id);
                                    setDraftRolePermissions(next);
                                  }}
                                />
                              </td>
                              <td className="px-3 py-3 align-top font-medium text-slate-100">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span>{row.labelAr ?? actionLabel(row.actionKey)}</span>
                                  {isChanged ? (
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${isChecked ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                                      {isChecked ? 'تم التفعيل' : 'تم الإلغاء'}
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                                      {isChecked ? 'محفوظ ومفعل' : 'محفوظ وغير مفعل'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3 align-top text-slate-400">{row.descriptionAr ?? `صلاحية ${row.labelAr ?? actionLabel(row.actionKey)} ضمن قسم ${group.moduleLabel}`}</td>
                              <td className="px-3 py-3 align-top"><span className={`rounded-full border px-2 py-0.5 text-[10px] ${riskToneClass(row.risk)}`}>{riskLabel(row.risk)}</span></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  ) : (
                    <div className="px-4 py-6 text-center text-sm text-slate-500">
                      {showChangedOnly
                        ? 'لا توجد تغييرات في هذا القسم.'
                        : showEnabledOnly
                          ? 'لا توجد صلاحيات مفعلة في هذا القسم.'
                          : 'لا توجد صلاحيات مطابقة في هذا القسم.'}
                    </div>
                  )
                ) : null}
              </div>
            );
          }) : <div className="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500">لا توجد صلاحيات مطابقة للبحث الحالي.</div>}
        </div>
      </div>
    </ModuleShell>
  );
}
