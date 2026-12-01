import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { resolveCatalogImageUrl } from '../../features/catalog/catalogImages'
import { getCurrentAppHost, getTenantRoutePath } from '../routing/appHost'
import { applyOrganizationBrand, clearStoredBrand } from './organizationBrand'
import { useBrandOrganization } from './useBrandOrganization'

const themeColor = '#009454'
const freedomIcon = '/pwa/icon-512.png'
const freedomAppleIcon = '/pwa/apple-touch-icon.png'
const freedomFavicon = '/pwa/favicon-48.png'

function upsertMeta(name: string, content: string, attribute: 'name' | 'property' = 'name') {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`)

  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute(attribute, name)
    document.head.append(meta)
  }

  meta.content = content
}

function upsertLink(rel: string, href: string, type?: string) {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)

  if (!link) {
    link = document.createElement('link')
    link.rel = rel
    document.head.append(link)
  }

  link.href = href
  if (type) link.type = type
}

// В приложении клуба — только название клуба (так же подписан значок и окно установленного приложения).
function getDocumentTitle(name: string) {
  return name
}

function applyHeadTags(input: {
  name: string
  description: string
  manifestHref: string
  faviconHref: string
  appleIconHref: string
  imageHref: string
}) {
  document.title = getDocumentTitle(input.name)

  upsertLink('manifest', input.manifestHref, 'application/manifest+json')
  upsertLink('icon', input.faviconHref)
  upsertLink('apple-touch-icon', input.appleIconHref)

  upsertMeta('application-name', input.name)
  upsertMeta('apple-mobile-web-app-title', input.name)
  upsertMeta('apple-mobile-web-app-capable', 'yes')
  upsertMeta('mobile-web-app-capable', 'yes')
  upsertMeta('apple-mobile-web-app-status-bar-style', 'default')
  upsertMeta('theme-color', themeColor)
  upsertMeta('description', input.description)
  upsertMeta('og:title', input.name, 'property')
  upsertMeta('og:description', input.description, 'property')
  upsertMeta('og:image', input.imageHref, 'property')
}

export function PwaManager() {
  const [controllerVersion, setControllerVersion] = useState(0)
  const brandOrganization = useBrandOrganization()

  const organizationLogo = useQuery({
    enabled: Boolean(brandOrganization?.logo_path),
    queryKey: ['pwa-organization-logo', brandOrganization?.logo_path],
    queryFn: () => resolveCatalogImageUrl(brandOrganization?.logo_path),
    staleTime: 50 * 60 * 1000,
  })
  const logoReady = !brandOrganization?.logo_path || organizationLogo.isFetched

  // Когда service worker начинает управлять страницей, переносим манифест клуба в его кеш.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onControllerChange = () => setControllerVersion((value) => value + 1)
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
  }, [])

  useEffect(() => {
    if (!brandOrganization) {
      if (getCurrentAppHost().mode !== 'tenant') clearStoredBrand()
      applyHeadTags({
        name: 'Freedom Platform',
        description: 'Freedom Platform — club management: tables, orders, shifts, cash desk and staff.',
        manifestHref: '/manifest.webmanifest',
        faviconHref: freedomFavicon,
        appleIconHref: freedomAppleIcon,
        imageHref: freedomIcon,
      })
      return
    }

    if (!logoReady) return

    const name = brandOrganization.name || 'Freedom Platform'
    const scope = getTenantRoutePath('/', brandOrganization.slug)
    const description = `${name} — Freedom Platform`
    let cancelled = false
    let revoke = () => undefined as void

    // Название клуба — сразу, иконки — как только будут нарисованы.
    document.title = getDocumentTitle(name)

    void applyOrganizationBrand({
      key: `v2:${brandOrganization.id}:${brandOrganization.logo_path ?? ''}:${name}`,
      name,
      // Целиком: телефон сам аккуратно сократит подпись с многоточием.
      shortName: name,
      description,
      startUrl: scope,
      scope,
      logoUrl: organizationLogo.data ?? null,
      hasLogo: Boolean(brandOrganization.logo_path),
      // Без имени: в профиле нередко записано не имя человека (например, название клуба).
      greetingName: null,
    })
      .then((brand) => {
        if (cancelled) {
          brand.revoke()
          return
        }
        revoke = brand.revoke
        applyHeadTags({
          name,
          description,
          manifestHref: brand.manifestHref,
          faviconHref: brand.faviconHref ?? freedomFavicon,
          appleIconHref: brand.appleIconHref ?? freedomAppleIcon,
          imageHref: brand.appleIconHref ?? freedomIcon,
        })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
      revoke()
    }
  }, [brandOrganization, controllerVersion, logoReady, organizationLogo.data])

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

    // Регистрируем после загрузки страницы, чтобы не отнимать сеть у первого запуска.
    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
          // Установленное приложение может неделями не перезагружаться — проверяем обновления раз в час.
          const interval = window.setInterval(() => void registration.update(), 60 * 60 * 1000)
          window.addEventListener('pagehide', () => window.clearInterval(interval), { once: true })
        })
        .catch(() => undefined)
    }

    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register, { once: true })
  }, [])

  return null
}
