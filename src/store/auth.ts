import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Role } from '@/lib/roles'

export type User = {
  id: string
  name: string
  email: string
  role: Role
  farm: string
}

/**
 * Mock auth with the same surface as a Firebase Auth wrapper — swap the bodies
 * of login/register for `signInWithEmailAndPassword` etc. when the backend
 * lands. Demo accounts below cover every role.
 */
export const DEMO_USERS: Array<User & { password: string }> = [
  { id: 'u1', name: 'Rajwinder Kaur', email: 'owner@schm.in', password: 'demo123', role: 'farm_owner', farm: 'Green Valley Dairy' },
  { id: 'u2', name: 'Dr. Anand Rao', email: 'vet@schm.in', password: 'demo123', role: 'veterinarian', farm: 'Green Valley Dairy' },
  { id: 'u3', name: 'Priya Sharma', email: 'admin@schm.in', password: 'demo123', role: 'super_admin', farm: 'SCHM HQ' },
  { id: 'u4', name: 'Mohan Das', email: 'staff@schm.in', password: 'demo123', role: 'farm_staff', farm: 'Green Valley Dairy' },
  { id: 'u5', name: 'Dr. Meera Iyer', email: 'research@schm.in', password: 'demo123', role: 'researcher', farm: 'ICAR Field Unit' },
]

type AuthState = {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  loginWithGoogle: () => Promise<User>
  register: (name: string, email: string, password: string, farm: string) => Promise<User>
  logout: () => void
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      user: null,

      login: async (email, password) => {
        await delay(650) // simulate network
        const found = DEMO_USERS.find(
          (u) => u.email.toLowerCase() === email.trim().toLowerCase(),
        )
        if (!found || found.password !== password) {
          throw new Error('That email and password don’t match. Try a demo account below.')
        }
        const { password: _pw, ...user } = found
        set({ user })
        return user
      },

      loginWithGoogle: async () => {
        await delay(800)
        const { password: _pw, ...user } = DEMO_USERS[0]
        set({ user })
        return user
      },

      register: async (name, email, _password, farm) => {
        await delay(900)
        const user: User = {
          id: `u-${Date.now()}`,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role: 'farm_owner',
          farm: farm.trim() || 'My Farm',
        }
        set({ user })
        return user
      },

      logout: () => set({ user: null }),
    }),
    { name: 'schm-auth' },
  ),
)
