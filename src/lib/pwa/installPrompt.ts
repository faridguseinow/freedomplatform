/**
 * Установка приложения (PWA).
 *
 * Chrome / Edge / Android присылают событие beforeinstallprompt — сохраняем его как можно раньше
 * (в main.tsx), чтобы показать свою кнопку «Установить». Safari на iPhone/iPad такого события
 * не даёт: там пользователю показываем подсказку «Поделиться → На экран „Домой“».
 */

type InstallOutcome = 'accepted' | 'dismissed'

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: InstallOutcome }>
}

type Listener = () => void

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<Listener>()

const notify = () => listeners.forEach((listener) => listener())

export function captureInstallPrompt() {
  if (typeof window === 'undefined') return

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    notify()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installed = true
    notify()
  })
}

export function subscribeInstallPrompt(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function canPromptInstall() {
  return deferredPrompt !== null
}

export function wasJustInstalled() {
  return installed
}

export async function promptInstall(): Promise<InstallOutcome | 'unavailable'> {
  const event = deferredPrompt
  if (!event) return 'unavailable'
  deferredPrompt = null
  notify()
  await event.prompt()
  const { outcome } = await event.userChoice
  return outcome
}

/** Приложение уже открыто как установленное (а не во вкладке браузера). */
export function isRunningStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** iPhone / iPad в Safari: установка только вручную через «Поделиться». */
export function isIosSafari() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIos =
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/.test(ua)
  return isIos && isSafari
}

/* Пока открыт онбординг (в нём своя кнопка установки), карточку «Установить» не показываем. */
let suppressed = false

export function setInstallPromptSuppressed(value: boolean) {
  if (suppressed === value) return
  suppressed = value
  notify()
}

export function isInstallPromptSuppressed() {
  return suppressed
}
