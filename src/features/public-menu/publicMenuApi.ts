import { useCallback, useEffect, useRef, useState } from 'react'
import { publicEnv } from '../../lib/env'
import type { PublicMenu } from './publicMenuModel'

/*
 * Прямые запросы вместо клиента Supabase: гостю не нужны вход, сессии и их код,
 * а страница открывается с мобильного интернета.
 */
const { supabaseAnonKey, supabaseUrl } = publicEnv.env
const headers = { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` }

const REFRESH_MS = 60_000
const SIGNED_URL_TTL_SECONDS = 24 * 60 * 60
/** Ссылку используем полдня: повторный визит берёт фото из кеша браузера и не тратит трафик клуба. */
const SIGNED_URL_REUSE_MS = 12 * 60 * 60 * 1000
const IMAGE_CACHE_KEY = 'freedom-platform:public-menu-images'

type ImageCache = Record<string, { url: string; until: number }>

async function fetchMenu(slug: string): Promise<PublicMenu | null> {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/rpc/get_public_menu?target_slug=${encodeURIComponent(slug)}`,
    { headers },
  )
  if (!response.ok) throw new Error(`Menu request failed: ${response.status}`)
  return (await response.json()) as PublicMenu | null
}

function readImageCache(): ImageCache {
  try {
    const cache = JSON.parse(window.localStorage.getItem(IMAGE_CACHE_KEY) ?? '{}') as ImageCache
    return Object.fromEntries(Object.entries(cache).filter(([, entry]) => entry.until > Date.now()))
  } catch {
    return {}
  }
}

async function resolveImages(menu: PublicMenu): Promise<Record<string, string>> {
  const cache = readImageCache()
  const paths = new Set(
    [menu.organization.logo_path, ...menu.items.map((item) => item.image_path)].filter((path): path is string =>
      Boolean(path),
    ),
  )
  const missing = [...paths].filter((path) => !cache[path])

  if (missing.length) {
    try {
      const response = await fetch(`${supabaseUrl}/storage/v1/object/sign/organization-assets`, {
        body: JSON.stringify({ expiresIn: SIGNED_URL_TTL_SECONDS, paths: missing }),
        headers: { ...headers, 'Content-Type': 'application/json' },
        method: 'POST',
      })
      if (response.ok) {
        const signed = (await response.json()) as Array<{ path: string | null; signedURL: string | null }>
        for (const { path, signedURL } of signed) {
          if (path && signedURL) {
            cache[path] = { url: `${supabaseUrl}/storage/v1${signedURL}`, until: Date.now() + SIGNED_URL_REUSE_MS }
          }
        }
        window.localStorage.setItem(IMAGE_CACHE_KEY, JSON.stringify(cache))
      }
    } catch {
      // Без фото меню остаётся рабочим: названия и цены важнее.
    }
  }

  return Object.fromEntries([...paths].flatMap((path) => (cache[path] ? [[path, cache[path].url]] : [])))
}

export type PublicMenuState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'not-found' }
  | { status: 'ready'; menu: PublicMenu; images: Record<string, string> }

/** Меню обновляется само раз в минуту и при возврате на страницу: правки администратора видны без перезагрузки. */
export function usePublicMenu(slug: string) {
  const [state, setState] = useState<PublicMenuState>({ status: 'loading' })
  const loadedAt = useRef(0)

  const load = useCallback(async () => {
    loadedAt.current = Date.now()
    try {
      const menu = await fetchMenu(slug)
      if (!menu) {
        setState({ status: 'not-found' })
        return
      }
      // Сначала текст и цены, фото догружаются следом.
      setState((current) => ({
        status: 'ready',
        menu,
        images: current.status === 'ready' ? current.images : {},
      }))
      const images = await resolveImages(menu)
      setState((current) => (current.status === 'ready' ? { ...current, images } : current))
    } catch {
      // Обрыв сети при фоновом обновлении не должен убирать уже показанное меню.
      setState((current) => (current.status === 'ready' ? current : { status: 'error' }))
    }
  }, [slug])

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > REFRESH_MS / 4) void load()
    }
    const start = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    void load()
  }, [load])

  return { retry, state }
}
