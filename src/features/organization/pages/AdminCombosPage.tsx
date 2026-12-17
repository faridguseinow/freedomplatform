import { HelpLink } from '../../help/components/HelpLink'
import { BackLink } from '../../../components/ui/BackLink'
import { FilterMenu } from '../../../components/ui/FilterMenu'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { zodResolver } from '@hookform/resolvers/zod'
import { Archive, ChartNoAxesColumn, Edit3, Gift, Loader2, Plus, RotateCcw, Save, Search, X } from 'lucide-react'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { useMemo, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { EmptyState } from '../../../components/common/EmptyState'
import { Button } from '../../../components/ui/Button'
import { ImageFileInput } from '../../../components/ui/ImageFileInput'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import type { ComboRow, ComboStatus } from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { useCatalogCategories, useProducts, useServices } from '../catalog/catalogApi'
import {
  comboStatusLabel,
  type ComboComponentInput,
  type ComboInput,
  useComboAvailability,
  useComboComponents,
  useComboMutations,
  useComboUsage,
  useCombos,
} from '../catalog/comboApi'
import { ComboUsageStats } from '../components/ComboUsageStats'
import { uploadCatalogImage } from '../catalog/imageUpload'
import { SkeletonList } from '../../../components/ui/Skeleton'

const comboSchema = z.object({
  category_id: z.string().uuid().optional().or(z.literal('')),
  name: z.string().trim().min(2, 'Введите название.'),
  description: z.string().trim().optional(),
  sale_price: z.number().min(0, 'Цена не может быть отрицательной.'),
  sort_order: z.number().int().min(0, 'Порядок не может быть отрицательным.'),
  status: z.enum(['active', 'inactive', 'archived']),
  image: z.instanceof(FileList).optional(),
  components: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        component_type: z.enum(['product', 'service']),
        product_id: z.string().uuid().optional().or(z.literal('')),
        service_id: z.string().uuid().optional().or(z.literal('')),
        quantity: z.number().min(0.001, 'Количество должно быть больше 0.'),
        included_minutes: z.number().int().min(1).optional(),
        is_required: z.boolean(),
        sort_order: z.number().int().min(0),
      }),
    )
    .min(1, 'Добавьте компонент.'),
})

type ComboFormValues = z.infer<typeof comboSchema>
type StatusFilter = ComboStatus | 'all'
type ComboSort = 'manual' | 'popular'

const formatNumber = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2 }).format(value ?? 0)

const formatDay = (value: string) => {
  const date = new Date(value)
  return [date.getDate(), date.getMonth() + 1, date.getFullYear() % 100]
    .map((part) => String(part).padStart(2, '0'))
    .join('.')
}

export function AdminCombosPage() {
  const { organizationId, user } = useAuth()
  const { language, t } = useI18n()
  const combosQuery = useCombos(organizationId)
  const componentsQuery = useComboComponents(organizationId)
  const availabilityQuery = useComboAvailability(organizationId)
  const usageQuery = useComboUsage(organizationId)
  const productsQuery = useProducts({ organizationId })
  const servicesQuery = useServices({ organizationId })
  const categoriesQuery = useCatalogCategories({ organizationId })
  const comboMutations = useComboMutations(organizationId)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [sort, setSort] = useState<ComboSort>('manual')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCombo, setEditingCombo] = useState<ComboRow | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const { control, formState: { errors, isSubmitting }, handleSubmit, register, reset } = useForm<ComboFormValues>({
    resolver: zodResolver(comboSchema),
    defaultValues: {
      category_id: '',
      name: '',
      description: '',
      sale_price: 0,
      sort_order: 0,
      status: 'active',
      components: [{ component_type: 'product', product_id: '', service_id: '', quantity: 1, is_required: true, sort_order: 0 }],
    },
  })

  const { append, fields, remove } = useFieldArray({ control, name: 'components' })
  const watchedComponents = useWatch({ control, name: 'components' })

  const combos = useMemo(() => combosQuery.data ?? [], [combosQuery.data])
  const products = useMemo(
    () => [...(productsQuery.data ?? [])]
      .filter((item) => item.status === 'active')
      .sort((left, right) => left.name.localeCompare(right.name, language, {
        numeric: true,
        sensitivity: 'base',
      })),
    [language, productsQuery.data],
  )
  const services = useMemo(() => (servicesQuery.data ?? []).filter((item) => item.status === 'active'), [servicesQuery.data])
  const comboCategories = useMemo(
    () => (categoriesQuery.data ?? []).filter((item) => item.type === 'product' && item.status !== 'archived'),
    [categoriesQuery.data],
  )
  const components = useMemo(() => componentsQuery.data ?? [], [componentsQuery.data])
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products])
  const serviceById = useMemo(() => new Map(services.map((service) => [service.id, service])), [services])
  const availabilityByCombo = useMemo(
    () => new Map((availabilityQuery.data ?? []).map((item) => [item.combo_id, item])),
    [availabilityQuery.data],
  )
  const visibleCombos = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const filtered = combos.filter((combo) => {
      if (statusFilter !== 'all' && combo.status !== statusFilter) return false
      if (!needle) return true
      return [combo.name, combo.description].filter(Boolean).join(' ').toLowerCase().includes(needle)
    })
    if (sort === 'manual') return filtered
    const total = (combo: ComboRow) => usageQuery.data?.get(combo.id)?.total ?? 0
    return filtered.sort((a, b) => total(b) - total(a))
  }, [combos, search, sort, statusFilter, usageQuery.data])

  const componentSummary = (comboId: string) =>
    components
      .filter((component) => component.combo_id === comboId)
      .map((component) => {
        const product = component.product_id ? productById.get(component.product_id) : null
        const service = component.service_id ? serviceById.get(component.service_id) : null
        return `${product?.name ?? service?.name ?? t('ui.komponent_8879f45')} × ${component.quantity}`
      })
      .join(', ')

  const regularPrice = (comboId: string) =>
    components
      .filter((component) => component.combo_id === comboId)
      .reduce((sum, component) => {
        const product = component.product_id ? productById.get(component.product_id) : null
        const service = component.service_id ? serviceById.get(component.service_id) : null
        const price = product?.sale_price ?? service?.fixed_price ?? service?.hourly_rate ?? 0
        return sum + price * component.quantity
      }, 0)

  const openCreate = () => {
    setEditingCombo(null)
    setFormError(null)
    reset({
      category_id: '',
      name: '',
      description: '',
      sale_price: 0,
      sort_order: 0,
      status: 'active',
      components: [{ component_type: 'product', product_id: '', service_id: '', quantity: 1, is_required: true, sort_order: 0 }],
    })
    setIsModalOpen(true)
  }

  const openEdit = (combo: ComboRow) => {
    setEditingCombo(combo)
    setFormError(null)
    // populate form with existing combo values and its components
    reset({
      category_id: combo.category_id ?? '',
      name: combo.name,
      description: combo.description ?? '',
      sale_price: combo.sale_price,
      sort_order: combo.sort_order,
      status: combo.status,
      components: components
        .filter((c) => c.combo_id === combo.id)
        .map((c) => ({
          id: c.id,
          component_type: c.component_type,
          product_id: c.product_id ?? '',
          service_id: c.service_id ?? '',
          quantity: c.quantity,
          included_minutes: c.included_minutes ?? undefined,
          is_required: c.is_required,
          sort_order: c.sort_order,
        })),
    })
    setIsModalOpen(true)
  }

  const onSubmit = handleSubmit(async (values) => {
    if (!organizationId || !user) {
      setFormError('Организация или пользователь не определены.')
      return
    }

    setFormError(null)

    try {
      const input: ComboInput = {
        organization_id: organizationId,
        category_id: values.category_id || null,
        name: values.name,
        description: values.description || null,
        image_path: editingCombo?.image_path ?? null,
        sale_price: values.sale_price,
        selection_mode: 'fixed',
        sort_order: values.sort_order,
        status: values.status,
        created_by: editingCombo?.created_by ?? user.id,
      }
      const saved = await comboMutations.upsertCombo.mutateAsync({ id: editingCombo?.id, input })
      const file = values.image?.item(0)
      if (file) {
        const imagePath = await uploadCatalogImage({ file, itemId: saved.id, kind: 'combos', organizationId })
        await comboMutations.upsertCombo.mutateAsync({ id: saved.id, input: { ...input, image_path: imagePath } })
      }

      const existingComponentIds = editingCombo
        ? components.filter((component) => component.combo_id === editingCombo.id).map((component) => component.id)
        : []
      const nextComponents: (ComboComponentInput & { id?: string })[] = values.components.map((component) => {
        const selectedService = services.find((service) => service.id === component.service_id)

        return {
          ...(component.id ? { id: component.id } : {}),
          organization_id: organizationId,
          combo_id: saved.id,
          component_type: component.component_type,
          product_id: component.component_type === 'product' ? component.product_id || null : null,
          service_id: component.component_type === 'service' ? component.service_id || null : null,
          quantity: component.quantity,
          included_minutes:
            component.component_type === 'service' && selectedService?.pricing_type === 'hourly' ? 60 : null,
          is_required: component.is_required,
          sort_order: component.sort_order,
        }
      })
      await comboMutations.saveComponents.mutateAsync({
        comboId: saved.id,
        components: nextComponents,
        existingIds: existingComponentIds,
      })

      setIsModalOpen(false)
      setEditingCombo(null)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось сохранить комбо.')
    }
  })

  return (
    <section className="grid gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BackLink mobileOnly to="/admin/settings" />
            <h2 className="min-w-0 text-2xl font-semibold text-slate-950 sm:text-3xl">Комбо<HelpLink section="catalog" /></h2>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
            Наборы из товаров и услуг с автоматической проверкой складской доступности.
          </p>
        </div>
        <Button onClick={openCreate} type="button"><Plus className="size-4" />Создать комбо</Button>
      </header>

      {usageQuery.data ? <ComboUsageStats combos={combos} usage={usageQuery.data} /> : null}
      {usageQuery.isError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{usageQuery.error.message}</p>
      ) : null}

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Поиск</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Поиск"
            type="search"
            value={search}
          />
        </label>
        <FilterMenu
          groups={[{
            key: 'status',
            label: 'Статус',
            defaultValue: 'active',
            value: statusFilter,
            options: (['all', 'active', 'inactive', 'archived'] as const).map((item) => ({
              value: item,
              label: item === 'all' ? 'Все' : comboStatusLabel[item],
            })),
          }, {
            key: 'sort',
            label: t('finance.filter.sort'),
            defaultValue: 'manual',
            value: sort,
            options: [
              { value: 'manual', label: t('combo.sortManual') },
              { value: 'popular', label: t('combo.sortPopular') },
            ],
          }]}
          onApply={(values) => {
            setStatusFilter((values.status ?? 'active') as StatusFilter)
            setSort((values.sort ?? 'manual') as ComboSort)
          }}
        />
      </div>

      {combosQuery.isLoading ? <SkeletonList rows={4} /> : null}
      {!combosQuery.isLoading && !visibleCombos.length ? <EmptyState description="Создайте первое fixed-комбо из товаров и услуг." icon={Gift} title="Комбо пока нет" /> : null}

      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-1">
        {visibleCombos.map((combo) => {
          const availability = availabilityByCombo.get(combo.id)
          const usage = usageQuery.data?.get(combo.id)
          const basePrice = regularPrice(combo.id)
          const discount = Math.max(0, basePrice - combo.sale_price)
          return (
            <article
              className={cn(
                'flex min-w-0 items-start gap-3 rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm sm:items-center sm:p-3',
                combo.status !== 'active' && 'opacity-75',
              )}
              key={combo.id}
            >
              <CatalogImage alt={combo.name} imagePath={combo.image_path} className="size-14 shrink-0 sm:size-16" />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[15px] font-semibold text-slate-950">{combo.name}</h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold tabular-nums text-emerald-800">{formatNumber(combo.sale_price)} {getCurrencySymbol()}</span>
                  {discount > 0 ? (
                    <>
                      <span className="text-xs tabular-nums text-slate-400 line-through">{formatNumber(basePrice)} {getCurrencySymbol()}</span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        −{basePrice > 0 ? Math.round((discount / basePrice) * 100) : 0}%
                      </span>
                    </>
                  ) : null}
                  <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', combo.status === 'active' ? 'bg-success-50 text-success-800' : combo.status === 'inactive' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600')}>{comboStatusLabel[combo.status]}</span>
                  <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', availability?.is_available ? 'bg-slate-100 text-slate-600' : 'bg-red-50 text-red-700')}>
                    {availability?.is_available ? t('combo.available', { count: availability.available_quantity ?? '∞' }) : t('ui.net_v_nalichii_44fb78a')}
                  </span>
                </div>
                {usageQuery.data ? (
                  <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-slate-600">
                    <ChartNoAxesColumn aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    {usage ? (
                      <span className="flex flex-wrap gap-x-2">
                        <span className="whitespace-nowrap font-semibold text-slate-950">{t('combo.usageCount', { count: usage.total })}</span>
                        <span className="whitespace-nowrap">{t('combo.usageCountRecent', { count: usage.recent })}</span>
                        <span className="whitespace-nowrap">{t('combo.usageLast', { date: formatDay(usage.lastUsedAt) })}</span>
                      </span>
                    ) : <span>{t('combo.usageNever')}</span>}
                  </p>
                ) : null}
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{componentSummary(combo.id) || 'Состав не заполнен.'}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  aria-label="Редактировать"
                  className="inline-flex size-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950"
                  onClick={() => openEdit(combo)}
                  title="Редактировать"
                  type="button"
                >
                  <Edit3 aria-hidden="true" className="size-4" />
                </button>
                <button
                  aria-label={combo.status === 'archived' ? 'Восстановить' : 'Архивировать'}
                  className={cn(
                    'inline-flex size-9 items-center justify-center rounded-md transition-colors disabled:opacity-50',
                    combo.status === 'archived' ? 'text-slate-600 hover:bg-slate-100' : 'text-red-700 hover:bg-red-50',
                  )}
                  disabled={comboMutations.setStatus.isPending}
                  onClick={() => comboMutations.setStatus.mutate({ id: combo.id, status: combo.status === 'archived' ? 'active' : 'archived' })}
                  title={combo.status === 'archived' ? 'Восстановить' : 'Архивировать'}
                  type="button"
                >
                  {combo.status === 'archived' ? <RotateCcw aria-hidden="true" className="size-4" /> : <Archive aria-hidden="true" className="size-4" />}
                </button>
              </div>
            </article>
          )
        })}
      </div>

      {isModalOpen ? (
        <Modal onClose={() => setIsModalOpen(false)}>
          <form className="grid max-h-[calc(100svh-3rem)] w-full max-w-3xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl" noValidate onSubmit={onSubmit}>
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-lg font-semibold text-slate-950">Создать комбо</h3><p className="mt-1 text-sm text-slate-600">Режим выбора: fixed. Choice будет добавлен позже.</p></div>
              <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={() => setIsModalOpen(false)} type="button"><X className="size-4" /></ModalCloseButton>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input error={errors.name?.message} id="combo_name" label="Название" {...register('name')} />
              <Input error={errors.sale_price?.message} id="combo_price" label="Цена комбо" min={0} step="0.01" type="number" {...register('sale_price', { valueAsNumber: true })} />
              <label className="grid gap-1.5 text-sm font-medium text-slate-700"><span>Категория</span><select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register('category_id')}><option value="">Без категории</option>{comboCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <Input error={errors.sort_order?.message} id="combo_sort" label="Порядок" min={0} type="number" {...register('sort_order', { valueAsNumber: true })} />
              <label className="grid gap-1.5 text-sm font-medium text-slate-700"><span>Статус</span><select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register('status')}><option value="active">Активно</option><option value="inactive">Выключено</option><option value="archived">Архив</option></select></label>
              <ImageFileInput error={errors.image?.message} id="combo_image" label="Фото" {...register('image')} />
              <label className="grid gap-1.5 text-sm font-medium text-slate-700 sm:col-span-2"><span>Описание</span><textarea className="min-h-20 rounded-md border border-slate-200 px-3 py-2 text-sm" {...register('description')} /></label>
            </div>
            <div className="grid gap-3">
              <h4 className="text-sm font-semibold text-slate-950">Компоненты</h4>
              {fields.map((field, index) => {
                const type = watchedComponents[index]?.component_type
                const selectedService = services.find(
                  (service) => service.id === watchedComponents[index]?.service_id,
                )
                const isHourlyService = type === 'service' && selectedService?.pricing_type === 'hourly'
                return (
                  <div className="grid min-w-0 gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-[7rem_minmax(0,1fr)_5.5rem_auto]" key={field.id}>
                    <label className="grid min-w-0 gap-1.5 text-sm font-medium text-slate-700"><span>Тип</span><select className="min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register(`components.${index}.component_type`)}><option value="product">Товар</option><option value="service">Услуга</option></select></label>
                    {type === 'service' ? <label className="grid min-w-0 gap-1.5 text-sm font-medium text-slate-700"><span>Услуга</span><select className="min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register(`components.${index}.service_id`)}><option value="">Выберите</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label> : <label className="grid min-w-0 gap-1.5 text-sm font-medium text-slate-700"><span>Товар</span><select className="min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register(`components.${index}.product_id`)}><option value="">Выберите</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>}
                    <Input id={`combo_qty_${field.id}`} label={isHourlyService ? t('combo.hours') : 'Кол-во'} min={0.001} step={isHourlyService ? '0.5' : '0.001'} type="number" {...register(`components.${index}.quantity`, { valueAsNumber: true })} />
                    <div className="flex items-end"><Button onClick={() => remove(index)} type="button" variant="danger">Убрать</Button></div>
                    {isHourlyService ? (
                      <p className="text-xs text-emerald-800 sm:col-span-3 sm:col-start-2">
                        {t('combo.includedMinutes', {
                          minutes: formatNumber((watchedComponents[index]?.quantity ?? 0) * 60),
                        })}
                      </p>
                    ) : null}
                  </div>
                )
              })}
              <Button onClick={() => append({ component_type: 'product', product_id: '', service_id: '', quantity: 1, is_required: true, sort_order: fields.length })} type="button" variant="secondary"><Plus className="size-4" />Добавить компонент</Button>
            </div>
            {formError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button onClick={() => setIsModalOpen(false)} type="button" variant="secondary">Отмена</Button><Button disabled={isSubmitting || comboMutations.upsertCombo.isPending} type="submit">{isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Сохранить</Button></div>
          </form>
        </Modal>
      ) : null}
    </section>
  )
}
