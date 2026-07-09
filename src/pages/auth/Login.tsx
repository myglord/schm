import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import AuthLayout from './AuthLayout'
import Field from '@/components/common/Field'
import { useAuth, DEMO_USERS } from '@/store/auth'
import { ROLE_LABELS } from '@/lib/roles'

export default function Login() {
  const { login, loginWithGoogle } = useAuth()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email, password)
      nav('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const google = async () => {
    setBusy(true)
    await loginWithGoogle()
    nav('/dashboard')
  }

  return (
    <AuthLayout
      title="Welcome back"
      sub="Sign in to your herd console. Your animals kept streaming while you were away."
      footer={
        <>
          New to SCHM?{' '}
          <Link to="/register" className="text-signal hover:underline">
            Create a farm account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@farm.in"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Password"
          type="password"
          required
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="demo123 for demo accounts"
        />
        {error && (
          <p role="alert" className="rounded-lg border border-alert/30 bg-alert/10 px-3 py-2 text-sm text-alert-soft">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" className="h-4 w-4 rounded border-line bg-transparent accent-[#34E7FF]" />
            Keep me signed in
          </label>
          <Link to="/forgot" className="text-signal hover:underline">
            Forgot password?
          </Link>
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sign in'}
        </button>
        <button
          type="button"
          onClick={google}
          disabled={busy}
          className="btn-ghost w-full disabled:opacity-60"
        >
          <GoogleMark />
          Continue with Google
        </button>
      </form>

      {/* demo role switcher */}
      <div className="mt-8 border-t border-line pt-5">
        <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
          Demo accounts — one per role
        </p>
        <div className="flex flex-wrap gap-2">
          {DEMO_USERS.map((u) => (
            <button
              key={u.email}
              type="button"
              onClick={() => {
                setEmail(u.email)
                setPassword(u.password)
              }}
              className="rounded-full border border-line px-3 py-1.5 font-mono text-[11px] text-muted transition-colors hover:border-signal/50 hover:text-bone"
            >
              {ROLE_LABELS[u.role]}
            </button>
          ))}
        </div>
      </div>
    </AuthLayout>
  )
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path fill="#EA4335" d="M12 5.04c1.62 0 3.06.56 4.2 1.64l3.12-3.12C17.4 1.8 14.9.75 12 .75 7.55.75 3.7 3.3 1.82 7.02l3.66 2.84C6.36 7.1 8.94 5.04 12 5.04Z" />
      <path fill="#4285F4" d="M23.25 12.27c0-.93-.08-1.6-.26-2.3H12v4.36h6.44c-.13 1.08-.83 2.7-2.39 3.8l3.57 2.77c2.14-1.97 3.63-4.88 3.63-8.63Z" />
      <path fill="#FBBC05" d="M5.5 14.3a6.9 6.9 0 0 1-.38-2.3c0-.8.14-1.57.36-2.3L1.82 6.86A11.25 11.25 0 0 0 .75 12c0 1.83.44 3.56 1.2 5.1l3.55-2.8Z" />
      <path fill="#34A853" d="M12 23.25c3.06 0 5.63-1 7.5-2.75l-3.57-2.77c-.96.67-2.25 1.13-3.93 1.13-3.06 0-5.66-2.06-6.55-4.86L1.9 16.83C3.77 20.6 7.6 23.25 12 23.25Z" />
    </svg>
  )
}
