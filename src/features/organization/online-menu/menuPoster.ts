import { encode, renderSVG } from 'uqr'

const INK = '#0a0a0a'
/** A6 при 300 точках на дюйм. */
const WIDTH = 1240
const HEIGHT = 1748
const QR_OPTIONS = { border: 0, ecc: 'M' } as const

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = url
  })

export const createQrSvg = (url: string) => renderSVG(url, { border: 4, ecc: 'M' })

/** Листовка на стол: логотип, название клуба, QR-код и адрес текстом. */
export async function createMenuPoster({
  caption,
  logoUrl,
  name,
  url,
}: {
  caption: string
  logoUrl: string | null
  name: string
  url: string
}): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')

  const text = (value: string, y: number, size: number, weight: number, color: string) => {
    let fontSize = size
    const setFont = () => {
      context.font = `${weight} ${fontSize}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif`
    }
    setFont()
    while (context.measureText(value).width > WIDTH - 160 && fontSize > 24) {
      fontSize -= 2
      setFont()
    }
    context.fillStyle = color
    context.fillText(value, WIDTH / 2, y)
  }

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.textAlign = 'center'

  const logo = logoUrl ? await loadImage(logoUrl).catch(() => null) : null
  if (logo) {
    const size = 260
    const scale = Math.max(size / logo.width, size / logo.height)
    context.save()
    context.beginPath()
    context.roundRect((WIDTH - size) / 2, 110, size, size, 56)
    context.clip()
    context.drawImage(
      logo,
      (WIDTH - logo.width * scale) / 2,
      110 + (size - logo.height * scale) / 2,
      logo.width * scale,
      logo.height * scale,
    )
    context.restore()
  }
  text(name, 500, 88, 700, INK)

  const qr = encode(url, QR_OPTIONS)
  // Целый размер модуля: края остаются чёткими и код читается с любого телефона.
  const cell = Math.floor(860 / qr.size)
  const left = Math.round((WIDTH - cell * qr.size) / 2)
  context.fillStyle = INK
  qr.data.forEach((row, y) =>
    row.forEach((isDark, x) => {
      if (isDark) context.fillRect(left + x * cell, 590 + y * cell, cell, cell)
    }),
  )

  text(caption, 1550, 52, 600, INK)
  text(url.replace(/^https?:\/\//, ''), 1630, 40, 500, '#525252')

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Poster export failed'))), 'image/png'),
  )
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
