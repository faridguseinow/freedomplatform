import type { SystemLanguage } from './translations'

/**
 * Тексты онлайн-меню для гостей. Отдельно от общих каталогов: гость открывает меню с телефона
 * по QR-коду и не должен скачивать все переводы приложения.
 */
const ru = {
  menu: 'Меню',
  search: 'Найти в меню',
  clear: 'Очистить поиск',
  combos: 'Сеты',
  other: 'Другое',
  hit: 'Хит',
  perHour: 'час',
  outOfStock: 'Нет в наличии',
  contents: 'Что входит',
  close: 'Закрыть',
  noResults: 'Ничего не нашлось',
  noResultsHint: 'Попробуйте другое слово',
  empty: 'Меню пока пустое',
  notFound: 'Меню недоступно',
  notFoundHint: 'Спросите у сотрудника клуба',
  error: 'Не удалось загрузить меню',
  errorHint: 'Проверьте интернет и попробуйте ещё раз',
  retry: 'Повторить',
  hours: 'ч',
  minutes: 'мин',
  language: 'Язык',
  categories: 'Категории',
}

export type PublicMenuTexts = typeof ru

export const publicMenuTexts: Record<SystemLanguage, PublicMenuTexts> = {
  ru,
  az: {
    menu: 'Menyu',
    search: 'Menyuda axtar',
    clear: 'Axtarışı təmizlə',
    combos: 'Setlər',
    other: 'Digər',
    hit: 'Hit',
    perHour: 'saat',
    outOfStock: 'Hazırda yoxdur',
    contents: 'Tərkibi',
    close: 'Bağla',
    noResults: 'Heç nə tapılmadı',
    noResultsHint: 'Başqa sözlə axtarın',
    empty: 'Menyu hələ boşdur',
    notFound: 'Menyu əlçatan deyil',
    notFoundHint: 'Klub əməkdaşından soruşun',
    error: 'Menyunu yükləmək alınmadı',
    errorHint: 'İnterneti yoxlayıb yenidən cəhd edin',
    retry: 'Yenidən cəhd et',
    hours: 'saat',
    minutes: 'dəq',
    language: 'Dil',
    categories: 'Kateqoriyalar',
  },
  en: {
    menu: 'Menu',
    search: 'Search the menu',
    clear: 'Clear search',
    combos: 'Sets',
    other: 'Other',
    hit: 'Hit',
    perHour: 'hour',
    outOfStock: 'Out of stock',
    contents: "What's inside",
    close: 'Close',
    noResults: 'Nothing found',
    noResultsHint: 'Try another word',
    empty: 'The menu is empty for now',
    notFound: 'Menu unavailable',
    notFoundHint: 'Please ask the club staff',
    error: 'Could not load the menu',
    errorHint: 'Check your connection and try again',
    retry: 'Try again',
    hours: 'h',
    minutes: 'min',
    language: 'Language',
    categories: 'Categories',
  },
}

/** Подпись под QR-кодом на листовке: язык клуба, а не язык администратора. */
export const publicMenuPosterCaption: Record<SystemLanguage, string> = {
  ru: 'Наведите камеру телефона',
  az: 'Telefonun kamerası ilə skan edin',
  en: 'Scan with your phone camera',
}
