import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import AuthLayout from './AuthLayout'
import Field from '@/components/common/Field'

export default function Forgot() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSent(true)
  }

  return (
    <AuthLayout
      title="Reset your password"
      sub="Tell us the email on the account and we’ll send a reset link."
      footer={
        <>
          Remembered it?{' '}
          <Link to="/login" className="text-signal hover:underline">
            Back to sign in
          </Link>
        </>
      }
    >
      {sent ? (
        <div className="rounded-2xl border border-vital/30 bg-vital/10 p-5">
          <MailCheck className="h-6 w-6 text-vital" />
          <p className="mt-3 text-sm text-bone">
            Reset link sent to <span className="font-medium">{email}</span>.
          </p>
          <p className="mt-1 text-sm text-muted">
            Check spam if it hasn’t arrived in two minutes.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="Email"
            type="email"
            required
            placeholder="you@farm.in"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="btn-primary w-full">
            Send reset link
          </button>
        </form>
      )}
    </AuthLayout>
  )
}
