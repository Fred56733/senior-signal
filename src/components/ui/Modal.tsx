import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}

const SIZES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
}

export function Modal({ open, onClose, title, children, size = 'md' }: Props) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  // Move focus into the dialog when it opens and give it back when it closes,
  // so keyboard and screen-reader users land in it (WCAG 2.4.3).
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    panel.current?.focus()
    return () => { before?.focus?.() }
  }, [open])
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="flex min-h-full items-center justify-center p-4">
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          className={`relative w-full ${SIZES[size]} bg-white rounded-card shadow-xl focus:outline-none`}>
          {title && (
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h2 id={titleId} className="text-lg font-semibold text-navy">{title}</h2>
              <button
                onClick={onClose}
                aria-label="Close"
                className="rounded-full p-1.5 text-slate-400 hover:bg-gray-100 hover:text-slate-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
          )}
          {!title && (
            <button
              onClick={onClose}
              aria-label="Close"
              className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 hover:bg-gray-100 transition-colors z-10"
            >
              <X size={18} />
            </button>
          )}
          <div className="p-6">{children}</div>
        </div>
      </div>
    </div>
  )
}
