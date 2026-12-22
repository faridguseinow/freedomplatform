import { ChevronRight, Package, Search, X } from 'lucide-react'
import React from 'react'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { cn } from '../../../lib/utils/cn'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { formatUnitName } from '../../../lib/i18n/formatUnitName'
import { useAuth } from '../../../hooks/useAuth'
import {
  useEmployeeCombos,
  useEmployeeProducts,
  useEmployeeServices,
  useEmployeeCategories,
} from '../catalog/employeeCatalogApi'
import { formatAzn } from './helpers/format'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { ComboDetailsModal, type ComboComponentView } from './ComboDetailsModal'

type MenuItem = {
  id: string
  name: string
  price: number | null
  type: 'product' | 'service' | 'combo'
  imagePath: string | null
  categoryId: string | null
  sortOrder: number
  stockQuantity?: number | null
  trackStock?: boolean | null
  unitName?: string | null
  availableQuantity?: number | null
  description?: string | null
  components?: ComboComponentView[]
}

type ComboPreviewEntry = Record<string, unknown>

const readPreviewName = (entry: ComboPreviewEntry) => {
  const name =
    entry.name || entry.name_snapshot || entry.product_name || entry.service_name || entry.component_name
  return name ? String(name) : null
}

const readPreviewQuantity = (entry: ComboPreviewEntry) =>
  entry.quantity ?? entry.qty ?? entry.count ?? entry.amount ?? entry.component_quantity ?? null

const toPositiveNumber = (value: unknown) => {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null
}

const readPreviewComponents = (preview: unknown): ComboComponentView[] => {
  try {
    const raw = Array.isArray(preview) ? preview : typeof preview === 'string' ? JSON.parse(preview) : []
    if (!Array.isArray(raw)) return []
    return raw
      .map((entry: ComboPreviewEntry) => {
        const name = readPreviewName(entry)
        if (!name) return null
        const type = entry.type ?? entry.component_type
        return {
          name,
          type: type === 'product' || type === 'service' ? type : null,
          quantity: toPositiveNumber(readPreviewQuantity(entry)),
          includedMinutes: toPositiveNumber(entry.included_minutes),
        }
      })
      .filter((component): component is ComboComponentView => Boolean(component))
  } catch {
    return []
  }
}

const LOW_STOCK_THRESHOLD = 5

type StockState = 'service' | 'none' | 'out' | 'low' | 'ok'

const formatQuantity = (value: number | null | undefined) => {
  if (value === null || value === undefined) return null
  return new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 3 }).format(value)
}

export function EmployeeMenuPage() {
  const { language, t } = useI18n()
  const { currentOrganization } = useAuth()
  const organizationId = currentOrganization?.id ?? null

  const productsQuery = useEmployeeProducts({ organizationId })
  const servicesQuery = useEmployeeServices({ organizationId })
  const combosQuery = useEmployeeCombos({ organizationId })
  const [openComboId, setOpenComboId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [activeCategory, setActiveCategory] = React.useState<string | null>(null)

  const loading = productsQuery.isLoading || servicesQuery.isLoading || combosQuery.isLoading
  const error = productsQuery.error || servicesQuery.error || combosQuery.error

  const products = productsQuery.data ?? []
  const services = servicesQuery.data ?? []
  const combos = combosQuery.data ?? []
  const categoriesQuery = useEmployeeCategories({ organizationId })
  const categories = categoriesQuery.data ?? []

  if (loading) {
    return (
      <div className="grid gap-3 p-1 sm:p-2" aria-label={t("ui.zagruzka_menyu_e34ea2f")}>
        <SkeletonList />
      </div>
    )
  }
  if (error) {
    return (
      <div className="m-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {t("ui.oshibka_zagruzki_menyu_a06d4a0")}
      </div>
    )
  }

  // Build items with category association and image_path
  const items: MenuItem[] = [
    ...products.map((p) => ({
      id: `p-${p.id}`,
      name: p.name,
      price: p.sale_price,
      type: 'product' as const,
      imagePath: p.image_path ?? null,
      categoryId: p.category_id ?? null,
      stockQuantity: p.stock_quantity ?? null,
      trackStock: p.track_stock ?? null,
      unitName: p.unit_name ?? null,
      sortOrder: p.sort_order ?? 0,
    })),
    ...services.map((s) => ({
      id: `s-${s.id}`,
      name: s.name,
      price: s.fixed_price ?? s.hourly_rate ?? null,
      type: 'service' as const,
      imagePath: s.image_path ?? null,
      categoryId: s.category_id ?? null,
      sortOrder: s.sort_order ?? 0,
    })),
    ...combos.map((c) => ({
      id: `c-${c.id}`,
      name: c.name,
      price: c.sale_price,
      type: 'combo' as const,
      imagePath: c.image_path ?? null,
      categoryId: c.category_id ?? null,
      availableQuantity: c.available_quantity ?? null,
      sortOrder: 0,
      description: c.description ?? null,
      components: readPreviewComponents(c.component_preview),
    })),
  ]

  // Group items by category id
  const categoriesMap: Record<string, (typeof categories)[number]> = {}
  categories.forEach((cat) => {
    categoriesMap[cat.id] = cat
  })

  const itemsByCategory: Record<string, MenuItem[]> = {}
  items.forEach((it) => {
    const key = it.categoryId ?? 'uncategorized'
    if (!itemsByCategory[key]) itemsByCategory[key] = []
    itemsByCategory[key].push(it)
  })

  // Sort items inside each category by sortOrder then name
  Object.keys(itemsByCategory).forEach((k) => {
    itemsByCategory[k]!.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name))
  })

  // Ensure there's a combo category: if none of the fetched categories has type 'combo'
  const hasComboCategory = categories.some((c) => String(c.type) === 'combo')
  const comboCategoryKey = hasComboCategory ? null : 'combos'

  // If combos are uncategorized and there's no combo category, group them under virtual 'combos' category
  if (comboCategoryKey && itemsByCategory['uncategorized']) {
    const combosUncat = itemsByCategory['uncategorized'].filter((it) => it.type === 'combo')
    if (combosUncat.length) {
      itemsByCategory[comboCategoryKey] = combosUncat
      // remove combos from uncategorized list
      itemsByCategory['uncategorized'] = itemsByCategory['uncategorized'].filter((it) => it.type !== 'combo')
    }
  }

  // Determine render order of categories: follow categories array, then virtual combos, then uncategorized last
  const orderedCategoryKeys = categories.map((c) => String(c.id))
  if (comboCategoryKey) orderedCategoryKeys.push(comboCategoryKey)
  if (itemsByCategory['uncategorized'] && itemsByCategory['uncategorized'].length) orderedCategoryKeys.push('uncategorized')

  const normalizedSearch = search.trim().toLocaleLowerCase(getCurrentLocale())
  const matchesSearch = (item: MenuItem) =>
    !normalizedSearch || item.name.toLocaleLowerCase(getCurrentLocale()).includes(normalizedSearch)
  const categoryLabel = (catKey: string) => {
    const cat = catKey === 'uncategorized' ? null : categoriesMap[catKey]
    return cat ? cat.name : catKey === 'combos' ? t("ui.kombo_8cb8ded") : t("ui.bez_kategorii_5aaa8a1")
  }
  const nonEmptyCategoryKeys = orderedCategoryKeys.filter((key) => (itemsByCategory[key] ?? []).length > 0)
  const visibleSections = nonEmptyCategoryKeys
    .filter((key) => !activeCategory || key === activeCategory)
    .map((key) => ({ key, list: (itemsByCategory[key] ?? []).filter(matchesSearch) }))
    .filter((section) => section.list.length > 0)
  const visibleCount = visibleSections.reduce((sum, section) => sum + section.list.length, 0)

  const getStock = (it: MenuItem) => {
    if (it.type === 'service') return { state: 'service' as StockState, label: t("ui.usluga_44ee1ac") }
    const value = it.type === 'combo' ? it.availableQuantity : it.stockQuantity
    const quantity = formatQuantity(value)
    if (quantity == null) return { state: 'none' as StockState, label: null }
    const numeric = Number(value)
    if (numeric <= 0) return { state: 'out' as StockState, label: t("ui.net_v_nalichii_44fb78a") }
    const unit = it.unitName ? ` ${formatUnitName(it.unitName, language)}` : ''
    return {
      state: (numeric <= LOW_STOCK_THRESHOLD ? 'low' : 'ok') as StockState,
      label: `${quantity}${unit}`,
    }
  }

  const stockBadgeClassName: Record<StockState, string> = {
    service: 'border-slate-200 bg-slate-50 text-slate-600',
    none: 'border-slate-200 bg-slate-50 text-slate-600',
    ok: 'border-success-200 bg-success-50 text-success-800',
    low: 'border-amber-200 bg-amber-50 text-amber-800',
    out: 'border-red-200 bg-red-50 text-red-700',
  }

  const openCombo = openComboId ? items.find((it) => it.id === openComboId) ?? null : null
  const openComboStock = openCombo ? getStock(openCombo) : null

  return (
    <div className="grid content-start gap-3 p-1 sm:p-2">
      <header className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-slate-950">{t("ui.menyu_dd904be")}</h1>
          <span className="text-sm text-slate-500">{t('menu.itemsCount', { count: visibleCount })}</span>
        </div>
        <label className="relative block">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            aria-label={t('menu.searchPlaceholder')}
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white pl-9 pr-10 text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('menu.searchPlaceholder')}
            type="search"
            value={search}
          />
          {search ? (
            <button
              aria-label={t('menu.clearSearch')}
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-950"
              onClick={() => setSearch('')}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </label>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
          {[null, ...nonEmptyCategoryKeys].map((key) => {
            const isActive = activeCategory === key
            const count = key ? (itemsByCategory[key] ?? []).length : items.length
            return (
              <button
                aria-pressed={isActive}
                className={cn(
                  'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700',
                  isActive
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950',
                )}
                key={key ?? 'all'}
                onClick={(event) => {
                  setActiveCategory(key)
                  event.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
                }}
                type="button"
              >
                {key ? categoryLabel(key) : t('menu.all')}
                <span className={cn('text-xs tabular-nums', isActive ? 'text-white/80' : 'text-slate-400')}>{count}</span>
              </button>
            )
          })}
        </div>
      </header>

      {visibleSections.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
          <Package aria-hidden="true" className="size-6 text-slate-400" />
          {t('menu.noResults')}
        </div>
      ) : null}

      {visibleSections.map(({ key: catKey, list }) => {
        const cat = catKey === 'uncategorized' ? null : categoriesMap[catKey]
        return (
          <section className="grid gap-2" key={catKey}>
            <div className="flex items-center gap-2.5 px-1 pt-1">
              {cat?.image_path ? (
                <CatalogImage alt={cat.name} imagePath={cat.image_path} className="size-8 rounded-md object-contain" />
              ) : null}
              <h2 className="text-base font-semibold text-slate-950">{categoryLabel(catKey)}</h2>
              <span className="rounded-full border border-slate-200 px-2 py-0.5 text-xs tabular-nums text-slate-500">{list.length}</span>
            </div>

            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {list.map((it) => {
                const isCombo = it.type === 'combo'
                const stock = getStock(it)
                const isOut = stock.state === 'out'

                const cardBody = (
                  <>
                    <div className="relative aspect-[4/3] w-full bg-slate-50">
                      <CatalogImage
                        alt={it.name}
                        className="size-full rounded-none border-0 bg-transparent object-contain p-2"
                        imagePath={it.imagePath}
                      />
                      {isCombo ? (
                        <span className="absolute left-2 top-2 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          {t("ui.kombo_8cb8ded")}
                        </span>
                      ) : null}
                    </div>
                    <div className="grid min-w-0 gap-2 p-2.5">
                      <div className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-slate-950" title={it.name}>
                        {it.name}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-lg font-bold leading-none tabular-nums text-emerald-700">{formatAzn(it.price)}</span>
                        {stock.label ? (
                          <span
                            className={cn(
                              'inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums',
                              stockBadgeClassName[stock.state],
                            )}
                            title={stock.state === 'ok' || stock.state === 'low' ? `${t("ui.ostalos_76a8eb1")}: ${stock.label}` : stock.label}
                          >
                            {stock.label}
                          </span>
                        ) : null}
                      </div>

                      {isCombo ? (
                        <span className="flex items-center justify-between gap-1 border-t border-slate-200 pt-2 text-xs font-medium text-emerald-700">
                          {t('ui.pokazat_sostav_c7d645e')}
                          <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      ) : null}
                    </div>
                  </>
                )

                const cardClassName = cn(
                  'grid min-w-0 content-start overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:border-emerald-200',
                  isOut && 'opacity-60',
                )

                return isCombo ? (
                  <li className="min-w-0" key={it.id}>
                    <button
                      aria-haspopup="dialog"
                      className={cn(
                        cardClassName,
                        'group size-full text-left hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 active:translate-y-0',
                      )}
                      onClick={() => setOpenComboId(it.id)}
                      type="button"
                    >
                      {cardBody}
                    </button>
                  </li>
                ) : (
                  <li className={cardClassName} key={it.id}>
                    {cardBody}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}

      {openCombo ? (
        <ComboDetailsModal
          combo={{
            name: openCombo.name,
            price: openCombo.price,
            imagePath: openCombo.imagePath,
            description: openCombo.description ?? null,
            components: openCombo.components ?? [],
            stockLabel: openComboStock?.label ?? null,
            stockClassName: openComboStock ? stockBadgeClassName[openComboStock.state] : null,
          }}
          onClose={() => setOpenComboId(null)}
        />
      ) : null}
    </div>
  )
}

export default EmployeeMenuPage
