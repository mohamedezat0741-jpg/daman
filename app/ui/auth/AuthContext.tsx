import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

type SessionUser = {
  id: string;
  username: string;
  fullName: string;
  isActive: boolean;
  roleIds: string[];
  permissionCodes: string[];
};

type AuthSession = {
  token: string;
  createdAt: string;
  lastUsedAt: string;
  user: SessionUser;
};

type AuthContextValue = {
  status: 'loading' | 'guest' | 'authenticated';
  session: AuthSession | null;
  refreshSession: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (moduleKey: string, actionKey?: string) => boolean;
};

type BridgeResponse<T> = { ok: boolean; data?: T; error?: string };

const AuthContext = createContext<AuthContextValue | null>(null);

function getDamanBridge() {
  if (typeof window === 'undefined' || !window.daman) {
    throw new Error('Electron bridge غير متاح. تحقق من preload/build ثم أعد تشغيل التطبيق');
  }
  return window.daman;
}


function ensureOk<T>(response: BridgeResponse<T>): T {
  if (!response || response.ok !== true) throw new Error(response?.error || 'حدث خطأ غير متوقع');
  return response.data as T;
}

function normalizeSession(payload: unknown): AuthSession | null {
  if (!payload || typeof payload !== 'object') return null;
  const session = payload as Partial<AuthSession> & { user?: Partial<SessionUser> | null };
  const user = session.user;
  if (!user || typeof user !== 'object') return null;
  if (typeof session.token !== 'string' || !session.token.trim()) return null;
  if (typeof user.id !== 'string' || !user.id.trim()) return null;
  if (typeof user.username !== 'string' || !user.username.trim()) return null;
  return {
    token: session.token,
    createdAt: typeof session.createdAt === 'string' ? session.createdAt : new Date(0).toISOString(),
    lastUsedAt: typeof session.lastUsedAt === 'string' ? session.lastUsedAt : new Date(0).toISOString(),
    user: {
      id: user.id,
      username: user.username,
      fullName: typeof user.fullName === 'string' && user.fullName.trim() ? user.fullName : user.username,
      isActive: Boolean(user.isActive),
      roleIds: Array.isArray(user.roleIds) ? user.roleIds.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [],
      permissionCodes: Array.isArray((user as { permissionCodes?: unknown }).permissionCodes) ? (user as { permissionCodes: unknown[] }).permissionCodes.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
    }
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'guest' | 'authenticated'>('loading');
  const [session, setSession] = useState<AuthSession | null>(null);

  const refreshSession = useCallback(async () => {
    setStatus('loading');
    try {
      const payload = normalizeSession(ensureOk<AuthSession | null>(await getDamanBridge().getCurrentSession()));
      setSession(payload);
      setStatus(payload ? 'authenticated' : 'guest');
    } catch {
      setSession(null);
      setStatus('guest');
    }
  }, []);

  useEffect(() => { void refreshSession(); }, [refreshSession]);

  const login = useCallback(async (username: string, password: string) => {
    const payload = normalizeSession(ensureOk<AuthSession>(await getDamanBridge().login({ username, password })));
    if (!payload) throw new Error('استجابة تسجيل الدخول غير صالحة');
    setSession(payload);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await getDamanBridge().logout();
    setSession(null);
    setStatus('guest');
  }, []);

  const hasPermission = useCallback((moduleKey: string, actionKey = 'view') => {
    const codes = session?.user.permissionCodes ?? [];
    if (!session?.user.id) return false;
    if (codes.includes('ADMIN.MANAGE')) return true;
    const base = String(moduleKey ?? '').trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
    const action = String(actionKey ?? 'view').trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
    return codes.includes(`${base}.${action}`) || codes.includes(`${base}.MANAGE`);
  }, [session]);

  const value = useMemo(() => ({ status, session, refreshSession, login, logout, hasPermission }), [status, session, refreshSession, login, logout, hasPermission]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
