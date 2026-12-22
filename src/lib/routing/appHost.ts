export const DEFAULT_PLATFORM_BASE_DOMAIN = 'freedomplatform.cc'

const configuredBaseDomain = import.meta.env?.VITE_PLATFORM_BASE_DOMAIN?.trim().toLowerCase()

export const PLATFORM_BASE_DOMAIN = configuredBaseDomain || DEFAULT_PLATFORM_BASE_DOMAIN

export const RESERVED_SUBDOMAINS = [
  'admin',
  'www',
  'platform',
  'app',
  'api',
  'mail',
  'support',
  'status',
  'static',
  'assets',
] as const

const reservedSubdomains = new Set<string>(RESERVED_SUBDOMAINS)
const organizationSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Онлайн-меню клуба для гостей: theligamenu.freedomplatform.cc → клуб theliga. */
const PUBLIC_MENU_SUFFIX = 'menu'

export type AppHostContext =
  | { mode: 'platform-admin' }
  | { mode: 'tenant'; slug: string }
  | { mode: 'public-menu'; slug: string }
  | { mode: 'legacy' }
  | { mode: 'unknown' }

type UrlOptions = {
  baseDomain?: string
  hostname?: string
  origin?: string
}

const normalizeHostname = (hostname: string) => hostname.trim().toLowerCase().replace(/\.$/, '')

const normalizeBaseDomain = (baseDomain: string) =>
  normalizeHostname(baseDomain).replace(/^\.+|\.+$/g, '')

const normalizePath = (path: string) => {
  if (!path || path === '/') return '/'
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}

const getBrowserLocation = () => {
  if (typeof window === 'undefined') return null
  return window.location
}

export const isReservedOrganizationSlug = (slug: string) =>
  reservedSubdomains.has(slug.trim().toLowerCase())

export const isValidOrganizationSlug = (slug: string) => {
  const normalizedSlug = slug.trim().toLowerCase()
  return (
    organizationSlugPattern.test(normalizedSlug) &&
    !isReservedOrganizationSlug(normalizedSlug) &&
    // Такой адрес открывает онлайн-меню другого клуба (см. parseAppHostname).
    !normalizedSlug.endsWith(PUBLIC_MENU_SUFFIX)
  )
}

export function parseAppHostname(
  hostname: string,
  baseDomain = PLATFORM_BASE_DOMAIN,
): AppHostContext {
  const normalizedHostname = normalizeHostname(hostname)
  const normalizedBaseDomain = normalizeBaseDomain(baseDomain)

  if (
    normalizedHostname === 'localhost' ||
    normalizedHostname === '127.0.0.1' ||
    normalizedHostname === '::1' ||
    normalizedHostname.endsWith('.localhost') ||
    normalizedHostname === 'vercel.app' ||
    normalizedHostname.endsWith('.vercel.app')
  ) {
    return { mode: 'legacy' }
  }

  if (normalizedHostname === `admin.${normalizedBaseDomain}`) {
    return { mode: 'platform-admin' }
  }

  const tenantSuffix = `.${normalizedBaseDomain}`
  if (normalizedHostname.endsWith(tenantSuffix)) {
    const subdomain = normalizedHostname.slice(0, -tenantSuffix.length)

    if (
      !subdomain.includes('.') &&
      organizationSlugPattern.test(subdomain) &&
      !isReservedOrganizationSlug(subdomain)
    ) {
      if (subdomain.endsWith(PUBLIC_MENU_SUFFIX)) {
        const menuSlug = subdomain.slice(0, -PUBLIC_MENU_SUFFIX.length)
        return organizationSlugPattern.test(menuSlug)
          ? { mode: 'public-menu', slug: menuSlug }
          : { mode: 'unknown' }
      }
      return { mode: 'tenant', slug: subdomain }
    }
  }

  return { mode: 'unknown' }
}

/**
 * Slug клуба, если открыто онлайн-меню для гостей, иначе null.
 * На localhost и vercel.app поддоменов нет, поэтому там меню открывается по пути /menu/<slug>.
 */
export function getPublicMenuSlug(hostname: string, pathname: string, baseDomain = PLATFORM_BASE_DOMAIN) {
  const host = parseAppHostname(hostname, baseDomain)
  if (host.mode === 'public-menu') return host.slug
  if (host.mode !== 'legacy') return null
  const slug = pathname.match(/^\/menu\/([^/]+)\/?$/)?.[1]?.toLowerCase()
  return slug && organizationSlugPattern.test(slug) ? slug : null
}

/** Постоянный адрес онлайн-меню: он печатается в QR-коде. */
export const getPublicMenuProductionUrl = (slug: string) =>
  `https://${slug.trim().toLowerCase()}${PUBLIC_MENU_SUFFIX}.${normalizeBaseDomain(PLATFORM_BASE_DOMAIN)}`

/** Ссылка «открыть меню»: на localhost и vercel.app ведёт в эту же сборку. */
export function getPublicMenuUrl(slug: string) {
  const location = getBrowserLocation()
  return location && parseAppHostname(location.hostname).mode === 'legacy'
    ? `${location.origin}/menu/${slug}`
    : getPublicMenuProductionUrl(slug)
}

export const getCurrentAppHost = (): AppHostContext => {
  const location = getBrowserLocation()
  return location ? parseAppHostname(location.hostname) : { mode: 'unknown' }
}

export const getRouteOrganizationSlug = (routeSlug?: string | null): string | null => {
  const host = getCurrentAppHost()
  return host.mode === 'tenant' ? host.slug : routeSlug ?? null
}

/**
 * Владелец платформы открывает клуб прямо в admin.freedomplatform.cc — по пути /o/<slug>/…,
 * в той же сессии (без нового входа, пароля и кода). На адресе клуба префикса нет.
 */
export const PLATFORM_ORGANIZATION_PREFIX = '/o'

export const getOrganizationPathPrefix = (slug: string): string =>
  getCurrentAppHost().mode === 'platform-admin' ? `${PLATFORM_ORGANIZATION_PREFIX}/${slug}` : `/${slug}`

export const getTenantRoutePath = (path: string, slug?: string | null): string => {
  const normalizedPath = normalizePath(path)
  const host = getCurrentAppHost()

  if (host.mode === 'tenant') return normalizedPath
  if (!slug) return normalizedPath
  const prefix = getOrganizationPathPrefix(slug)
  return normalizedPath === '/' ? prefix : `${prefix}${normalizedPath}`
}

/** Ссылка «открыть клуб» для владельца: в админке платформы — внутри неё, без повторного входа. */
export function getOrganizationViewUrl(slug: string, path = '/'): string {
  if (getCurrentAppHost().mode === 'platform-admin') {
    return getTenantRoutePath(path, slug.trim().toLowerCase())
  }
  return getOrganizationUrl(slug, path)
}

export const getPlatformRoutePath = (path = '/'): string => {
  const normalizedPath = normalizePath(path)
  const host = getCurrentAppHost()

  if (host.mode === 'platform-admin') {
    if (normalizedPath === '/platform') return '/'
    return normalizedPath.startsWith('/platform/')
      ? normalizedPath.slice('/platform'.length)
      : normalizedPath
  }

  if (normalizedPath === '/' || normalizedPath === '/platform') return '/platform'
  return normalizedPath.startsWith('/platform/') ? normalizedPath : `/platform${normalizedPath}`
}

export function getOrganizationUrl(slug: string, path = '/', options: UrlOptions = {}): string {
  const normalizedSlug = slug.trim().toLowerCase()
  const normalizedPath = normalizePath(path)
  const location = getBrowserLocation()
  const hostname = options.hostname ?? location?.hostname ?? ''
  const origin = options.origin ?? location?.origin
  const baseDomain = options.baseDomain ?? PLATFORM_BASE_DOMAIN
  const host = parseAppHostname(hostname, baseDomain)

  if (host.mode === 'legacy' && origin) {
    const legacyPath = normalizedPath === '/' ? `/${normalizedSlug}` : `/${normalizedSlug}${normalizedPath}`
    return new URL(legacyPath, origin).toString()
  }

  return `https://${normalizedSlug}.${normalizeBaseDomain(baseDomain)}${
    normalizedPath === '/' ? '' : normalizedPath
  }`
}

export function getOrganizationProductionUrl(slug: string, path = '/'): string {
  const normalizedSlug = slug.trim().toLowerCase()
  const normalizedPath = normalizePath(path)

  return `https://${normalizedSlug}.${normalizeBaseDomain(PLATFORM_BASE_DOMAIN)}${
    normalizedPath === '/' ? '' : normalizedPath
  }`
}

export function getPlatformAdminUrl(path = '/', options: UrlOptions = {}): string {
  const normalizedPath = normalizePath(path)
  const location = getBrowserLocation()
  const hostname = options.hostname ?? location?.hostname ?? ''
  const origin = options.origin ?? location?.origin
  const baseDomain = options.baseDomain ?? PLATFORM_BASE_DOMAIN
  const host = parseAppHostname(hostname, baseDomain)

  if (host.mode === 'legacy' && origin) {
    const legacyPath = normalizedPath === '/' ? '/platform' : `/platform${normalizedPath}`
    return new URL(legacyPath, origin).toString()
  }

  return `https://admin.${normalizeBaseDomain(baseDomain)}${
    normalizedPath === '/' ? '' : normalizedPath
  }`
}
