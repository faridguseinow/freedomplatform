import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react'
import { ThemeContext, type ThemeContextValue, type ThemeMode } from './ThemeContext'
import { applyTheme, getStoredTheme, THEME_STORAGE_KEY } from './theme'
import { ACCENT_CHANGE_EVENT, ACCENT_STORAGE_KEY, type AccentColor, applyAccent, getStoredAccent, storeAccent } from './accent'

export function ThemeProvider({ children }: PropsWithChildren) {
  const [theme, setThemeState] = useState<ThemeMode>(getStoredTheme)
  const [accent, setAccentState] = useState<AccentColor>(getStoredAccent)

  const setAccent = useCallback((nextAccent: AccentColor) => {
    storeAccent(nextAccent)
    setAccentState(nextAccent)
  }, [])

  useEffect(() => {
    const syncAccent = (event?: Event) => {
      if (event instanceof StorageEvent && event.key !== ACCENT_STORAGE_KEY) return
      const nextAccent = getStoredAccent()
      applyAccent(nextAccent)
      setAccentState(nextAccent)
    }
    window.addEventListener('storage', syncAccent)
    window.addEventListener(ACCENT_CHANGE_EVENT, syncAccent)
    return () => {
      window.removeEventListener('storage', syncAccent)
      window.removeEventListener(ACCENT_CHANGE_EVENT, syncAccent)
    }
  }, [])

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    applyTheme(nextTheme)
    setThemeState(nextTheme)
    window.dispatchEvent(new CustomEvent('freedom-platform:theme-change', { detail: nextTheme }))
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [setTheme, theme])

  useEffect(() => {
    applyTheme(theme)

    const syncTheme = () => {
      const nextTheme = getStoredTheme()
      applyTheme(nextTheme)
      setThemeState(nextTheme)
    }

    window.addEventListener('storage', syncTheme)
    window.addEventListener('freedom-platform:theme-change', syncTheme)
    return () => {
      window.removeEventListener('storage', syncTheme)
      window.removeEventListener('freedom-platform:theme-change', syncTheme)
    }
  }, [theme])

  const value = useMemo<ThemeContextValue>(() => ({
    accent,
    setAccent,
    setTheme,
    theme,
    toggleTheme,
  }), [accent, setAccent, setTheme, theme, toggleTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
