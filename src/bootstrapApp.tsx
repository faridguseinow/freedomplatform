import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { loadInitialLanguages } from './lib/i18n/i18n'
import { captureInstallPrompt } from './lib/pwa/installPrompt'
import { startSplashLifecycle } from './lib/pwa/splash'
import { applyTheme, getStoredTheme } from './lib/theme/theme'
import { applyAccent, getStoredAccent } from './lib/theme/accent'

export function bootstrapApp() {
  applyTheme(getStoredTheme())
  applyAccent(getStoredAccent())
  captureInstallPrompt()

  // Сначала каталоги переводов (под заставкой), затем интерфейс — без мелькания непереведённого текста.
  void loadInitialLanguages()
    .catch(() => undefined)
    .then(() => {
      createRoot(document.getElementById('root')!).render(
        <StrictMode>
          <App />
        </StrictMode>,
      )
      startSplashLifecycle()
    })
}
