import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { getStoredSystemLanguage, type SystemLanguage } from './translations'

/*
 * Каталоги переводов грузятся отдельными файлами: при запуске — только русский (резервный)
 * и выбранный язык. Остальные подгружаются при переключении языка.
 * Так основной файл приложения не тащит все три языка сразу.
 */
type Catalog = Record<string, string>

const catalogLoaders: Record<SystemLanguage, () => Promise<[{ default: Catalog }, { default: Catalog }]>> = {
  ru: () => Promise.all([import('./locales/ru.json'), import('./locales/manual.ru.json')]),
  az: () => Promise.all([import('./locales/az.json'), import('./locales/manual.az.json')]),
  en: () => Promise.all([import('./locales/en.json'), import('./locales/manual.en.json')]),
}

const pending = new Map<SystemLanguage, Promise<void>>()

void i18n.use(initReactI18next).init({
  resources: {},
  lng: getStoredSystemLanguage(),
  fallbackLng: 'ru',
  supportedLngs: ['ru', 'az', 'en'],
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
})

/** Загружает каталог языка (один раз). */
export function ensureLanguageLoaded(language: SystemLanguage): Promise<void> {
  if (i18n.hasResourceBundle(language, 'translation')) return Promise.resolve()

  let promise = pending.get(language)
  if (!promise) {
    promise = catalogLoaders[language]()
      .then(([main, manual]) => {
        i18n.addResourceBundle(language, 'translation', { ...main.default, ...manual.default }, true, true)
      })
      .finally(() => pending.delete(language))
    pending.set(language, promise)
  }
  return promise
}

/** Перед первым рендером: русский (резервный) + выбранный язык. */
export function loadInitialLanguages() {
  return Promise.all([ensureLanguageLoaded('ru'), ensureLanguageLoaded(getStoredSystemLanguage())]).then(
    () => undefined,
  )
}

export default i18n
