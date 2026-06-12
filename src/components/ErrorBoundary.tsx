import React, { Component } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: React.ReactNode
  context?: string
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Log directly to localStorage — can't use hooks in a class component.
    // ErrorContext will pick this up on next mount via loadErrors().
    try {
      const existing = JSON.parse(localStorage.getItem('ss_error_log') || '[]')
      const entry = {
        id: `err_${Date.now()}`,
        message: error.message,
        stack: error.stack,
        context: this.props.context ?? 'ErrorBoundary',
        timestamp: new Date().toISOString(),
      }
      localStorage.setItem('ss_error_log', JSON.stringify([entry, ...existing].slice(0, 200)))
    } catch {}
    console.error('[ErrorBoundary]', this.props.context, error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center px-6">
          <div className="text-center max-w-md w-full">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-600 mb-4">
              <AlertTriangle size={28} />
            </div>
            <h2 className="text-xl font-bold text-navy mb-2">Something went wrong</h2>
            <p className="text-slate-500 text-sm mb-4">
              An unexpected error occurred on this page. It has been logged automatically.
            </p>
            <pre className="text-xs text-left text-slate-500 bg-gray-50 rounded-btn px-3 py-2 mb-6 overflow-auto max-h-24 border border-gray-100">
              {this.state.error.message}
            </pre>
            <button
              onClick={() => this.setState({ error: null })}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-600 text-white rounded-btn text-sm font-semibold hover:bg-brand-700 transition-colors"
            >
              <RefreshCw size={14} />
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
