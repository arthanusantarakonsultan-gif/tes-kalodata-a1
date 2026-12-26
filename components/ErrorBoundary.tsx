'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Error boundary untuk mencegah seluruh layar putih saat terjadi error runtime tak terduga.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Terjadi gangguan tampilan sementara.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[LarisData ErrorBoundary]', error);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="mx-auto my-12 max-w-md rounded-xl border border-error/30 bg-surface p-6 text-center space-y-4"
        >
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-error/15 text-error">
            <AlertTriangle className="h-5 w-5" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-on-surface">
              {this.props.title ?? 'Halaman mengalami gangguan'}
            </h2>
            <p className="text-xs text-on-surface-muted leading-relaxed">
              {this.state.message}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-on-primary hover:opacity-90 transition-opacity cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Coba Lagi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
