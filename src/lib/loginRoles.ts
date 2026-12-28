/** The app has a separate login screen for each kind of account. */
export type LoginRole = 'admin' | 'assessor' | 'participant'

const LOGIN_PATHS: Record<LoginRole, string> = {
  admin: '/login',
  assessor: '/assessor/login',
  participant: '/participant/login',
}

/** The role named in a link, or null if it is missing or not one we know. */
export const parseLoginRole = (value: string | null): LoginRole | null =>
  (Object.keys(LOGIN_PATHS) as LoginRole[]).find(role => role === value) ?? null

/**
 * Where a role signs in. Without a role, the start page, where people choose:
 * guessing one sent assessors and participants to the admin login.
 */
export const loginPathFor = (role: LoginRole | null): string => (role ? LOGIN_PATHS[role] : '/')

export const forgotPasswordPathFor = (role: LoginRole): string => `/forgot-password?role=${role}`
