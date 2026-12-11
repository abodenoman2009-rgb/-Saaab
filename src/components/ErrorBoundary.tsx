import React from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center p-6 bg-[#080B12] text-[#EEF2FF]">
          <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-[#0E1320] p-8 text-center space-y-4">
            <h1 className="text-xl font-semibold">حدث خلل غير متوقع</h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              توقف جزء من الواجهة عن العرض بشكل سليم. محادثاتك المحفوظة آمنة ويمكنك إعادة تحميل الصفحة للمتابعة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              إعادة التحميل
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
