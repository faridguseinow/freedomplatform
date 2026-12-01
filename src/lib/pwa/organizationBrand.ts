/**
 * Фирменный стиль организации для установленного приложения.
 *
 * Когда владелец или сотрудник клуба открывает свою панель, из логотипа клуба рисуются
 * квадратные иконки (обычная, maskable для Android, apple-touch для iPhone/iPad) и
 * собирается манифест с названием клуба. Всё это кладётся в Cache Storage по обычным адресам
 * /pwa/org/*, а service worker отдаёт их как статические файлы — поэтому Chrome/Android
 * устанавливают приложение именно с логотипом и названием клуба.
 *
 * Небольшая копия (логотип для заставки, название, имя для приветствия) хранится в localStorage:
 * index.html показывает её на заставке с первого кадра, ещё до загрузки JS.
 */

export const BRAND_CACHE_NAME = 'freedom-platform-brand'
export const BRAND_STORAGE_KEY = 'freedom-platform:brand'
export const ORG_MANIFEST_URL = '/pwa/org/manifest.webmanifest'
/** Название и иконка для iPhone: service worker вписывает их прямо в HTML (Safari не видит изменений из JS). */
export const ORG_BRAND_JSON_URL = '/pwa/org/brand.json'

const ORG_ICON_URLS = {
  icon192: '/pwa/org/icon-192.png',
  icon512: '/pwa/org/icon-512.png',
  maskable512: '/pwa/org/icon-maskable-512.png',
  apple180: '/pwa/org/apple-touch-icon.png',
} as const

const THEME_COLOR = '#009454'
const BACKGROUND_COLOR = '#ffffff'

export type OrganizationBrandInput = {
  /** Ключ, по которому видно, что логотип/название изменились и иконки надо перерисовать. */
  key: string
  name: string
  shortName: string
  description: string
  startUrl: string
  scope: string
  logoUrl: string | null
  /** У организации есть логотип (даже если ссылка на него сейчас не получена). */
  hasLogo: boolean
  greetingName: string | null
}

type StoredBrand = {
  key: string
  scope: string
  name: string
  splashLogo: string | null
  appleIcon: string | null
  favicon: string | null
  greetingName: string | null
}

export type AppliedBrand = {
  manifestHref: string
  appleIconHref: string | null
  faviconHref: string | null
  revoke: () => void
}

export function readStoredBrand(): StoredBrand | null {
  try {
    const raw = window.localStorage.getItem(BRAND_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as StoredBrand) : null
  } catch {
    return null
  }
}

function writeStoredBrand(brand: StoredBrand) {
  try {
    window.localStorage.setItem(BRAND_STORAGE_KEY, JSON.stringify(brand))
  } catch {
    // Переполнено хранилище — заставка просто останется стандартной.
  }
}

export function clearStoredBrand() {
  try {
    window.localStorage.removeItem(BRAND_STORAGE_KEY)
  } catch {
    // ignore
  }
  if ('caches' in window) void caches.delete(BRAND_CACHE_NAME).catch(() => undefined)
}

async function loadLogo(url: string): Promise<ImageBitmap | HTMLImageElement> {
  // Через fetch + blob: картинка из Supabase Storage не «пачкает» canvas, и его можно сохранить.
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (!response.ok) throw new Error(`logo ${response.status}`)
  const blob = await response.blob()

  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob)
    } catch {
      // SVG и некоторые форматы — через <img>.
    }
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = objectUrl
    await image.decode()
    return image
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
}

/** Цвет краёв логотипа: им заливается фон, чтобы иконка была цельной, без белой рамки. */
function edgeColor(logo: ImageBitmap | HTMLImageElement) {
  const sample = 24
  const canvas = document.createElement('canvas')
  canvas.width = sample
  canvas.height = sample
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return BACKGROUND_COLOR
  context.drawImage(logo, 0, 0, sample, sample)
  const { data } = context.getImageData(0, 0, sample, sample)
  let r = 0
  let g = 0
  let b = 0
  let weight = 0
  for (let y = 0; y < sample; y += 1) {
    for (let x = 0; x < sample; x += 1) {
      if (x !== 0 && y !== 0 && x !== sample - 1 && y !== sample - 1) continue
      const index = (y * sample + x) * 4
      const alpha = (data[index + 3] ?? 255) / 255
      // Прозрачные края считаем белыми.
      r += (data[index] ?? 255) * alpha + 255 * (1 - alpha)
      g += (data[index + 1] ?? 255) * alpha + 255 * (1 - alpha)
      b += (data[index + 2] ?? 255) * alpha + 255 * (1 - alpha)
      weight += 1
    }
  }
  const channel = (value: number) => Math.round(value / weight)
  return `rgb(${channel(r)}, ${channel(g)}, ${channel(b)})`
}

function drawIcon(
  logo: ImageBitmap | HTMLImageElement,
  size: number,
  logoScale: number,
  background: string | null,
) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas unavailable')

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, size, size)
  }

  const sourceWidth = 'naturalWidth' in logo ? logo.naturalWidth : logo.width
  const sourceHeight = 'naturalHeight' in logo ? logo.naturalHeight : logo.height
  const box = size * logoScale
  const ratio = Math.min(box / sourceWidth, box / sourceHeight)
  const width = sourceWidth * ratio
  const height = sourceHeight * ratio
  context.drawImage(logo, (size - width) / 2, (size - height) / 2, width, height)

  return canvas
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), 'image/png'),
  )

function buildManifest(input: OrganizationBrandInput, iconUrls: Record<keyof typeof ORG_ICON_URLS, string>) {
  const absolute = (value: string) => new URL(value, window.location.origin).toString()

  return {
    name: input.name,
    short_name: input.shortName,
    description: input.description,
    id: absolute(input.startUrl),
    start_url: absolute(input.startUrl),
    scope: absolute(input.scope),
    lang: 'ru',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    launch_handler: { client_mode: ['focus-existing', 'auto'] },
    theme_color: THEME_COLOR,
    background_color: BACKGROUND_COLOR,
    categories: ['business', 'productivity', 'finance'],
    icons: [
      { src: absolute(iconUrls.icon192), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: absolute(iconUrls.icon512), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: absolute(iconUrls.maskable512), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}

const isControlledByServiceWorker = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller) && 'caches' in window

async function brandCacheIsComplete() {
  if (!('caches' in window)) return false
  const cache = await caches.open(BRAND_CACHE_NAME)
  const urls = [ORG_MANIFEST_URL, ORG_BRAND_JSON_URL]
  const hits = await Promise.all(urls.map((url) => cache.match(url)))
  return hits.every(Boolean)
}

function blobManifest(input: OrganizationBrandInput, iconUrls: Record<keyof typeof ORG_ICON_URLS, string>) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(buildManifest(input, iconUrls))], { type: 'application/manifest+json' }),
  )
  return { href: url, revoke: () => URL.revokeObjectURL(url) }
}

/**
 * Готовит иконки и манифест организации. Если логотипа нет — используются иконки Freedom,
 * но название приложения всё равно будет названием клуба.
 */
export async function applyOrganizationBrand(input: OrganizationBrandInput): Promise<AppliedBrand> {
  const stored = readStoredBrand()
  const controlled = isControlledByServiceWorker()

  // Логотип у клуба есть, но сейчас недоступен (нет сети, страница входа до авторизации):
  // ничего не перезаписываем — остаются ранее нарисованные иконки клуба, а не Freedom.
  const keepPrevious = async (): Promise<AppliedBrand> => ({
    manifestHref: controlled && stored && (await brandCacheIsComplete()) ? ORG_MANIFEST_URL : '/manifest.webmanifest',
    appleIconHref: stored?.appleIcon ?? null,
    faviconHref: stored?.favicon ?? null,
    revoke: () => undefined,
  })

  // Иконки уже нарисованы для этого логотипа — только обновляем имя для приветствия.
  if (stored?.key === input.key && (!controlled || (await brandCacheIsComplete()))) {
    if (stored.greetingName !== input.greetingName || stored.scope !== input.scope) {
      writeStoredBrand({ ...stored, greetingName: input.greetingName, scope: input.scope })
    }
    if (controlled) {
      return {
        manifestHref: ORG_MANIFEST_URL,
        appleIconHref: stored.appleIcon,
        faviconHref: stored.favicon,
        revoke: () => undefined,
      }
    }
  }

  if (input.hasLogo && !input.logoUrl) return keepPrevious()

  let icons: Record<keyof typeof ORG_ICON_URLS, Blob> | null = null
  let splashLogo: string | null = null
  let appleIcon: string | null = null
  let favicon: string | null = null

  if (input.logoUrl) {
    try {
      const logo = await loadLogo(input.logoUrl)
      // Логотип на всю иконку (углы скругляет сам телефон), фон — цвет краёв логотипа.
      const fill = edgeColor(logo)
      const [icon192, icon512, maskable512, apple180] = await Promise.all([
        toBlob(drawIcon(logo, 192, 1, fill)),
        toBlob(drawIcon(logo, 512, 1, fill)),
        // Android обрезает maskable-иконку кругом/«сквиркой»: логотип чуть меньше, фон того же цвета.
        toBlob(drawIcon(logo, 512, 0.8, fill)),
        toBlob(drawIcon(logo, 180, 1, fill)),
      ])
      icons = { icon192, icon512, maskable512, apple180 }
      // Фон непрозрачный — JPEG в разы легче, заставка читает его мгновенно.
      splashLogo = drawIcon(logo, 176, 1, fill).toDataURL('image/jpeg', 0.92)
      appleIcon = drawIcon(logo, 180, 1, fill).toDataURL('image/jpeg', 0.92)
      favicon = drawIcon(logo, 64, 1, null).toDataURL('image/png')
      if ('close' in logo) logo.close()
    } catch {
      return keepPrevious()
    }
  }

  writeStoredBrand({
    key: input.key,
    scope: input.scope,
    name: input.name,
    splashLogo,
    appleIcon,
    favicon,
    greetingName: input.greetingName,
  })

  // Без логотипа — стандартные иконки Freedom, но с названием клуба.
  const iconUrls = icons
    ? ORG_ICON_URLS
    : {
        icon192: '/pwa/icon-192.png',
        icon512: '/pwa/icon-512.png',
        maskable512: '/pwa/icon-maskable-512.png',
        apple180: '/pwa/apple-touch-icon.png',
      }

  if (controlled) {
    try {
      const cache = await caches.open(BRAND_CACHE_NAME)
      const headers = (type: string) => ({ 'Content-Type': type, 'Cache-Control': 'no-cache' })
      await Promise.all([
        cache.put(
          ORG_BRAND_JSON_URL,
          new Response(
            JSON.stringify({ name: input.name, shortName: input.shortName, scope: input.scope, appleIcon }),
            { headers: headers('application/json') },
          ),
        ),
        cache.put(
          ORG_MANIFEST_URL,
          new Response(JSON.stringify(buildManifest(input, iconUrls)), {
            headers: headers('application/manifest+json'),
          }),
        ),
        ...(Object.keys(ORG_ICON_URLS) as Array<keyof typeof ORG_ICON_URLS>).map((name) =>
          icons
            ? cache.put(ORG_ICON_URLS[name], new Response(icons[name], { headers: headers('image/png') }))
            : cache.delete(ORG_ICON_URLS[name]),
        ),
      ])
      return { manifestHref: ORG_MANIFEST_URL, appleIconHref: appleIcon, faviconHref: favicon, revoke: () => undefined }
    } catch {
      // Cache Storage недоступен — ниже запасной вариант.
    }
  }

  // Запасной вариант (первый заход до активации service worker, режим разработки):
  // манифест из памяти страницы, иконки — data URL.
  const dataIcons = icons
    ? {
        icon192: await blobToDataUrl(icons.icon192),
        icon512: await blobToDataUrl(icons.icon512),
        maskable512: await blobToDataUrl(icons.maskable512),
        apple180: appleIcon ?? '/pwa/apple-touch-icon.png',
      }
    : iconUrls
  const manifest = blobManifest(input, dataIcons)
  return { manifestHref: manifest.href, appleIconHref: appleIcon, faviconHref: favicon, revoke: manifest.revoke }
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
