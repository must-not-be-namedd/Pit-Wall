import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  detail?: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected interface error occurred.';
    let detail: string | undefined;

    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error && parsed.operationType) {
        message = `Firestore ${parsed.operationType} error on ${parsed.path || 'database'}`;
        detail = parsed.error;
      }
    } catch {
      // Regular error string
    }

    return { hasError: true, message, detail };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#081020] text-[#E6EBF5] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#F9C846]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-lg font-semibold tracking-wide">
                Pit Wall Recovery Screen
              </h1>
            </div>
            <p className="text-sm text-[#E6EBF5]">{this.state.message}</p>
            {this.state.detail && (
              <p className="text-xs font-mono-tabular text-[#94A3B8] bg-[#081020] border border-[#1E3254] rounded-lg p-3 break-words">
                {this.state.detail}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-medium transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Race Control
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
