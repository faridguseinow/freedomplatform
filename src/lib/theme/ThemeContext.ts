import { createContext, useContext } from 'react'
import type { AccentColor } from './accent'

export type ThemeMode = 'light' | 'dark'

export type ThemeContextValue = {
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  accent: AccentColor
  /** Применяет цвет на этом устройстве (сохранение в аккаунт — отдельно, см. accentApi). */
  setAccent: (accent: AccentColor) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside ThemeProvider.')
  return context
}
