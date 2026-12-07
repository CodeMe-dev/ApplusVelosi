import { Component, type ErrorInfo, type ReactNode } from 'react';
import { formatFriendlyFirestoreError } from '../firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: formatFriendlyFirestoreError(error),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-white border border-[#E3E3E3] rounded-xl p-8">
            <p className="text-xs font-semibold text-[#DC2626]">System Error</p>
            <h1 className="font-display text-xl font-bold text-[#111111] mt-1">
              Unable to complete the operation
            </h1>
            <p className="text-sm text-[#475569] mt-3 leading-relaxed break-words">
              {this.state.errorMessage || 'An unexpected application error occurred.'}
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-medium text-[#334155] border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                Reload Application
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
