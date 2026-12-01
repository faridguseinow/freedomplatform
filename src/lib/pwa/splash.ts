/**
 * Заставка запуска (#app-splash в index.html).
 *
 * Она видна с первого кадра, пока грузится JS. Пока приложение показывает
 * полноэкранную загрузку (FullPageLoader / скелет первой страницы), заставка
 * удерживается, чтобы не было мелькания «заставка → скелет → страница».
 * Как только держателей не осталось, заставка плавно исчезает и больше не показывается.
 */

const SPLASH_ID = 'app-splash'
const FADE_MS = 280
const MAX_SPLASH_MS = 8000

let holders = 0
let hidden = false
let scheduled = false

function hideNow() {
  if (hidden) return
  hidden = true
  const splash = document.getElementById(SPLASH_ID)
  if (!splash) return
  splash.classList.add('is-hidden')
  window.setTimeout(() => splash.remove(), FADE_MS + 40)
}

function scheduleHide() {
  if (hidden || scheduled) return
  scheduled = true
  // Ждём два кадра: React успевает нарисовать страницу под заставкой.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      scheduled = false
      if (holders === 0) hideNow()
    }),
  )
}

/** Удерживает заставку, пока идёт первичная загрузка. Возвращает функцию отпускания. */
export function holdSplash(): () => void {
  if (hidden) return () => undefined
  holders += 1
  let released = false
  return () => {
    if (released) return
    released = true
    holders = Math.max(0, holders - 1)
    if (holders === 0) scheduleHide()
  }
}

/** Вызывается один раз после первого рендера приложения. */
export function startSplashLifecycle() {
  if (typeof document === 'undefined') return
  scheduleHide()
  // Подстраховка: заставка не должна висеть вечно при медленной сети.
  window.setTimeout(hideNow, MAX_SPLASH_MS)
}
