import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected darkroom error',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('BOOTH ErrorBoundary caught:', error, info);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-[100dvh] w-full bg-[#0B0B0C] text-[#F2F1ED] flex items-center justify-center p-4 font-mono select-none">
        <div className="w-full max-w-sm bg-[#141416] border border-white/[0.1] rounded-[4px] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00]" />
            <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#F2F1ED]">
              RECOVERY
            </span>
          </div>

          <p className="font-sans text-[13px] text-[#7A7A82] leading-relaxed">
            BOOTH encountered an unexpected error and paused to protect your session.
          </p>

          {this.state.message && (
            <p className="text-[10px] tracking-[0.06em] text-[#FF4D00] bg-[#0B0B0C] border border-white/[0.08] rounded-[3px] px-2.5 py-2 break-words">
              {this.state.message}
            </p>
          )}

          <button
            type="button"
            onClick={this.handleReload}
            className="w-full h-10 flex items-center justify-center gap-2 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-semibold tracking-[0.14em] uppercase hover:bg-[#F2F1ED] transition-colors cursor-pointer"
          >
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>RELOAD BOOTH</span>
          </button>
        </div>
      </div>
    );
  }
}
