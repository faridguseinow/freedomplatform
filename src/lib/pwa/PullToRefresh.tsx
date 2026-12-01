import { RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'

const TRIGGER_DISTANCE = 72
const MAX_PULL = 120
const RESISTANCE = 0.5
const INDICATOR_SIZE = 40

function isTouchDevice() {
  return typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0)
}

/** Палец внутри своей прокручиваемой области, которая ещё не у верха, — это её прокрутка, а не обновление. */
function isInsideScrolledArea(target: EventTarget | null) {
  let element = target instanceof Element ? target : null
  while (element && element !== document.body && element !== document.documentElement) {
    if (element.closest('[data-no-pull-refresh]')) return true
    const style = window.getComputedStyle(element)
    const scrollable = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight
    if (scrollable && element.scrollTop > 0) return true
    element = element.parentElement
  }
  return false
}

/**
 * Обновление страницы свайпом вниз — на любой странице, в браузере и в установленном приложении
 * (на iPhone у установленного приложения своего жеста обновления нет вовсе).
 * Нативная «резиновая» прокрутка отключена в global.css, поэтому жест — свой.
 */
export function PullToRefresh() {
  const indicatorRef = useRef<HTMLDivElement>(null)
  const iconRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    if (!isTouchDevice()) return

    let startX = 0
    let startY = 0
    let pull = 0
    let tracking = false
    let decided = false
    let refreshing = false

    const render = (distance: number, animate: boolean) => {
      const indicator = indicatorRef.current
      const icon = iconRef.current
      if (!indicator || !icon) return
      const progress = Math.min(1, distance / TRIGGER_DISTANCE)
      indicator.style.transition = animate ? 'transform 220ms ease, opacity 220ms ease' : 'none'
      indicator.style.transform = `translate(-50%, ${distance - INDICATOR_SIZE - 8}px)`
      indicator.style.opacity = String(Math.min(1, progress * 1.4))
      icon.style.transform = `rotate(${progress * 270}deg)`
      indicator.dataset.ready = progress >= 1 ? 'true' : 'false'
    }

    const reset = () => {
      tracking = false
      decided = false
      pull = 0
      render(0, true)
    }

    const onTouchStart = (event: TouchEvent) => {
      if (refreshing || event.touches.length !== 1) return
      if (window.scrollY > 0 || document.body.style.overflow === 'hidden') return
      if (isInsideScrolledArea(event.target)) return
      const touch = event.touches[0]
      if (!touch) return
      startX = touch.clientX
      startY = touch.clientY
      tracking = true
      decided = false
      pull = 0
    }

    const onTouchMove = (event: TouchEvent) => {
      if (!tracking) return
      const touch = event.touches[0]
      if (!touch) return
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (!decided) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
        // Горизонтальный свайп или движение вверх — не наш жест.
        if (Math.abs(dx) > Math.abs(dy) || dy < 0 || window.scrollY > 0) {
          tracking = false
          return
        }
        decided = true
      }

      pull = Math.min(MAX_PULL, Math.max(0, dy * RESISTANCE))
      render(pull, false)
    }

    const onTouchEnd = () => {
      if (!tracking) return
      tracking = false
      if (pull >= TRIGGER_DISTANCE) {
        refreshing = true
        render(TRIGGER_DISTANCE, true)
        iconRef.current?.classList.add('animate-spin')
        window.setTimeout(() => window.location.reload(), 180)
        return
      }
      reset()
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', reset, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', reset)
    }
  }, [])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-1/2 top-[env(safe-area-inset-top)] z-[90] grid place-items-center rounded-full border border-slate-200 bg-white text-slate-400 shadow-lg data-[ready=true]:text-emerald-700"
      ref={indicatorRef}
      style={{
        width: INDICATOR_SIZE,
        height: INDICATOR_SIZE,
        opacity: 0,
        transform: `translate(-50%, ${-INDICATOR_SIZE - 8}px)`,
      }}
    >
      <RefreshCw className="size-5" ref={iconRef} strokeWidth={2.4} />
    </div>
  )
}
