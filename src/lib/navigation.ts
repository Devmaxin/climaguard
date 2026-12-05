export type NavigationItem = {
  label: string
  to: string
  end?: boolean
}

export const productNavigation: NavigationItem[] = [
  { label: 'How it works', to: '/#how-it-works' },
  { label: 'Use cases', to: '/#use-cases' },
]

export const utilityNavigation: NavigationItem[] = [
  { label: 'Overview', to: '/', end: true },
  { label: 'Architecture', to: '/system' },
  { label: 'TapeOut Verification', to: '/receipts' },
]

export type NavigationLocation = {
  pathname: string
  hash: string
}

/**
 * A route is active only when both its path and its hash match. Hash links such
 * as `/#how-it-works` therefore cannot all light up just because the visitor is
 * on the homepage.
 */
export function isNavigationItemActive(
  item: NavigationItem,
  location: NavigationLocation,
): boolean {
  const [pathname, hash] = item.to.split('#')
  const targetPath = pathname || '/'

  if (location.pathname !== targetPath) return false
  if (!hash) return true

  return location.hash === `#${hash}`
}
