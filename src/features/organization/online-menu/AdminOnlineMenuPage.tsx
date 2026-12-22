import { Copy, ExternalLink, Loader2, Pencil, Plus, QrCode, Search, Star, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { EmptyState } from '../../../components/common/EmptyState'
import { BackLink } from '../../../components/ui/BackLink'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { formatCurrency } from '../../../lib/money/currency'
import { getPublicMenuProductionUrl, getPublicMenuUrl, getTenantRoutePath } from '../../../lib/routing/appHost'
import type { OrganizationPublicMenuRow, PublicMenuItemRow } from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { USER_ROLES } from '../../../types/roles'
import { isVisibleByDefault, normalizeSearch, type PublicMenuItemKind } from '../../public-menu/publicMenuModel'
import { useCatalogCategories, useProducts, useServices } from '../catalog/catalogApi'
import { useComboAvailability, useCombos } from '../catalog/comboApi'
import { MenuQrModal } from './MenuQrModal'
import {
  useOnlineMenuItems,
  useOnlineMenuMutations,
  useOnlineMenuSettings,
  type MenuItemPatch,
  type MenuItemRef,
} from './onlineMenuApi'

type EditorItem = MenuItemRef & {
  item_kind: PublicMenuItemKind
  categoryId: string | null
  catalogName: string
  description: string | null
  imagePath: string | null
  isFeatured: boolean
  isHourly: boolean
  isOutOfStock: boolean
  isVisible: boolean
  price: number | null
  sortOrder: number
  title: string | null
}

type EditorSection = {
  key: string
  /** Настоящая категория каталога: её можно скрыть и переименовать. */
  category: { id: string; catalogName: string; isVisible: boolean; title: string | null } | null
  name: string
  items: EditorItem[]
}

type EditTarget = MenuItemRef & { catalogName: string; description: string | null; title: string | null }
type VisibilityFilter = 'all' | 'visible' | 'hidden'

const catalogPaths: Record<PublicMenuItemRow['item_kind'], string> = {
  category: '/admin/categories',
  combo: '/admin/combos',
  product: '/admin/products',
  service: '/admin/services',
}

const filterLabels: Record<VisibilityFilter, string> = {
  all: 'onlineMenu.filterAll',
  hidden: 'onlineMenu.filterHidden',
  visible: 'onlineMenu.filterVisible',
}

const overrideKey = (kind: string, id: string) => `${kind}:${id}`

/** Каталог клуба с наложенными правками меню, разложенный по разделам как у гостя. */
function useEditorSections(organizationId: string | null) {
  const { t } = useI18n()
  const productsQuery = useProducts({ organizationId })
  const servicesQuery = useServices({ organizationId })
  const combosQuery = useCombos(organizationId)
  const availabilityQuery = useComboAvailability(organizationId)
  const categoriesQuery = useCatalogCategories({ organizationId })
  const overridesQuery = useOnlineMenuItems(organizationId)
  const queries = [productsQuery, servicesQuery, combosQuery, availabilityQuery, categoriesQuery, overridesQuery]

  const products = productsQuery.data
  const services = servicesQuery.data
  const combos = combosQuery.data
  const availability = availabilityQuery.data
  const categories = categoriesQuery.data
  const overrides = overridesQuery.data

  const sections = useMemo<EditorSection[]>(() => {
    const overrideMap = new Map((overrides ?? []).map((row) => [overrideKey(row.item_kind, row.item_id), row]))
    const activeCategories = (categories ?? [])
      .filter((category) => category.status === 'active')
      .sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name))
    const activeCategoryIds = new Set(activeCategories.map((category) => category.id))

    // is_available здесь не подходит: для владельца платформы (не участника клуба) он всегда false.
    const incompleteComboIds = new Set(
      (availability ?? [])
        .filter((row) => Array.isArray(row.missing_components) && row.missing_components.length > 0)
        .map((row) => row.combo_id),
    )

    const toItem = (
      kind: PublicMenuItemKind,
      row: { id: string; name: string; image_path: string | null; sort_order: number; category_id: string | null },
      rest: Pick<EditorItem, 'isHourly' | 'isOutOfStock' | 'price'>,
    ): EditorItem => {
      const override = overrideMap.get(overrideKey(kind, row.id))
      const categoryId = kind !== 'combo' && row.category_id && activeCategoryIds.has(row.category_id) ? row.category_id : null
      return {
        ...rest,
        catalogName: row.name,
        categoryId,
        description: override?.description ?? null,
        imagePath: row.image_path,
        isFeatured: override?.is_featured ?? false,
        isVisible: override?.is_visible ?? isVisibleByDefault(kind, Boolean(categoryId)),
        item_id: row.id,
        item_kind: kind,
        sortOrder: row.sort_order,
        title: override?.title ?? null,
      }
    }

    const items = [
      ...(combos ?? [])
        .filter((combo) => combo.status === 'active')
        .map((combo) =>
          toItem('combo', combo, {
            isHourly: false,
            isOutOfStock: incompleteComboIds.has(combo.id),
            price: combo.sale_price,
          }),
        ),
      ...(products ?? [])
        .filter((product) => product.status === 'active')
        .map((product) =>
          toItem('product', product, {
            isHourly: false,
            isOutOfStock: product.track_stock && Number(product.stock_quantity) <= 0,
            price: product.sale_price,
          }),
        ),
      ...(services ?? [])
        .filter((service) => service.status === 'active')
        .map((service) =>
          toItem('service', service, {
            isHourly: service.pricing_type === 'hourly',
            isOutOfStock: false,
            price: service.pricing_type === 'hourly' ? service.hourly_rate : service.fixed_price,
          }),
        ),
    ].sort((left, right) => left.sortOrder - right.sortOrder || left.catalogName.localeCompare(right.catalogName))

    return [
      { category: null, items: items.filter((item) => item.item_kind === 'combo'), key: 'combos', name: t('ui.kombo_8cb8ded') },
      ...activeCategories.map((category) => {
        const override = overrideMap.get(overrideKey('category', category.id))
        return {
          category: {
            catalogName: category.name,
            id: category.id,
            isVisible: override?.is_visible ?? true,
            title: override?.title ?? null,
          },
          items: items.filter((item) => item.categoryId === category.id),
          key: category.id,
          name: override?.title ?? category.name,
        }
      }),
      {
        category: null,
        items: items.filter((item) => item.item_kind !== 'combo' && !item.categoryId),
        key: 'other',
        name: t('onlineMenu.noCategory'),
      },
    ].filter((section) => section.items.length > 0)
  }, [availability, categories, combos, overrides, products, services, t])

  return {
    error: queries.find((query) => query.error)?.error ?? null,
    isLoading: queries.some((query) => query.isLoading),
    sections,
  }
}

const isShownToGuests = (section: EditorSection, item: EditorItem) =>
  item.isVisible && (section.category?.isVisible ?? true)

export function AdminOnlineMenuPage() {
  const { currentOrganization, organizationId, role } = useAuth()
  const { t } = useI18n()
  const settingsQuery = useOnlineMenuSettings(organizationId)
  const mutations = useOnlineMenuMutations(organizationId)
  const [isQrOpen, setIsQrOpen] = useState(false)
  const isPlatformOwner = role === USER_ROLES.platformOwner
  const settings = settingsQuery.data
  const isEnabled = Boolean(settings?.is_enabled)
  const mutationError =
    mutations.saveItem.error ?? mutations.saveSettings.error ?? mutations.setEnabled.error ?? settingsQuery.error

  return (
    <section className="grid gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BackLink mobileOnly to="/admin" />
            <h2 className="min-w-0 text-2xl font-semibold text-slate-950 sm:text-3xl">{t('onlineMenu.nav')}</h2>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">{t('onlineMenu.subtitle')}</p>
        </div>
        {isEnabled && currentOrganization ? (
          <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
            <Button onClick={() => setIsQrOpen(true)} type="button" variant="secondary">
              <QrCode aria-hidden="true" className="size-4" />
              {t('onlineMenu.qr')}
            </Button>
            <a
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
              href={getPublicMenuUrl(currentOrganization.slug)}
              rel="noreferrer"
              target="_blank"
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              {t('onlineMenu.open')}
            </a>
          </div>
        ) : null}
      </header>

      {mutationError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {mutationError.message}
        </div>
      ) : null}

      {settingsQuery.isLoading ? <SkeletonList /> : null}

      {settingsQuery.isSuccess && !isEnabled ? (
        <>
          <EmptyState
            description={t('onlineMenu.notConnectedHint')}
            icon={QrCode}
            title={t('onlineMenu.notConnected')}
          />
          {isPlatformOwner ? (
            <Button
              className="justify-self-center"
              disabled={mutations.setEnabled.isPending}
              onClick={() => mutations.setEnabled.mutate(true)}
              type="button"
            >
              {t('onlineMenu.connect')}
            </Button>
          ) : null}
        </>
      ) : null}

      {isEnabled && settings && currentOrganization ? (
        <>
          <MenuSettingsCard
            isSaving={mutations.saveSettings.isPending}
            key={settings.tagline ?? ''}
            onSave={(input) => mutations.saveSettings.mutate(input)}
            settings={settings}
            slug={currentOrganization.slug}
          />
          <MenuItemsEditor
            onSave={(item, patch) => mutations.saveItem.mutate({ item, patch })}
            organizationId={organizationId}
            slug={currentOrganization.slug}
          />
          {isPlatformOwner ? (
            <Button
              className="justify-self-start"
              disabled={mutations.setEnabled.isPending}
              onClick={() => {
                if (window.confirm(t('onlineMenu.disconnectConfirm'))) mutations.setEnabled.mutate(false)
              }}
              type="button"
              variant="danger"
            >
              {t('onlineMenu.disconnect')}
            </Button>
          ) : null}
        </>
      ) : null}

      {isQrOpen && currentOrganization ? (
        <MenuQrModal onClose={() => setIsQrOpen(false)} organization={currentOrganization} />
      ) : null}
    </section>
  )
}

function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <button
      aria-checked={checked}
      aria-label={label}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:opacity-50',
        checked ? 'bg-emerald-700' : 'bg-slate-300',
      )}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      role="switch"
      title={label}
      type="button"
    >
      <span className={cn('absolute left-1 top-1 size-5 rounded-full bg-[#fff] shadow-sm transition-transform', checked && 'translate-x-5')} />
    </button>
  )
}

function MenuSettingsCard({
  isSaving,
  onSave,
  settings,
  slug,
}: {
  isSaving: boolean
  onSave: (input: { published: boolean; tagline: string | null }) => void
  settings: OrganizationPublicMenuRow
  slug: string
}) {
  const { t } = useI18n()
  const [tagline, setTagline] = useState(settings.tagline ?? '')
  const [isCopied, setIsCopied] = useState(false)
  const menuUrl = getPublicMenuProductionUrl(slug)
  const statusLabel = t(settings.is_published ? 'onlineMenu.published' : 'onlineMenu.unpublished')

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(menuUrl)
      setIsCopied(true)
      window.setTimeout(() => setIsCopied(false), 2000)
    } catch {
      setIsCopied(false)
    }
  }

  return (
    <div className="grid gap-4 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4 lg:grid-cols-2 lg:items-end">
      <div className="grid gap-3">
        <div className="flex items-center gap-3">
          <Switch
            checked={settings.is_published}
            disabled={isSaving}
            label={statusLabel}
            onChange={(published) => onSave({ published, tagline: settings.tagline })}
          />
          <span className="font-semibold text-slate-950">{statusLabel}</span>
        </div>
        <button
          className="flex min-h-10 min-w-0 items-center gap-2 justify-self-start rounded-md text-left text-sm text-slate-600 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          onClick={() => void copyLink()}
          title={t('onlineMenu.copy')}
          type="button"
        >
          <Copy aria-hidden="true" className="size-4 shrink-0" />
          <span aria-live="polite" className="min-w-0 break-all">
            {isCopied ? t('onlineMenu.copied') : menuUrl.replace('https://', '')}
          </span>
        </button>
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          onSave({ published: settings.is_published, tagline: tagline.trim() || null })
        }}
      >
        <div className="min-w-0 flex-1">
          <Input
            id="online_menu_tagline"
            label={t('onlineMenu.tagline')}
            maxLength={160}
            onChange={(event) => setTagline(event.target.value)}
            placeholder={t('onlineMenu.taglinePlaceholder')}
            value={tagline}
          />
        </div>
        <Button className="min-h-11" disabled={isSaving || tagline.trim() === (settings.tagline ?? '')} type="submit" variant="secondary">
          {isSaving ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
          {t('onlineMenu.save')}
        </Button>
      </form>
    </div>
  )
}

function MenuItemsEditor({
  onSave,
  organizationId,
  slug,
}: {
  onSave: (item: MenuItemRef, patch: MenuItemPatch) => void
  organizationId: string | null
  slug: string
}) {
  const { t } = useI18n()
  const { error, isLoading, sections } = useEditorSections(organizationId)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<VisibilityFilter>('all')
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null)
  const [isAddOpen, setIsAddOpen] = useState(false)

  const total = sections.reduce((sum, section) => sum + section.items.length, 0)
  const visible = sections.reduce(
    (sum, section) => sum + section.items.filter((item) => isShownToGuests(section, item)).length,
    0,
  )
  const needle = normalizeSearch(search)
  const shownSections = sections
    .map((section) => ({
      ...section,
      shownItems: section.items.filter((item) => {
        if (filter !== 'all' && isShownToGuests(section, item) !== (filter === 'visible')) return false
        return !needle || [item.catalogName, item.title ?? '', section.name].some((text) => normalizeSearch(text).includes(needle))
      }),
    }))
    .filter((section) => section.shownItems.length > 0)

  if (isLoading) return <SkeletonList />
  if (error) {
    return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error.message}</div>
  }

  return (
    <>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-600">{t('onlineMenu.counts', { total, visible })}</p>
          <Button aria-expanded={isAddOpen} onClick={() => setIsAddOpen((open) => !open)} type="button" variant="secondary">
            <Plus aria-hidden="true" className="size-4" />
            {t('onlineMenu.add')}
          </Button>
        </div>
        {isAddOpen ? (
          <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <p className="text-sm text-slate-600">{t('onlineMenu.addHint')}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ['onlineMenu.addProduct', catalogPaths.product],
                  ['onlineMenu.addService', catalogPaths.service],
                  ['onlineMenu.addCombo', catalogPaths.combo],
                ] as const
              ).map(([label, path]) => (
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                  key={path}
                  to={getTenantRoutePath(path, slug)}
                >
                  {t(label)}
                </Link>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              aria-label={t('onlineMenu.search')}
              className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('onlineMenu.search')}
              type="search"
              value={search}
            />
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-200 bg-white p-1" role="group">
            {(['all', 'visible', 'hidden'] as const).map((value) => (
              <button
                aria-pressed={filter === value}
                className={cn(
                  'min-h-9 rounded px-3 text-sm font-medium text-slate-600 transition-colors',
                  filter === value ? 'bg-emerald-700 text-white' : 'hover:bg-slate-100',
                )}
                key={value}
                onClick={() => setFilter(value)}
                type="button"
              >
                {t(filterLabels[value])}
              </button>
            ))}
          </div>
        </div>
      </div>

      {shownSections.length === 0 ? (
        <EmptyState description={t('onlineMenu.emptyHint')} icon={Search} title={t('onlineMenu.empty')} />
      ) : null}

      {shownSections.map((section) => {
        const { category } = section
        return (
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm" key={section.key}>
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 sm:px-4">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-base font-semibold text-slate-950">{section.name}</h3>
                {section.key === 'other' ? <p className="text-xs text-slate-500">{t('onlineMenu.noCategoryHint')}</p> : null}
                {category && !category.isVisible ? (
                  <p className="text-xs text-slate-500">{t('onlineMenu.categoryHidden')}</p>
                ) : null}
              </div>
              {category ? (
                <>
                  <EditButton
                    label={t('onlineMenu.edit', { name: section.name })}
                    onClick={() =>
                      setEditTarget({
                        catalogName: category.catalogName,
                        description: null,
                        item_id: category.id,
                        item_kind: 'category',
                        title: category.title,
                      })
                    }
                  />
                  <Switch
                    checked={category.isVisible}
                    label={t('onlineMenu.showItem', { name: section.name })}
                    onChange={(is_visible) => onSave({ item_id: category.id, item_kind: 'category' }, { is_visible })}
                  />
                </>
              ) : null}
            </div>
            <ul>
              {section.shownItems.map((item) => {
                const name = item.title ?? item.catalogName
                return (
                  <li className="flex min-w-0 items-center gap-2.5 border-b border-slate-200 px-3 last:border-b-0 py-2.5 sm:gap-3 sm:px-4" key={item.item_id}>
                    <CatalogImage
                      alt=""
                      className={cn('size-12 shrink-0', !isShownToGuests(section, item) && 'opacity-50')}
                      imagePath={item.imagePath}
                    />
                    <div className={cn('min-w-0 flex-1', !isShownToGuests(section, item) && 'opacity-60')}>
                      <p className="line-clamp-2 text-sm font-semibold leading-5 text-slate-950">{name}</p>
                      <p className="flex flex-wrap gap-x-2 text-xs text-slate-500">
                        <span className="font-medium tabular-nums text-slate-700">
                          {formatCurrency(item.price)}
                          {item.isHourly ? ` ${t('onlineMenu.hourly')}` : ''}
                        </span>
                        {item.isOutOfStock ? <span>{t('onlineMenu.outOfStock')}</span> : null}
                      </p>
                      {item.description ? <p className="truncate text-xs text-slate-500">{item.description}</p> : null}
                    </div>
                    <button
                      aria-label={t('onlineMenu.featured', { name })}
                      aria-pressed={item.isFeatured}
                      className="grid size-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                      onClick={() => onSave(item, { is_featured: !item.isFeatured })}
                      title={t('onlineMenu.featured', { name })}
                      type="button"
                    >
                      <Star aria-hidden="true" className={cn('size-4', item.isFeatured && 'fill-amber-400 text-amber-500')} />
                    </button>
                    <EditButton label={t('onlineMenu.edit', { name })} onClick={() => setEditTarget(item)} />
                    <Switch
                      checked={item.isVisible}
                      disabled={category?.isVisible === false}
                      label={t('onlineMenu.showItem', { name })}
                      onChange={(is_visible) => onSave(item, { is_visible })}
                    />
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}

      {editTarget ? (
        <EditMenuItemModal
          onClose={() => setEditTarget(null)}
          onSave={(patch) => {
            onSave(editTarget, patch)
            setEditTarget(null)
          }}
          slug={slug}
          target={editTarget}
        />
      ) : null}
    </>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      className="grid size-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
      onClick={onClick}
      title={label}
      type="button"
    >
      <Pencil aria-hidden="true" className="size-4" />
    </button>
  )
}

function EditMenuItemModal({
  onClose,
  onSave,
  slug,
  target,
}: {
  onClose: () => void
  onSave: (patch: MenuItemPatch) => void
  slug: string
  target: EditTarget
}) {
  const { t } = useI18n()
  const [title, setTitle] = useState(target.title ?? '')
  const [description, setDescription] = useState(target.description ?? '')
  const isCategory = target.item_kind === 'category'

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const nextTitle = title.trim() || null
    onSave(isCategory ? { title: nextTitle } : { description: description.trim() || null, title: nextTitle })
  }

  return (
    <Modal ariaLabel={target.catalogName} onClose={onClose}>
      <form
        className="grid h-full w-full max-w-lg content-start gap-4 overflow-y-auto bg-white p-5 shadow-xl md:h-auto md:rounded-lg md:border md:border-slate-200"
        onSubmit={submit}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-semibold text-slate-950">{target.catalogName}</h3>
          <ModalCloseButton
            aria-label={t('Закрыть')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
          >
            <X aria-hidden="true" className="size-4" />
          </ModalCloseButton>
        </div>
        <div className="grid gap-1.5">
          <Input
            id="online_menu_title"
            label={t('onlineMenu.title')}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={target.catalogName}
            value={title}
          />
          <p className="text-xs text-slate-500">{t('onlineMenu.titleHint', { name: target.catalogName })}</p>
        </div>
        {isCategory ? null : (
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>{t('onlineMenu.description')}</span>
            <textarea
              className="min-h-24 rounded-md border border-slate-200 bg-white px-3 py-2 text-base font-normal text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 sm:text-sm"
              maxLength={400}
              onChange={(event) => setDescription(event.target.value)}
              value={description}
            />
            <span className="text-xs font-normal text-slate-500">{t('onlineMenu.descriptionHint')}</span>
          </label>
        )}
        {isCategory ? null : (
          <Link
            className="justify-self-start text-sm font-medium text-emerald-700 hover:underline"
            to={getTenantRoutePath(catalogPaths[target.item_kind], slug)}
          >
            {t('onlineMenu.catalogLink')}
          </Link>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} type="button" variant="secondary">
            {t('onlineMenu.cancel')}
          </Button>
          <Button type="submit">{t('onlineMenu.save')}</Button>
        </div>
      </form>
    </Modal>
  )
}
