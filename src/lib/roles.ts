export type Role =
  | 'super_admin'
  | 'farm_owner'
  | 'veterinarian'
  | 'farm_staff'
  | 'researcher'

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Admin',
  farm_owner: 'Farm Owner',
  veterinarian: 'Veterinarian',
  farm_staff: 'Farm Staff',
  researcher: 'Researcher',
}

/** Console surfaces a role is allowed to open. */
export const PERMISSIONS: Record<Role, string[]> = {
  super_admin: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'billing', 'settings', 'admin'],
  farm_owner: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'billing', 'settings'],
  veterinarian: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'settings'],
  farm_staff: ['overview', 'animals', 'alerts', 'settings'],
  researcher: ['overview', 'animals', 'twin', 'ai', 'reports', 'settings'],
}

export const can = (role: Role, surface: string) =>
  PERMISSIONS[role]?.includes(surface) ?? false
