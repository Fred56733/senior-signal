// Start / resolve buttons for one alert. Resolving asks for a note because the
// server refuses to resolve without one (FR-05); the server also refuses any
// transition other than new -> in_progress -> resolved.
import React, { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { Alert } from '../types'
import { useData } from '../context/DataContext'
import { useError } from '../context/ErrorContext'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'
import { Textarea } from './ui/Input'

export function AlertActions({ alert, size = 'sm' }: { alert: Alert; size?: 'sm' | 'md' }) {
  const { transitionAlert } = useData()
  const { toast } = useError()
  const [busy, setBusy] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [note, setNote] = useState('')

  const start = async () => {
    setBusy(true)
    if (await transitionAlert(alert.id, 'start')) toast('Alert marked in progress', 'info')
    setBusy(false)
  }
  const resolve = async () => {
    if (!note.trim()) return
    setBusy(true)
    if (await transitionAlert(alert.id, 'resolve', note.trim())) {
      toast('Alert resolved', 'success')
      setResolving(false)
      setNote('')
    }
    setBusy(false)
  }

  return (
    <>
      {alert.status === 'new' && (
        <Button size={size} variant="secondary" onClick={start} loading={busy}>Mark in progress</Button>
      )}
      {alert.status === 'in_progress' && (
        <Button size={size} variant="success" leftIcon={<CheckCircle2 size={14} />} onClick={() => setResolving(true)}>
          Resolve
        </Button>
      )}
      {alert.status === 'resolved' && (
        <span className="text-xs text-green-600 font-medium flex items-center gap-1">
          <CheckCircle2 size={13} /> Resolved
        </span>
      )}
      <Modal open={resolving} onClose={() => setResolving(false)} title="Resolve alert" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{alert.title}</p>
          <Textarea
            label="What happened? (required)"
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={3}
            placeholder="e.g. Visited her room; she was fine and had slept in."
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResolving(false)}>Cancel</Button>
            <Button variant="success" onClick={resolve} disabled={!note.trim()} loading={busy}>Resolve</Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
