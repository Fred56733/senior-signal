import React from 'react'
import { Button } from './Button'

interface Props {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
  /** Patient portal: 18 px+ text and 4.5:1 contrast (item 11). */
  large?: boolean
}

export function EmptyState({ icon, title, description, action, large = false }: Props) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      {icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-slate-400">
          {icon}
        </div>
      )}
      <h3 className={`${large ? 'text-xl' : 'text-base'} font-semibold text-navy mb-1`}>{title}</h3>
      {description && <p className={`${large ? 'text-lg text-slate-600' : 'text-sm text-slate-500'} max-w-xs mb-4`}>{description}</p>}
      {action && (
        <Button onClick={action.onClick} size="sm">{action.label}</Button>
      )}
    </div>
  )
}
