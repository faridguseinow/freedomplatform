import { getPublicMenuSlug } from './lib/routing/appHost'
import './styles/global.css'

// Гость, открывший меню по QR-коду, не скачивает приложение для сотрудников: это отдельные файлы.
const menuSlug = getPublicMenuSlug(window.location.hostname, window.location.pathname)

if (menuSlug) {
  void import('./features/public-menu/bootstrapPublicMenu').then((module) => module.bootstrapPublicMenu(menuSlug))
} else {
  void import('./bootstrapApp').then((module) => module.bootstrapApp())
}
