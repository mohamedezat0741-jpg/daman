import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@ui/auth/AuthContext';

export function LoginPage() {
  const navigate = useNavigate();
  const { login, status } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/30 p-8">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-bold text-emerald-300">DAMAN POS</h1>
          <p className="mt-2 text-sm text-slate-400">سجّل الدخول أولًا للوصول إلى النظام.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-2">
            <span className="text-sm text-slate-300">اسم الدخول</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-emerald-500" placeholder="مثال: admin" autoFocus />
          </label>
          <label className="block space-y-2">
            <span className="text-sm text-slate-300">كلمة المرور</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-emerald-500" placeholder="أدخل كلمة المرور" />
          </label>
          {error ? <div className="rounded-xl border border-rose-700 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">{error}</div> : null}
          <button type="submit" disabled={busy || status === 'loading'} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700">
            {busy ? 'جارٍ تسجيل الدخول...' : 'دخول'}
          </button>
        </form>
        <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-400">
          <div>بيانات تجريبية افتراضية:</div>
          <div>admin / demo-admin</div>
          <div>cashier / demo-cashier</div>
        </div>
      </div>
    </div>
  );
}
