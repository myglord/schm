import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import AuthLayout from './AuthLayout'
import Field from '@/components/common/Field'
import { useAuth } from '@/store/auth'

export default function Register() {
  const { register } = useAuth()
  const nav = useNavigate()
  const [form, setForm] = useState({ name: '', farm: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    await register(form.name, form.email, form.password, form.farm)
    nav('/dashboard')
  }

  return (
    <AuthLayout
      title="Bring your herd online"
      sub="A farm-owner account with a 14-day Professional trial. No card needed — your first sensor kit ships after setup."
      footer={
        <>
          Already monitoring?{' '}
          <Link to="/login" className="text-signal hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Your name" required placeholder="Rajwinder Kaur" value={form.name} onChange={set('name')} />
        <Field label="Farm name" required placeholder="Green Valley Dairy" value={form.farm} onChange={set('farm')} />
        <Field label="Email" type="email" required autoComplete="email" placeholder="you@farm.in" value={form.email} onChange={set('email')} />
        <Field
          label="Password"
          type="password"
          required
          autoComplete="new-password"
          placeholder="8+ characters"
          minLength={8}
          value={form.password}
          onChange={set('password')}
        />
        <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create account'}
        </button>
        <p className="text-xs leading-relaxed text-muted">
          We’ll send a verification link to your email. By continuing you agree to
          the Terms and the Data & AI Ethics policy — your herd data stays yours.
        </p>
      </form>
    </AuthLayout>
  )
}
