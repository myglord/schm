import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Role } from '@/lib/roles'
import { api, tokens } from '@/lib/api'

export type User = {
  id: string
  name: string
  email: string
  role: Role
  farm: string
  farmId?: string
  avatarUrl?: string | null
}

/**
 * Auth backed by the SCHM API (server/). Method surface is unchanged from the
 * previous mock, so the auth pages didn't have to move. The demo accounts below
 * are the ones seeded by the backend (all use password `demo123`) and power the
 * one-click demo buttons on the login screen.
 */
export const DEMO_USERS: Array<User & { password: string }> = [
  { id: 'u1', name: 'Musenge Wa Musenge', email: 'mmyglord3@gmail.com', password: 'demo123', role: 'farm_owner', farm: 'Green Valley Dairy' },
  { id: 'u2', name: 'Dr. Anand Rao', email: 'vet@schm.in', password: 'demo123', role: 'veterinarian', farm: 'Green Valley Dairy' },
  { id: 'u3', name: 'Priya Sharma', email: 'admin@schm.in', password: 'demo123', role: 'super_admin', farm: 'SCHM HQ' },
  { id: 'u4', name: 'Mohan Das', email: 'staff@schm.in', password: 'demo123', role: 'farm_staff', farm: 'Green Valley Dairy' },
  { id: 'u5', name: 'Dr. Meera Iyer', email: 'research@schm.in', password: 'demo123', role: 'researcher', farm: 'ICAR Field Unit' },
]

type AuthResponse = { user: User; accessToken: string; refreshToken: string }

type AuthState = {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  loginWithGoogle: () => Promise<User>
  register: (name: string, email: string, password: string, farm: string) => Promise<User>
  logout: () => void
}

function persistSession(set: (p: Partial<AuthState>) => void, res: AuthResponse): User {
  tokens.set(res.accessToken, res.refreshToken)
  set({ user: res.user })
  return res.user
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      user: null,

      login: async (email, password) => {
        const res = await api.post<AuthResponse>('/auth/login', {
          email: email.trim(),
          password,
        })
        return persistSession(set, res)
      },

      loginWithGoogle: async () => {
        // Backend stub upserts a demo Google identity; a production build would
        // pass a real Google ID token here.
        const res = await api.post<AuthResponse>('/auth/google', {})
        return persistSession(set, res)
      },

      register: async (name, email, password, farm) => {
        const res = await api.post<AuthResponse>('/auth/register', {
          name: name.trim(),
          email: email.trim(),
          password,
          farm: farm.trim() || 'My Farm',
        })
        return persistSession(set, res)
      },

      logout: () => {
        if (tokens.refresh) {
          void api.post('/auth/logout', { refreshToken: tokens.refresh }).catch(() => {})
        }
        tokens.clear()
        set({ user: null })
      },
    }),
    { name: 'schm-auth' },
  ),
)
