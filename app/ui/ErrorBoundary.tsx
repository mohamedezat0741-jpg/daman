import React from 'react';

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع في الواجهة.' };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
          <div className="mx-auto max-w-3xl rounded-2xl border border-rose-800 bg-slate-900 p-6">
            <h1 className="mb-3 text-2xl font-bold text-rose-300">حدث خطأ في الشاشة الحالية</h1>
            <p className="mb-4 text-sm text-slate-300">تم منع سقوط التطبيق بالكامل. يمكنك العودة لشاشة أخرى أو إعادة تشغيل الصفحة بعد إصلاح السبب.</p>
            <pre className="overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400">{this.state.message}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
