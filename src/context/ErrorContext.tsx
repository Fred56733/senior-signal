import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ErrorEntry {
  id: string
  message: string
  stack?: string
  context?: string
  timestamp: string
}

export type ToastType = 'success' | 'error' | 'warning' | 'info'

interface ToastEntry {
  id: string
  message: string
  type: ToastType
}

interface ErrorContextValue {
  logError: (error: Error | string, context?: string) => void
  toast: (message: string, type?: ToastType) => void
  errors: ErrorEntry[]
  clearErrors: () => void
}

// ── Storage helpers ───────────────────────────────────────────────────────────

const STORAGE_KEY = 'ss_error_log'
const MAX_ERRORS = 200

function loadErrors(): ErrorEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function saveErrors(errors: ErrorEntry[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(errors)) } catch {}
}

// ── Context ───────────────────────────────────────────────────────────────────

const ErrorContext = createContext<ErrorContextValue | null>(null)

export function ErrorProvider({ children }: { children: React.ReactNode }) {
  const [errors, setErrors] = useState<ErrorEntry[]>(() => loadErrors())
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const logError = useCallback((error: Error | string, context?: string) => {
    const entry: ErrorEntry = {
      id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      context,
      timestamp: new Date().toISOString(),
    }
    setErrors(prev => {
      const next = [entry, ...prev].slice(0, MAX_ERRORS)
      saveErrors(next)
      return next
    })
    console.error(`[Senior Signal${context ? ` / ${context}` : ''}]`, error)
  }, [])

  const toast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    setToasts(prev => [...prev.slice(-2), { id, message, type }])
    const timer = setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
      timers.current.delete(id)
    }, 4000)
    timers.current.set(id, timer)
  }, [])

  const dismiss = useCallback((id: string) => {
    const t = timers.current.get(id)
    if (t) { clearTimeout(t); timers.current.delete(id) }
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const clearErrors = useCallback(() => {
    setErrors([])
    saveErrors([])
  }, [])

  // Listen for errors emitted by DataContext via custom events (avoids circular dep)
  useEffect(() => {
    const onSsError = (e: Event) => {
      const { message, context } = (e as CustomEvent<{ message: string; context?: string }>).detail
      logError(message, context)
    }
    window.addEventListener('ss:error', onSsError)
    return () => window.removeEventListener('ss:error', onSsError)
  }, [logError])

  // Catch uncaught JS errors and unhandled promise rejections
  useEffect(() => {
    const onError = (e: ErrorEvent) => logError(e.error ?? e.message, 'window.error')
    const onRejection = (e: PromiseRejectionEvent) => logError(String(e.reason), 'unhandledRejection')
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [logError])

  return (
    <ErrorContext.Provider value={{ logError, toast, errors, clearErrors }}>
      {children}
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </ErrorContext.Provider>
  )
}

export function useError() {
  const ctx = useContext(ErrorContext)
  if (!ctx) throw new Error('useError must be used within ErrorProvider')
  return ctx
}

// ── Toast UI ──────────────────────────────────────────────────────────────────

const TOAST_CONFIG: Record<ToastType, { icon: React.ElementType; bg: string; iconClass: string }> = {
  success: { icon: CheckCircle2, bg: 'bg-green-600',  iconClass: 'text-white' },
  error:   { icon: AlertTriangle, bg: 'bg-red-600',   iconClass: 'text-white' },
  warning: { icon: AlertTriangle, bg: 'bg-amber-500', iconClass: 'text-white' },
  info:    { icon: Info,          bg: 'bg-navy',      iconClass: 'text-white' },
}

function ToastStack({ toasts, onDismiss }: { toasts: ToastEntry[]; onDismiss: (id: string) => void }) {
  if (!toasts.length) return null
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] flex flex-col gap-2 items-center pointer-events-none w-full max-w-sm px-4">
      {toasts.map(t => {
        const { icon: Icon, bg, iconClass } = TOAST_CONFIG[t.type]
        return (
          <div
            key={t.id}
            className={`flex items-center gap-3 w-full px-4 py-3 rounded-card shadow-lg text-sm font-medium text-white pointer-events-auto ${bg}`}
          >
            <Icon size={16} className={`flex-shrink-0 ${iconClass}`} />
            <span className="flex-1 leading-snug">{t.message}</span>
            <button onClick={() => onDismiss(t.id)} className="opacity-60 hover:opacity-100 transition-opacity flex-shrink-0">
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
