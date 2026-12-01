/*
 * Service worker Freedom Platform.
 * - Оболочка приложения (index.html, иконки, манифест) кешируется при установке.
 * - Собранные файлы /assets/* имеют хеш в имени, поэтому отдаются из кеша мгновенно.
 * - Страница: сначала сеть (свежая версия), но если сеть медленная или её нет —
 *   через 3 секунды отдаём сохранённую копию, чтобы приложение открывалось сразу.
 */
const CACHE_NAME = 'freedom-platform-shell-v6'
// Иконки и манифест клуба (рисует страница из логотипа организации) — переживают обновления.
const BRAND_CACHE_NAME = 'freedom-platform-brand'
const BRAND_PATH_PREFIX = '/pwa/org/'
const SHELL_URL = '/index.html'
const APP_SHELL = [
  '/',
  SHELL_URL,
  '/manifest.webmanifest',
  '/pwa/logo-192.png',
  '/pwa/icon-192.png',
  '/pwa/icon-512.png',
  '/pwa/icon-maskable-512.png',
  '/pwa/apple-touch-icon.png',
  '/pwa/favicon-48.png',
]
const STATIC_PATH_PREFIXES = ['/assets/', '/pwa/']
const NAVIGATION_TIMEOUT_MS = 3000

const isStaticSameOriginRequest = (request) => {
  const url = new URL(request.url)

  if (url.origin !== self.location.origin) return false
  if (url.pathname === '/manifest.webmanifest') return true

  return STATIC_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
}

self.addEventListener('install', (event) => {
  // Каждый файл отдельно: один отсутствующий файл не должен ломать весь кеш.
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((key) => key !== CACHE_NAME && key !== BRAND_CACHE_NAME).map((key) => caches.delete(key))),
        ),
      self.registration.navigationPreload?.enable().catch(() => undefined),
    ]),
  )
  self.clients.claim()
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

const handleNavigation = (event) => {
  const network = Promise.resolve(event.preloadResponse)
    .then((preloaded) => preloaded ?? fetch(event.request))
    .then((response) => {
      if (response.ok) {
        // Обновляем сохранённую оболочку, чтобы офлайн-запуск открывал свежую версию.
        const copy = response.clone()
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(SHELL_URL, copy)))
      }
      return response
    })

  const cachedShell = () => caches.match(SHELL_URL)

  const timeout = new Promise((resolve) => {
    setTimeout(() => cachedShell().then((cached) => cached && resolve(cached)), NAVIGATION_TIMEOUT_MS)
  })

  return Promise.race([network.catch(() => cachedShell().then((cached) => cached ?? Response.error())), timeout]).then(
    (response) => (response.ok ? response : cachedShell().then((cached) => cached ?? response)),
  )
}

self.addEventListener('fetch', (event) => {
  const request = event.request

  if (request.method !== 'GET') return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event))
    return
  }

  const url = new URL(request.url)
  if (url.origin === self.location.origin && url.pathname.startsWith(BRAND_PATH_PREFIX)) {
    // Файлов клуба нет на сервере: только из кеша, иначе честный 404 (а не index.html).
    event.respondWith(
      caches
        .open(BRAND_CACHE_NAME)
        .then((cache) => cache.match(url.pathname))
        .then((cached) => cached ?? new Response('', { status: 404 })),
    )
    return
  }

  if (!isStaticSameOriginRequest(request)) return

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached

      return fetch(request).then((response) => {
        if (!response.ok || response.type === 'opaque') return response

        const responseClone = response.clone()
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone)))
        return response
      })
    }),
  )
})
