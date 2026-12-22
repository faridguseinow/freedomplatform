export type PublicMenuItemKind = 'product' | 'service' | 'combo'

export type PublicMenuItem = {
  id: string
  kind: PublicMenuItemKind
  category_id: string | null
  name: string
  description: string | null
  price: number | null
  is_hourly: boolean
  image_path: string | null
  in_stock: boolean
  is_featured: boolean
  components: Array<{ name: string; quantity: number; minutes: number | null }> | null
}

export type PublicMenu = {
  organization: {
    name: string
    slug: string
    logo_path: string | null
    currency_code: string
    tagline: string | null
  }
  categories: Array<{ id: string; name: string }>
  items: PublicMenuItem[]
}

export type PublicMenuSection = { key: string; name: string; items: PublicMenuItem[] }

/** Видна ли позиция без правок администратора. То же правило — в public_menu_visible_items (SQL). */
export const isVisibleByDefault = (kind: PublicMenuItemKind, hasActiveCategory: boolean) =>
  kind === 'combo' || hasActiveCategory

/** «QƏLYAN», «qelyan» и «Qəlyan» при поиске — одно и то же. */
export const normalizeSearch = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0259/g, 'e')
    .replace(/\u0131/g, 'i')
    .trim()

/** Сеты первыми, затем категории в порядке клуба, позиции без категории — в конце. */
export function buildSections(
  menu: PublicMenu,
  search: string,
  labels: { combos: string; other: string },
): PublicMenuSection[] {
  const needle = normalizeSearch(search)
  const matches = (item: PublicMenuItem, sectionName: string) =>
    !needle ||
    [item.name, sectionName, item.description ?? '', ...(item.components ?? []).map((part) => part.name)].some((text) =>
      normalizeSearch(text).includes(needle),
    )

  return [
    { key: 'combos', name: labels.combos, items: menu.items.filter((item) => item.kind === 'combo') },
    ...menu.categories.map((category) => ({
      key: category.id,
      name: category.name,
      items: menu.items.filter((item) => item.kind !== 'combo' && item.category_id === category.id),
    })),
    {
      key: 'other',
      name: labels.other,
      items: menu.items.filter((item) => item.kind !== 'combo' && !item.category_id),
    },
  ]
    .map((section) => ({ ...section, items: section.items.filter((item) => matches(item, section.name)) }))
    .filter((section) => section.items.length > 0)
}

/** 2 → «2», 1.7 → «1,70»: копейки пишем только когда они есть. */
export function formatMenuPrice(price: number, language: string) {
  const text = Number.isInteger(price) ? String(price) : price.toFixed(2)
  return language === 'en' ? text : text.replace('.', ',')
}

/** Услуга с временем: 2 × 60 минут → «2 ч»; остальное — количество «×2». */
export function formatComponentAmount(
  component: { quantity: number; minutes: number | null },
  units: { hours: string; minutes: string },
) {
  if (!component.minutes) return `×${component.quantity}`
  const total = component.minutes * component.quantity
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  return [hours ? `${hours} ${units.hours}` : '', minutes ? `${minutes} ${units.minutes}` : '']
    .filter(Boolean)
    .join(' ')
}
