// app/account.jsx — change my password (signs out every other device).
import { useState } from 'react'
import { post, setTokens } from '../lib/api'
import { Button, ErrorNote, Input, Modal, useToast } from './ui'

export function ChangePasswordModal({ onClose }) {
  const toast = useToast()
  const [form, setForm] = useState({ current: '', next: '', again: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const mismatch = form.again && form.next !== form.again

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const tokens = await post('/auth/password/', { current_password: form.current, new_password: form.next })
      setTokens(tokens)
      toast('Password changed. Other devices are signed out.')
      onClose()
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Modal title="Change password" onClose={onClose} busy={busy} size="small" footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!form.current || form.next.length < 8 || form.next !== form.again} onClick={save}>Save password</Button>
    </>}>
      <div className="stack" style={{ gap: 22, paddingTop: 8 }}>
        <Input label="Current password" type="password" autoComplete="current-password" value={form.current} onChange={set('current')}
          error={error?.errors?.current_password} />
        <Input label="New password" type="password" autoComplete="new-password" value={form.next} onChange={set('next')}
          hint="At least 8 characters; not only numbers." error={error?.errors?.new_password} />
        <Input label="New password again" type="password" autoComplete="new-password" value={form.again} onChange={set('again')}
          error={mismatch ? 'The two passwords are not the same.' : null} />
        {error && !error.errors?.current_password && !error.errors?.new_password && <ErrorNote error={error} />}
      </div>
    </Modal>
  )
}
