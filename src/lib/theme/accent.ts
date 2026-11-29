/**
 * Акцентный цвет интерфейса (цвет платформы).
 * Меняет классы `emerald-*` через CSS-переменные (см. styles/global.css, [data-accent]).
 * Смысловой зелёный (оплачено, свободно, прибыль) — классы `success-*`, он не меняется.
 */

export const ACCENT_COLORS = ['emerald', 'amber', 'blue', 'violet'] as const
export type AccentColor = (typeof ACCENT_COLORS)[number]

export const DEFAULT_ACCENT: AccentColor = 'emerald'
export const ACCENT_STORAGE_KEY = 'freedom-platform:accent'
export const ACCENT_CHANGE_EVENT = 'freedom-platform:accent-change'

/** Образец цвета для выбора (средний оттенок) и цвет полосы браузера на телефоне. */
export const ACCENT_SWATCH: Record<AccentColor, { swatch: string; themeColor: string }> = {
  emerald: { swatch: '#047857', themeColor: '#009454' },
  amber: { swatch: '#d97706', themeColor: '#b45309' },
  blue: { swatch: '#2563eb', themeColor: '#1d4ed8' },
  violet: { swatch: '#7c3aed', themeColor: '#6d28d9' },
}

export const isAccentColor = (value: unknown): value is AccentColor =>
  typeof value === 'string' && (ACCENT_COLORS as readonly string[]).includes(value)

export function getStoredAccent(): AccentColor {
  if (typeof window === 'undefined') return DEFAULT_ACCENT
  try {
    const stored = window.localStorage.getItem(ACCENT_STORAGE_KEY)
    return isAccentColor(stored) ? stored : DEFAULT_ACCENT
  } catch {
    return DEFAULT_ACCENT
  }
}

export function applyAccent(accent: AccentColor) {
  if (typeof document === 'undefined') return
  if (accent === DEFAULT_ACCENT) delete document.documentElement.dataset.accent
  else document.documentElement.dataset.accent = accent
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ACCENT_SWATCH[accent].themeColor)
}

/** Применить и запомнить на этом устройстве; оповестить открытые компоненты. */
export function storeAccent(accent: AccentColor) {
  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, accent)
  } catch {
    // Хранилище может быть недоступно (приватный режим) — цвет всё равно применяется.
  }
  applyAccent(accent)
  window.dispatchEvent(new CustomEvent(ACCENT_CHANGE_EVENT, { detail: accent }))
}
