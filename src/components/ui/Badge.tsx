import clsx from 'clsx'
import type { PatientStatus, AlertSeverity, AlertStatus } from '../../types'

type Variant =
  | 'checked_in' | 'pending' | 'missed' | 'needs_help' | 'helped' | 'inactive'
  | 'urgent' | 'high' | 'medium' | 'low'
  | 'new' | 'in_progress' | 'resolved'
  | 'completed'
  | 'success' | 'warning' | 'error' | 'info' | 'gray'

const MAP: Record<Variant, string> = {
  checked_in:  'bg-green-100 text-green-800',
  pending:     'bg-amber-100 text-amber-800',
  missed:      'bg-red-100 text-red-800',
  needs_help:  'bg-red-100 text-red-800',
  helped:      'bg-green-100 text-green-800',
  inactive:    'bg-gray-100 text-gray-600',
  urgent:      'bg-red-100 text-red-800',
  high:        'bg-red-50 text-red-700',
  medium:      'bg-amber-100 text-amber-800',
  low:         'bg-blue-50 text-blue-700',
  new:         'bg-blue-100 text-blue-800',
  in_progress: 'bg-amber-100 text-amber-800',
  resolved:    'bg-green-100 text-green-800',
  completed:   'bg-green-100 text-green-800',
  success:     'bg-green-100 text-green-800',
  warning:     'bg-amber-100 text-amber-800',
  error:       'bg-red-100 text-red-800',
  info:        'bg-blue-50 text-blue-700',
  gray:        'bg-gray-100 text-gray-600',
}

const LABEL: Record<Variant, string> = {
  checked_in:  'Checked In',
  pending:     'Pending',
  missed:      'Missed',
  needs_help:  'Needs Help',
  helped:      'Helped',
  inactive:    'Inactive',
  urgent:      'Urgent',
  high:        'High',
  medium:      'Medium',
  low:         'Low',
  new:         'New',
  in_progress: 'In Progress',
  resolved:    'Resolved',
  completed:   'Completed',
  success:     'Success',
  warning:     'Warning',
  error:       'Error',
  info:        'Info',
  gray:        'Gray',
}

interface Props {
  variant: Variant | PatientStatus | AlertSeverity | AlertStatus
  label?: string
  className?: string
  dot?: boolean
}

export function Badge({ variant, label, className, dot }: Props) {
  const v = variant as Variant
  return (
    <span className={clsx(
      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium',
      MAP[v] ?? 'bg-gray-100 text-gray-600',
      className,
    )}>
      {dot && (
        <span className={clsx(
          'w-1.5 h-1.5 rounded-full',
          v === 'checked_in' || v === 'helped' || v === 'resolved' || v === 'completed' || v === 'success' ? 'bg-green-500' :
          v === 'pending' || v === 'medium' || v === 'in_progress' || v === 'warning' ? 'bg-amber-500' :
          v === 'missed' || v === 'needs_help' || v === 'urgent' || v === 'high' || v === 'error' ? 'bg-red-500' :
          v === 'low' || v === 'new' || v === 'info' ? 'bg-blue-500' :
          'bg-gray-400',
        )} />
      )}
      {label ?? LABEL[v] ?? variant}
    </span>
  )
}
