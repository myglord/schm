import { useEffect, useState } from 'react'
import { User, Building2, Users, Cpu, Bell, Lock, Check, Loader2, KeyRound, Copy, RefreshCw } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useAuth } from '@/store/auth'
import { ROLE_LABELS, type Role } from '@/lib/roles'
import { cx } from '@/lib/utils'

const TABS = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'farm', label: 'Farm', icon: Building2 },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'devices', label: 'Devices', icon: Cpu },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: Lock },
] as const
type TabId = (typeof TABS)[number]['id']

export default function Settings() {
  const [tab, setTab] = useState<TabId>('profile')
  const role = useAuth((s) => s.user?.role)
  const canManage = role === 'farm_owner' || role === 'super_admin'

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-2">Settings</p>
        <h1 className="font-display text-2xl font-semibold text-bone">Account & farm configuration</h1>
      </div>

      <div className="grid gap-4 lg:grid-cols-[200px_1fr]">
        <nav className="flex gap-1.5 overflow-x-auto lg:flex-col">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cx(
                'flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm transition-colors',
                tab === t.id ? 'bg-signal/10 text-bone ring-1 ring-signal/25' : 'text-muted hover:bg-white/[0.04] hover:text-bone',
              )}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </nav>

        <section className="glass rounded-2xl p-6">
          {tab === 'profile' && <ProfileTab />}
          {tab === 'farm' && <FarmTab canManage={canManage} />}
          {tab === 'team' && <TeamTab canManage={canManage} />}
          {tab === 'devices' && <DevicesTab canManage={canManage} />}
          {tab === 'notifications' && <NotificationsTab />}
          {tab === 'security' && <SecurityTab />}
        </section>
      </div>
    </div>
  )
}

// -- shared bits ------------------------------------------------------------

function Saved() {
  return (
    <span className="flex items-center gap-1 font-mono text-[11px] text-vital">
      <Check className="h-3.5 w-3.5" /> Saved
    </span>
  )
}

function TextField({ label, value, onChange, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-muted">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-line bg-white/[0.02] px-3.5 py-2.5 text-sm text-bone placeholder:text-muted/50 focus:border-signal/50 focus:outline-none"
      />
    </label>
  )
}

// -- Profile ----------------------------------------------------------------

function ProfileTab() {
  const user = useAuth((s) => s.user)
  const [name, setName] = useState(user?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  async function save() {
    setBusy(true)
    try {
      const { user: updated } = await api.patch<{ user: { name: string } }>('/users/me', { name })
      if (user) useAuth.setState({ user: { ...user, name: updated.name } })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-md space-y-4">
      <h2 className="text-sm font-medium text-bone">Your profile</h2>
      <div className="flex items-center gap-3">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-signal/15 font-display text-xl font-semibold text-signal">
          {user?.name?.slice(0, 1) ?? '?'}
        </span>
        <div>
          <p className="text-sm text-bone">{user?.email}</p>
          <p className="font-mono text-[11px] text-muted">{user ? ROLE_LABELS[user.role] : ''} · {user?.farm}</p>
        </div>
      </div>
      <TextField label="Full name" value={name} onChange={setName} />
      <TextField label="Email" value={user?.email ?? ''} onChange={() => {}} />
      <div className="flex items-center gap-3">
        <button onClick={save} disabled={busy || !name.trim()} className="btn-primary !px-4 !py-2.5 text-sm disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save changes
        </button>
        {saved && <Saved />}
      </div>
    </div>
  )
}

// -- Farm -------------------------------------------------------------------

function FarmTab({ canManage }: { canManage: boolean }) {
  const { data, reload } = useApi<{ farm: { name: string; location: string | null; timezone: string; _count: { users: number; animals: number; devices: number } } }>('/farms/current')
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const farm = data?.farm

  // hydrate the editable fields once, when the farm first loads
  useEffect(() => {
    if (farm && !hydrated) {
      setName(farm.name)
      setLocation(farm.location ?? '')
      setHydrated(true)
    }
  }, [farm, hydrated])

  async function save() {
    setBusy(true)
    try {
      await api.patch('/farms/current', { name, location: location || null })
      setSaved(true)
      reload()
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setBusy(false)
    }
  }

  if (!farm) return <p className="text-sm text-muted">Loading…</p>

  return (
    <div className="max-w-md space-y-4">
      <h2 className="text-sm font-medium text-bone">Farm</h2>
      <div className="grid grid-cols-3 gap-2.5">
        <Stat label="Team" value={farm._count.users} />
        <Stat label="Animals" value={farm._count.animals} />
        <Stat label="Devices" value={farm._count.devices} />
      </div>
      <TextField label="Farm name" value={name} onChange={setName} />
      <TextField label="Location" value={location} onChange={setLocation} placeholder="e.g. Ludhiana, Punjab" />
      <TextField label="Timezone" value={farm.timezone} onChange={() => {}} />
      {canManage ? (
        <div className="flex items-center gap-3">
          <button onClick={save} disabled={busy || !name.trim()} className="btn-primary !px-4 !py-2.5 text-sm disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
          </button>
          {saved && <Saved />}
        </div>
      ) : (
        <p className="font-mono text-[11px] text-muted">Only the owner or an admin can edit the farm.</p>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3 text-center">
      <p className="font-display text-xl font-semibold text-bone">{value}</p>
      <p className="font-mono text-[9px] uppercase tracking-wide text-muted">{label}</p>
    </div>
  )
}

// -- Team -------------------------------------------------------------------

type Teammate = { id: string; name: string; email: string; role: Role }

function TeamTab({ canManage }: { canManage: boolean }) {
  const { data, reload } = useApi<{ users: Teammate[] }>('/users')
  const me = useAuth((s) => s.user)

  async function setRole(id: string, role: Role) {
    await api.patch(`/users/${id}/role`, { role })
    reload()
  }

  return (
    <div>
      <h2 className="mb-4 text-sm font-medium text-bone">Team · {data?.users.length ?? 0} members</h2>
      <div className="space-y-2">
        {data?.users.map((u) => (
          <div key={u.id} className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.02] p-3.5">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-signal/15 font-display text-sm font-semibold text-signal">
              {u.name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-bone">
                {u.name} {u.id === me?.id && <span className="font-mono text-[10px] text-muted">(you)</span>}
              </p>
              <p className="truncate font-mono text-[11px] text-muted">{u.email}</p>
            </div>
            {canManage && u.id !== me?.id ? (
              <select
                value={u.role}
                onChange={(e) => setRole(u.id, e.target.value as Role)}
                className="rounded-lg border border-line bg-abyss px-2.5 py-1.5 text-xs text-bone focus:border-signal/50 focus:outline-none"
              >
                {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="rounded-full border border-line px-2.5 py-1 font-mono text-[10px] text-muted">{ROLE_LABELS[u.role]}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// -- Devices ----------------------------------------------------------------

type Device = { id: string; type: string; status: string; battery: number; signal: number; animal: { name: string } | null }

function DevicesTab({ canManage }: { canManage: boolean }) {
  const { data, reload } = useApi<{ devices: Device[]; total: number; online: number }>('/devices')
  const [newKey, setNewKey] = useState<{ id: string; key: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function rotate(id: string) {
    setBusy(true)
    try {
      const res = await api.post<{ key: string }>(`/devices/${id}/rotate-key`)
      setNewKey({ id, key: res.key })
      reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-medium text-bone">
          Sensor fleet · <span className="text-vital">{data?.online ?? 0}</span> online / {data?.total ?? 0}
        </h2>
      </div>

      {newKey && (
        <div className="mb-4 rounded-xl border border-signal/30 bg-signal/[0.06] p-3.5">
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-signal">
            <KeyRound className="h-3.5 w-3.5" /> New key for {newKey.id} — copy it now, shown once
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 truncate rounded-lg bg-ink/60 px-3 py-2 font-mono text-xs text-bone">{newKey.key}</code>
            <button onClick={() => navigator.clipboard.writeText(newKey.key)} className="btn-ghost !px-3 !py-2 text-xs">
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
        {data?.devices.map((d) => (
          <div key={d.id} className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.02] p-3.5">
            <span className={cx('h-2 w-2 shrink-0 rounded-full', d.status === 'online' ? 'bg-vital' : 'bg-muted')} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-bone">
                {d.id} <span className="font-mono text-[10px] text-muted">· {d.type}</span>
              </p>
              <p className="font-mono text-[10px] text-muted">
                {d.animal?.name ?? 'unassigned'} · battery {d.battery}% · signal {d.signal}%
              </p>
            </div>
            {canManage && (
              <button onClick={() => rotate(d.id)} disabled={busy} className="btn-ghost !px-2.5 !py-1.5 text-xs disabled:opacity-50" title="Rotate API key">
                <RefreshCw className={cx('h-3.5 w-3.5', busy && 'animate-spin')} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// -- Notifications ----------------------------------------------------------

const NOTIF_KEY = 'schm-notif-prefs'
const CHANNELS = [
  { id: 'email', label: 'Email alerts', desc: 'High-risk & disease alerts to your inbox' },
  { id: 'sms', label: 'SMS', desc: 'Critical FMD alerts by text' },
  { id: 'whatsapp', label: 'WhatsApp', desc: 'Alerts and daily digest on WhatsApp' },
  { id: 'push', label: 'Push', desc: 'Browser & mobile push notifications' },
] as const

function NotificationsTab() {
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(NOTIF_KEY) ?? '') || { email: true, sms: false, whatsapp: true, push: true }
    } catch {
      return { email: true, sms: false, whatsapp: true, push: true }
    }
  })

  function toggle(id: string) {
    const next = { ...prefs, [id]: !prefs[id] }
    setPrefs(next)
    localStorage.setItem(NOTIF_KEY, JSON.stringify(next))
  }

  return (
    <div className="max-w-lg">
      <h2 className="mb-4 text-sm font-medium text-bone">Notification channels</h2>
      <div className="space-y-2">
        {CHANNELS.map((c) => (
          <div key={c.id} className="flex items-center justify-between rounded-xl border border-line bg-white/[0.02] p-3.5">
            <div>
              <p className="text-sm text-bone">{c.label}</p>
              <p className="font-mono text-[10px] text-muted">{c.desc}</p>
            </div>
            <button
              onClick={() => toggle(c.id)}
              className={cx('relative h-6 w-11 rounded-full border transition-colors', prefs[c.id] ? 'border-signal/40 bg-signal/20' : 'border-line bg-white/[0.04]')}
              aria-label={`Toggle ${c.label}`}
            >
              <span className={cx('absolute top-0.5 h-4 w-4 rounded-full transition-all', prefs[c.id] ? 'left-6 bg-signal' : 'left-0.5 bg-muted')} />
            </button>
          </div>
        ))}
      </div>
      <p className="mt-3 font-mono text-[10px] text-muted">Preferences are stored on this device.</p>
    </div>
  )
}

// -- Security ---------------------------------------------------------------

function SecurityTab() {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  async function submit() {
    setMsg(null)
    if (next.length < 6) return setMsg({ tone: 'err', text: 'New password must be at least 6 characters.' })
    if (next !== confirm) return setMsg({ tone: 'err', text: 'New passwords do not match.' })
    setBusy(true)
    try {
      await api.post('/auth/change-password', { currentPassword: cur, newPassword: next })
      setMsg({ tone: 'ok', text: 'Password changed. Other sessions were signed out.' })
      setCur('')
      setNext('')
      setConfirm('')
    } catch (e) {
      setMsg({ tone: 'err', text: e instanceof ApiError ? e.message : 'Could not change password.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-md space-y-4">
      <h2 className="text-sm font-medium text-bone">Change password</h2>
      <TextField label="Current password" value={cur} onChange={setCur} type="password" />
      <TextField label="New password" value={next} onChange={setNext} type="password" />
      <TextField label="Confirm new password" value={confirm} onChange={setConfirm} type="password" />
      {msg && (
        <p className={cx('font-mono text-[11px]', msg.tone === 'ok' ? 'text-vital' : 'text-alert')}>{msg.text}</p>
      )}
      <button onClick={submit} disabled={busy || !next} className="btn-primary !px-4 !py-2.5 text-sm disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Update password
      </button>
    </div>
  )
}
