// The badge of each agentics role, by the role's name. A role without a file here has no badge.

const URLS = import.meta.glob<string>('./role-icons/*.png', { eager: true, import: 'default' })

export function roleIcon(role: string | undefined): string | undefined {
  return role === undefined ? undefined : URLS[`./role-icons/${role}.png`]
}
