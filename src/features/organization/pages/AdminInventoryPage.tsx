import { HelpLink } from '../../help/components/HelpLink'
import { BackLink } from '../../../components/ui/BackLink'
import { FilterMenu } from '../../../components/ui/FilterMenu'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { zodResolver } from '@hookform/resolvers/zod'
import { Archive, History, Loader2, Minus, Plus, Save, Search, ShoppingBasket, Trash2, X } from 'lucide-react'
import { cn } from '../../../lib/utils/cn'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { EmptyState } from '../../../components/common/EmptyState'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { formatUnitName } from '../../../lib/i18n/formatUnitName'
import type { StockMovementType } from '../../../lib/supabase/database.types'
import { useProductMutations, useProducts } from '../catalog/catalogApi'
import {
  stockDocumentTypeLabel,
  useInventoryBalances,
  useInventoryMutations,
  useInventoryRecentAdditions,
  useStockDocuments,
} from '../catalog/inventoryApi'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { getRawErrorMessage } from '../../../lib/errors/serverErrors'

const documentSchema = z.object({
  type: z.enum(['purchase', 'write_off', 'adjustment_in', 'adjustment_out']),
  supplier_name: z.string().trim().optional(),
  reference: z.string().trim().optional(),
  comment: z.string().trim().optional(),
  post_now: z.boolean(),
  items: z
    .array(
      z.object({
        product_mode: z.enum(['existing', 'new']),
        product_id: z.string().optional(),
        new_product_name: z.string().trim().optional(),
        quantity: z.number().min(0.001, 'Количество должно быть больше 0.'),
        unit_cost: z.number().min(0, 'Цена не может быть отрицательной.').optional(),
        line_total: z.number().min(0, 'inventory.purchaseLineTotalNonNegative').optional(),
        sale_price: z.number().min(0, 'Цена не может быть отрицательной.'),
        comment: z.string().trim().optional(),
      }),
    )
    .min(1, 'Добавьте хотя бы одну позицию.'),
}).superRefine((value, context) => {
  value.items.forEach((item, index) => {
    if (item.product_mode === 'existing' && !z.string().uuid().safeParse(item.product_id).success) {
      context.addIssue({
        code: 'custom',
        message: 'Выберите товар.',
        path: ['items', index, 'product_id'],
      })
    }
    if (item.product_mode === 'new' && (item.new_product_name?.trim().length ?? 0) < 2) {
      context.addIssue({
        code: 'custom',
        message: 'Введите название нового товара.',
        path: ['items', index, 'new_product_name'],
      })
    }
  })

  const newProductNames = value.items
    .filter((item) => item.product_mode === 'new')
    .map((item) => item.new_product_name?.trim().toLocaleLowerCase() ?? '')
  if (new Set(newProductNames).size !== newProductNames.length) {
    context.addIssue({
      code: 'custom',
      message: 'Один новый товар нельзя добавлять в закупку несколько раз.',
      path: ['items'],
    })
  }

  if (value.type === 'purchase') {
    value.items.forEach((item, index) => {
      if (!item.line_total || item.line_total <= 0) {
        context.addIssue({
          code: 'custom',
          message: 'inventory.purchaseLineTotalRequired',
          path: ['items', index, 'line_total'],
        })
      }
    })
  }
})

type DocumentFormValues = z.infer<typeof documentSchema>
type DocumentMode = 'purchase' | 'other'
type InventorySort = 'recent' | 'name' | 'stock_asc' | 'stock_desc'

const emptyPurchase: DocumentFormValues = {
  type: 'purchase',
  supplier_name: '',
  reference: '',
  comment: '',
  post_now: true,
  items: [{ product_mode: 'existing', product_id: '', new_product_name: '', quantity: 1, unit_cost: 0, line_total: 0, sale_price: 0, comment: '' }],
}

const formatNumber = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 3 }).format(value ?? 0)

const getCurrentPurchaseCost = (product: {
  average_purchase_cost: number
  purchase_price: number | null
}) => product.average_purchase_cost > 0 ? product.average_purchase_cost : product.purchase_price ?? 0

const calculatePurchaseUnitCost = (lineTotal: number, quantity: number) =>
  quantity > 0 && Number.isFinite(lineTotal) && Number.isFinite(quantity)
    ? Number((lineTotal / quantity).toFixed(4))
    : 0

export function AdminInventoryPage() {
  const { currentOrganization, organizationId, user } = useAuth()
  const { language, t } = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const defaultUnitName = t('inventory.unitItem')
  const balancesQuery = useInventoryBalances(organizationId)
  const recentAdditionsQuery = useInventoryRecentAdditions(organizationId)
  const documentsQuery = useStockDocuments(organizationId)
  const productsQuery = useProducts({ organizationId })
  const inventoryMutations = useInventoryMutations(organizationId)
  const productMutations = useProductMutations(organizationId)
  const [search, setSearch] = useState('')
  const lowOnly = searchParams.get('filter') === 'low-stock'
  const [outOnly, setOutOnly] = useState(false)
  const [sortBy, setSortBy] = useState<InventorySort>('recent')
  const [quickAdjustQuantities, setQuickAdjustQuantities] = useState<Record<string, string>>({})
  const [quickAdjustPendingId, setQuickAdjustPendingId] = useState<string | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [documentMode, setDocumentMode] = useState<DocumentMode | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const restoredPurchaseDraftKey = useRef<string | null>(null)
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false)

  const setLowStockFilter = (enabled: boolean) => {
    const nextSearchParams = new URLSearchParams(searchParams)
    if (enabled) nextSearchParams.set('filter', 'low-stock')
    else nextSearchParams.delete('filter')
    setSearchParams(nextSearchParams, { replace: true })
  }

  const {
    control,
    clearErrors,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<DocumentFormValues>({
    resolver: zodResolver(documentSchema),
    defaultValues: emptyPurchase,
  })

  const { append, fields, remove } = useFieldArray({ control, name: 'items' })
  const watchedItems = useWatch({ control, name: 'items' })
  const watchedDocument = useWatch({ control })
  const purchaseDraftKey = organizationId ? `inventory-purchase-draft:${organizationId}` : null

  useEffect(() => {
    if (
      !purchaseDraftKey
      || productsQuery.isLoading
      || !productsQuery.data
      || restoredPurchaseDraftKey.current === purchaseDraftKey
    ) return
    restoredPurchaseDraftKey.current = purchaseDraftKey
    let cancelled = false
    let completed = false

    try {
      const storedDraft = window.localStorage.getItem(purchaseDraftKey)
      if (!storedDraft) return
      const draft = JSON.parse(storedDraft) as DocumentFormValues
      if (draft.type !== 'purchase' || !Array.isArray(draft.items) || draft.items.length === 0) return
      reset(draft)
      queueMicrotask(() => {
        if (!cancelled) {
          completed = true
          setDocumentMode('purchase')
        }
      })
    } catch {
      window.localStorage.removeItem(purchaseDraftKey)
    }
    return () => {
      cancelled = true
      if (!completed && restoredPurchaseDraftKey.current === purchaseDraftKey) {
        restoredPurchaseDraftKey.current = null
      }
    }
  }, [productsQuery.data, productsQuery.isLoading, purchaseDraftKey, reset])

  useEffect(() => {
    if (!purchaseDraftKey || documentMode !== 'purchase') return
    try {
      window.localStorage.setItem(purchaseDraftKey, JSON.stringify(watchedDocument))
    } catch {
      // The open form remains usable even when browser storage is unavailable.
    }
  }, [documentMode, purchaseDraftKey, watchedDocument])

  const products = useMemo(
    () => [...(productsQuery.data ?? [])]
      .filter((product) => product.status !== 'archived')
      .sort((left, right) => left.name.localeCompare(right.name, language, {
        numeric: true,
        sensitivity: 'base',
      })),
    [language, productsQuery.data],
  )
  const stockProducts = useMemo(() => balancesQuery.data ?? [], [balancesQuery.data])
  const recentAdditionByProductId = useMemo(() => {
    const result = new Map<string, { created_at: string; quantity_delta: number }>()
    for (const movement of recentAdditionsQuery.data ?? []) {
      if (!result.has(movement.product_id)) {
        result.set(movement.product_id, {
          created_at: movement.created_at,
          quantity_delta: movement.quantity_delta,
        })
      }
    }
    return result
  }, [recentAdditionsQuery.data])
  const visibleProducts = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const filtered = stockProducts.filter((product) => {
      if (lowOnly && product.stock_quantity > product.minimum_stock_quantity) return false
      if (outOnly && product.stock_quantity > 0) return false
      if (!needle) return true
      return [product.name, product.sku].filter(Boolean).join(' ').toLowerCase().includes(needle)
    })

    return filtered.sort((left, right) => {
      if (sortBy === 'name') return left.name.localeCompare(right.name, getCurrentLocale())
      if (sortBy === 'stock_asc') return left.stock_quantity - right.stock_quantity
      if (sortBy === 'stock_desc') return right.stock_quantity - left.stock_quantity
      const leftDate = recentAdditionByProductId.get(left.id)?.created_at ?? ''
      const rightDate = recentAdditionByProductId.get(right.id)?.created_at ?? ''
      return rightDate.localeCompare(leftDate) || left.name.localeCompare(right.name, getCurrentLocale())
    })
  }, [lowOnly, outOnly, recentAdditionByProductId, search, sortBy, stockProducts])

  const documentTotal = watchedItems.reduce(
    (sum, item) => sum + (documentMode === 'purchase'
      ? item.line_total ?? 0
      : item.quantity * (item.unit_cost ?? 0)),
    0,
  )

  const openDocument = (mode: DocumentMode) => {
    if (mode === 'purchase' && purchaseDraftKey) {
      try {
        const storedDraft = window.localStorage.getItem(purchaseDraftKey)
        if (storedDraft) {
          reset(JSON.parse(storedDraft) as DocumentFormValues)
          setFormError(null)
          setSuccessMessage(null)
          setDocumentMode(mode)
          return
        }
      } catch {
        window.localStorage.removeItem(purchaseDraftKey)
      }
    }

    reset(mode === 'purchase' ? emptyPurchase : {
      ...emptyPurchase,
      type: 'write_off',
      post_now: false,
    })
    setFormError(null)
    setSuccessMessage(null)
    setDocumentMode(mode)
  }

  const closeDocument = () => {
    if (documentMode === 'purchase' && purchaseDraftKey) window.localStorage.removeItem(purchaseDraftKey)
    reset(emptyPurchase)
    setFormError(null)
    setIsDiscardConfirmOpen(false)
    setDocumentMode(null)
  }

  // Nothing entered yet: close at once. Otherwise ask inside the window (browser dialogs
  // can be blocked in the app window, which left the form impossible to close).
  const isPurchaseEmpty = !watchedDocument.supplier_name?.trim()
    && (watchedDocument.items ?? []).every((item) =>
      !item?.product_id && !item?.new_product_name?.trim() && !Number(item?.line_total))
  const discardAndCloseDocument = () => {
    if (documentMode === 'purchase' && !isPurchaseEmpty) {
      setIsDiscardConfirmOpen(true)
      return
    }
    closeDocument()
  }

  const changePurchaseItemMode = (index: number, mode: 'existing' | 'new') => {
    if (watchedItems[index]?.product_mode === mode) return
    clearErrors(`items.${index}`)
    setValue(`items.${index}.product_mode`, mode)
    setValue(`items.${index}.product_id`, '')
    setValue(`items.${index}.new_product_name`, '')
    setValue(`items.${index}.unit_cost`, 0)
    setValue(`items.${index}.line_total`, 0)
    setValue(`items.${index}.sale_price`, 0)
  }

  const quickAdjustStock = async (product: (typeof stockProducts)[number], direction: 'in' | 'out') => {
    if (!organizationId || !user || quickAdjustPendingId) return
    const quantity = Number((quickAdjustQuantities[product.id] ?? '').replace(',', '.'))
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setPageError(t('Введите количество больше нуля.'))
      return
    }

    setPageError(null)
    setSuccessMessage(null)
    setQuickAdjustPendingId(product.id)
    const unitCost = getCurrentPurchaseCost(product)
    const isIncrease = direction === 'in'

    try {
      const document = await inventoryMutations.createDocument.mutateAsync({
        organization_id: organizationId,
        type: isIncrease ? 'adjustment_in' : 'adjustment_out',
        comment: `${isIncrease ? t('Быстрое пополнение') : t('Быстрое уменьшение')}: ${product.name}`,
        total_amount: quantity * unitCost,
        created_by: user.id,
      })
      await inventoryMutations.addItems.mutateAsync([{
        organization_id: organizationId,
        document_id: document.id,
        product_id: product.id,
        quantity,
        unit_cost: unitCost,
        line_total: quantity * unitCost,
        comment: isIncrease ? t('Быстрое пополнение') : t('Быстрое уменьшение'),
      }])
      await inventoryMutations.postDocument.mutateAsync(document.id)
      setQuickAdjustQuantities((current) => ({ ...current, [product.id]: '' }))
      setSortBy('recent')
      setSuccessMessage(t('Остаток товара обновлён.'))
    } catch (error) {
      setPageError(error instanceof Error ? error.message : t('Не удалось обновить остаток товара.'))
    } finally {
      setQuickAdjustPendingId(null)
    }
  }

  const onSubmit = handleSubmit(async (values) => {
    if (!organizationId || !user) {
      setFormError('Организация или пользователь не определены.')
      return
    }

    if (documentMode === 'purchase' && !window.confirm(t('Проверьте данные перед сохранением. После подтверждения закупка изменит остатки и расходы.'))) {
      return
    }

    setFormError(null)

    try {
      const existingNames = new Set(products.map((product) => product.name.trim().toLocaleLowerCase()))
      const duplicateNewProduct = values.items.find(
        (item) => item.product_mode === 'new' && existingNames.has(item.new_product_name?.trim().toLocaleLowerCase() ?? ''),
      )
      if (duplicateNewProduct) {
        setFormError(t('Товар с таким названием уже существует. Выберите его из списка.'))
        return
      }

      const resolvedItems: Array<{ productId: string; quantity: number; unitCost: number | null; lineTotal: number; comment: string | null }> = []
      for (const item of values.items) {
        const lineTotal = values.type === 'purchase'
          ? item.line_total ?? 0
          : item.quantity * (item.unit_cost ?? 0)
        const unitCost = values.type === 'purchase'
          ? calculatePurchaseUnitCost(lineTotal, item.quantity)
          : item.unit_cost ?? null
        let productId = item.product_id ?? ''
        if (item.product_mode === 'new') {
          const product = await productMutations.upsert.mutateAsync({
            id: undefined,
            input: {
              organization_id: organizationId,
              category_id: null,
              sku: null,
              name: item.new_product_name!.trim(),
              description: null,
              characteristics: null,
              image_path: null,
              sale_price: item.sale_price,
              purchase_price: unitCost,
              stock_quantity: 0,
              minimum_stock_quantity: 0,
              average_purchase_cost: 0,
              unit_name: defaultUnitName,
              track_stock: true,
              sort_order: 0,
              status: 'inactive',
              created_by: user.id,
            },
          })
          productId = product.id
        } else {
          const product = products.find((current) => current.id === productId)
          if (product && product.sale_price !== item.sale_price) {
            await productMutations.updateSalePrice.mutateAsync({
              id: productId,
              salePrice: item.sale_price,
            })
          }
        }
        resolvedItems.push({
          productId,
          quantity: item.quantity,
          unitCost,
          lineTotal,
          comment: item.comment || null,
        })
      }

      const document = await inventoryMutations.createDocument.mutateAsync({
        organization_id: organizationId,
        type: values.type,
        supplier_name: values.supplier_name || null,
        reference: values.reference || null,
        comment: values.comment || null,
        total_amount: documentTotal,
        created_by: user.id,
      })

      await inventoryMutations.addItems.mutateAsync(
        resolvedItems.map((item) => ({
          organization_id: organizationId,
          document_id: document.id,
          product_id: item.productId,
          quantity: item.quantity,
          unit_cost: item.unitCost,
          line_total: item.lineTotal,
          comment: item.comment,
        })),
      )

      if (documentMode === 'purchase' || values.post_now) {
        await inventoryMutations.postDocument.mutateAsync(document.id)
      }

      reset()
      if (purchaseDraftKey && documentMode === 'purchase') {
        window.localStorage.removeItem(purchaseDraftKey)
      }
      setDocumentMode(null)
      setSuccessMessage(
        values.type === 'purchase'
          ? t('Базарлык сохранён. Остатки и расходы обновлены.')
          : t('Складской документ сохранён.'),
      )
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось сохранить документ.')
    }
  })

  const getProductDeleteError = (error: unknown) => {
    const message = getRawErrorMessage(error)
    if (message.includes('Product has already been used')) {
      return t("ui.tovar_uzhe_ispolzovalsya_v_zakazah_sklade_ili_kombo__f22fa56")
    }
    if (message.includes('Product stock must be zero')) {
      return t("ui.pered_udaleniem_ostatok_tovara_dolzhen_byt_0_b908662")
    }
    return (error instanceof Error ? error.message : '') || t("ui.ne_udalos_udalit_tovar_f3762ba")
  }

  const deleteProduct = async (product: { id: string; name: string }) => {
    const confirmed = window.confirm(
      `${t("ui.udalit_tovar_navsegda_9797c20")}\n\n${t(
        "ui.udalit_mozhno_tolko_tovar_bez_zakazov_skladskih_doku_bcfe87a",
      )}`,
    )

    if (!confirmed) return

    const reason = window.prompt(t("ui.prichina_udaleniya_tovara_6c2e861"))
    if (reason === null) return

    try {
      await productMutations.deleteUnused.mutateAsync({
        id: product.id,
        reason: reason.trim() || null,
      })
    } catch (error) {
      window.alert(getProductDeleteError(error))
    }
  }

  return (
    <section className="grid gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BackLink mobileOnly to="/admin/settings" />
            <h2 className="min-w-0 text-2xl font-semibold text-slate-950 sm:text-3xl">Склад<HelpLink section="inventory" /></h2>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
            Остатки товаров, складские документы и история движений.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm transition hover:bg-slate-50" to={getTenantRoutePath('/admin/inventory/documents?type=purchase', currentOrganization?.slug)}>
            <History className="size-4" />
            {t('История закупок')}
          </Link>
          <Button onClick={() => openDocument('purchase')} type="button">
            <ShoppingBasket className="size-4" />
            {t('Базарлык')}
          </Button>
        </div>
      </header>

      {successMessage ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {successMessage}
        </div>
      ) : null}
      {pageError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {pageError}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Поиск</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('Название товара')}
            type="search"
            value={search}
          />
        </label>
        <FilterMenu
          groups={[
            {
              key: 'stock',
              label: t('Остаток'),
              defaultValue: 'all',
              value: outOnly ? 'out' : lowOnly ? 'low' : 'all',
              options: [
                { value: 'all', label: t('Все') },
                { value: 'low', label: t('Низкий остаток') },
                { value: 'out', label: t('Нет в наличии') },
              ],
            },
            {
              key: 'sort',
              label: t('Сортировка'),
              defaultValue: 'recent',
              value: sortBy,
              options: [
                { value: 'recent', label: t('Последние пополнения') },
                { value: 'name', label: t('По названию') },
                { value: 'stock_asc', label: t('Сначала меньший остаток') },
                { value: 'stock_desc', label: t('Сначала больший остаток') },
              ],
            },
          ]}
          onApply={(values) => {
            setLowStockFilter(values.stock === 'low')
            setOutOnly(values.stock === 'out')
            setSortBy((values.sort ?? 'recent') as InventorySort)
          }}
        />
      </div>

      {balancesQuery.isLoading ? (
        <SkeletonList rows={8} />
      ) : null}

      {!balancesQuery.isLoading && !visibleProducts.length ? (
        <EmptyState description="Товаров со складским учетом пока нет." icon={Archive} title="Склад пуст" />
      ) : null}

      {visibleProducts.length ? (
        <div className="grid gap-2">
          {visibleProducts.map((product) => {
            const low = product.stock_quantity <= product.minimum_stock_quantity
            const out = product.stock_quantity <= 0
            const recentAddition = recentAdditionByProductId.get(product.id)
            const isQuickAdjusting = quickAdjustPendingId === product.id
            const recentDelta = recentAddition?.quantity_delta ?? 0
            const recentDeltaSign = recentDelta > 0 ? '+' : ''

            return (
              <article
                className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-4"
                key={product.id}
              >
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn('size-2 shrink-0 rounded-full', out ? 'bg-red-500' : low ? 'bg-amber-500' : 'bg-emerald-500')}
                    />
                    <h3 className="truncate text-[15px] font-semibold text-slate-950">{product.name}</h3>
                    <span className={cn('hidden shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium sm:inline', out ? 'bg-red-50 text-red-700' : low ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>
                      {out ? 'Нет в наличии' : low ? 'Низкий остаток' : 'В наличии'}
                    </span>
                  </div>
                  <p className={cn('row-span-2 whitespace-nowrap text-right text-lg font-semibold tabular-nums', out ? 'text-red-700' : low ? 'text-amber-700' : 'text-slate-950')}>
                    {formatNumber(product.stock_quantity)} <span className="text-xs font-medium text-slate-500">{formatUnitName(product.unit_name, language)}</span>
                  </p>
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-4 text-xs text-slate-500">
                    <span className="whitespace-nowrap">{t('Себестоимость')} <span className="font-semibold tabular-nums text-slate-800">{formatNumber(getCurrentPurchaseCost(product))} {getCurrencySymbol()}</span></span>
                    <span aria-hidden="true" className="hidden sm:inline">·</span>
                    <span className="whitespace-nowrap">{t('Цена продажи')} <span className="font-semibold tabular-nums text-slate-800">{formatNumber(product.sale_price)} {getCurrencySymbol()}</span></span>
                    {recentAddition ? (
                      <span className="hidden whitespace-nowrap lg:inline">
                        · {recentDeltaSign}{formatNumber(recentDelta)} · {new Date(recentAddition.created_at).toLocaleString(getCurrentLocale(), { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 md:justify-end">
                  <form
                    className="flex items-center gap-1"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void quickAdjustStock(product, 'in')
                    }}
                  >
                    <button
                      aria-label={t('Убавить')}
                      className="inline-flex size-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                      disabled={Boolean(quickAdjustPendingId)}
                      onClick={() => void quickAdjustStock(product, 'out')}
                      title={t('Убавить')}
                      type="button"
                    >
                      <Minus aria-hidden="true" className="size-4" />
                    </button>
                    <input
                      aria-label={t('Изменить количество')}
                      className="h-9 w-16 rounded-md border border-slate-200 bg-slate-50 px-2 text-center text-sm tabular-nums outline-none focus:border-emerald-700 focus:bg-white focus:ring-2 focus:ring-emerald-700/15"
                      inputMode="decimal"
                      min={1}
                      onChange={(event) => setQuickAdjustQuantities((current) => ({ ...current, [product.id]: event.target.value }))}
                      placeholder="0"
                      step="1"
                      title={t('Изменить количество')}
                      type="number"
                      value={quickAdjustQuantities[product.id] ?? ''}
                    />
                    <button
                      aria-label={t('Добавить')}
                      className="inline-flex size-9 items-center justify-center rounded-md bg-emerald-700 text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
                      disabled={Boolean(quickAdjustPendingId)}
                      title={t('Добавить')}
                      type="submit"
                    >
                      {isQuickAdjusting ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Plus aria-hidden="true" className="size-4" />}
                    </button>
                  </form>
                  <div className="flex items-center gap-1">
                    <Link
                      aria-label={t('История')}
                      className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950"
                      title={t('История')}
                      to={getTenantRoutePath(`/admin/inventory/products/${product.id}`, currentOrganization?.slug)}
                    >
                      <History aria-hidden="true" className="size-4" />
                    </Link>
                    <button
                      aria-label={t('Удалить')}
                      className="inline-flex size-9 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                      disabled={productMutations.deleteUnused.isPending}
                      onClick={() => deleteProduct(product)}
                      title={t('Удалить')}
                      type="button"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : null}

      <section className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-950">Последние документы</h3>
          <Link className="text-sm font-medium text-emerald-800 hover:text-emerald-900" to={getTenantRoutePath('/admin/inventory/documents', currentOrganization?.slug)}>
            Все документы
          </Link>
        </div>
        {(documentsQuery.data ?? []).slice(0, 5).map((document) => (
          <article className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm sm:flex-row sm:items-center sm:justify-between" key={document.id}>
            <div>
              <p className="font-medium text-slate-950">#{document.document_number} · {stockDocumentTypeLabel[document.type]}</p>
              <p className="text-slate-500">{document.status} · {new Date(document.document_date).toLocaleDateString(getCurrentLocale())}</p>
            </div>
            <p className="font-medium text-slate-900">{formatNumber(document.total_amount)} {getCurrencySymbol()}</p>
          </article>
        ))}
      </section>

      {documentMode ? (
        <Modal onClose={discardAndCloseDocument}>
          <form className="flex max-h-[calc(100svh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl md:max-h-[calc(100svh-3rem)]" noValidate onSubmit={onSubmit}>
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-950">
                  {documentMode === 'purchase' ? <ShoppingBasket aria-hidden="true" className="size-5 text-emerald-700" /> : null}
                  {documentMode === 'purchase' ? t('Базарлык — закупка товаров') : 'Складской документ'}
                </h3>
                {documentMode === 'purchase' ? (
                  <p className="mt-0.5 text-xs leading-5 text-slate-500 sm:text-sm">
                    {t('Все позиции добавятся на склад, а итоговая сумма один раз попадёт в расходы.')}
                  </p>
                ) : null}
              </div>
              <button aria-label="Закрыть" className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={discardAndCloseDocument} type="button"><X className="size-4" /></button>
            </div>

            <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
            <div className={cn('grid gap-3', documentMode !== 'purchase' && 'sm:grid-cols-2')}>
              {documentMode === 'purchase' ? (
                <>
                  <input type="hidden" value="purchase" {...register('type')} />
                  <Input id="supplier_name" label={t('Магазин')} placeholder="Bazar Store, Araz…" {...register('supplier_name')} />
                  <input type="hidden" {...register('reference')} />
                  <input type="hidden" {...register('comment')} />
                </>
              ) : (
                <>
                  <label className="grid gap-1.5 text-sm font-medium text-slate-700"><span>Тип</span><select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" {...register('type')}>{(['write_off', 'adjustment_in', 'adjustment_out'] satisfies StockMovementType[]).map((type) => <option key={type} value={type}>{stockDocumentTypeLabel[type]}</option>)}</select></label>
                  <Input id="supplier_name" label="Поставщик" {...register('supplier_name')} />
                  <Input id="reference" label="Reference" {...register('reference')} />
                  <label className="flex min-h-11 items-center gap-2 rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-700"><input type="checkbox" {...register('post_now')} />Провести сразу</label>
                  <label className="grid gap-1.5 text-sm font-medium text-slate-700 sm:col-span-2"><span>Комментарий</span><textarea className="min-h-20 rounded-md border border-slate-200 px-3 py-2 text-sm" {...register('comment')} /></label>
                </>
              )}
              {documentMode === 'purchase' ? (
                <input className="hidden" type="checkbox" {...register('post_now')} />
              ) : null}
            </div>

            <div className="grid gap-2">
              {fields.map((field, index) => {
                const item = watchedItems[index]
                const isNew = item?.product_mode === 'new'
                const productError = errors.items?.[index]?.product_id?.message ?? errors.items?.[index]?.new_product_name?.message
                const lineTotalError = errors.items?.[index]?.line_total?.message
                return (
                  <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3" key={field.id}>
                    <div className="flex min-w-0 items-start gap-2">
                      <span className="mt-2.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">{index + 1}</span>
                      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
                        <div className="grid h-11 min-w-0 grid-cols-2 rounded-md border border-slate-200 bg-white p-0.5 sm:inline-flex" role="group">
                          {(['existing', 'new'] as const).map((mode) => (
                            <button
                              aria-pressed={(item?.product_mode ?? 'existing') === mode}
                              className={cn(
                                'min-w-0 flex-1 truncate whitespace-nowrap rounded px-2 !text-sm font-medium transition-colors sm:px-3',
                                (item?.product_mode ?? 'existing') === mode ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100',
                              )}
                              key={mode}
                              onClick={() => changePurchaseItemMode(index, mode)}
                              type="button"
                            >
                              {mode === 'existing' ? t('inventory.modeExisting') : t('inventory.modeNew')}
                            </button>
                          ))}
                        </div>
                        <input type="hidden" {...register(`items.${index}.product_mode`)} />
                        <div className="grid min-w-0 gap-1">
                          {isNew ? (
                            <input
                              aria-label={t('Название нового товара')}
                              className={cn('min-h-11 w-full min-w-0 rounded-md border bg-white px-3 text-sm text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15', productError ? 'border-red-400' : 'border-slate-200')}
                              placeholder={t('Название нового товара')}
                              title={t('Новый товар сохранится в каталоге выключенным. Продажную цену можно указать позже.')}
                              {...register(`items.${index}.new_product_name`)}
                            />
                          ) : (
                            <select
                              aria-label={t('Выберите товар')}
                              className={cn('min-h-11 w-full min-w-0 rounded-md border bg-white px-3 text-sm text-slate-950', productError ? 'border-red-400' : 'border-slate-200')}
                              {...register(`items.${index}.product_id`, { onChange: (event) => {
                                const product = products.find((entry) => entry.id === event.target.value)
                                const unitCost = product ? getCurrentPurchaseCost(product) : 0
                                const quantity = watchedItems[index]?.quantity ?? 1
                                setValue(`items.${index}.unit_cost`, unitCost, { shouldValidate: true })
                                setValue(`items.${index}.line_total`, Number((quantity * unitCost).toFixed(2)), { shouldValidate: true })
                                setValue(`items.${index}.sale_price`, product?.sale_price ?? 0, { shouldValidate: true })
                              } })}
                            >
                              <option value="">{t('Выберите товар')}</option>
                              {products.filter((entry) => entry.track_stock).map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                            </select>
                          )}
                          {productError ? <p className="text-xs text-red-700">{t(productError)}</p> : null}
                        </div>
                      </div>
                      <button aria-label={t('Убрать позицию')} className="mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => remove(index)} title={t('Убрать позицию')} type="button"><Trash2 className="size-4" /></button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pl-8 sm:grid-cols-4">
                      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
                        <span>Кол-во</span>
                        <input
                          className="min-h-10 w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                          inputMode="decimal"
                          min={0.001}
                          step="0.001"
                          type="number"
                          {...register(`items.${index}.quantity`, { valueAsNumber: true, onChange: (event) => {
                            if (documentMode !== 'purchase') return
                            const quantity = Number(event.target.value)
                            const lineTotal = watchedItems[index]?.line_total ?? 0
                            setValue(`items.${index}.unit_cost`, calculatePurchaseUnitCost(lineTotal, quantity), { shouldValidate: true })
                          } })}
                        />
                      </label>
                      {documentMode === 'purchase' ? (
                        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
                          <span className="truncate">{t('inventory.purchaseLineTotal')}, {getCurrencySymbol()}</span>
                          <input
                            className={cn('min-h-10 w-full min-w-0 rounded-md border bg-white px-3 text-sm font-semibold tabular-nums text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15', lineTotalError ? 'border-red-400' : 'border-slate-200')}
                            inputMode="decimal"
                            min={0.01}
                            placeholder="0"
                            step="0.01"
                            type="number"
                            {...register(`items.${index}.line_total`, { valueAsNumber: true, onChange: (event) => {
                              const lineTotal = Number(event.target.value)
                              const quantity = watchedItems[index]?.quantity ?? 0
                              setValue(`items.${index}.unit_cost`, calculatePurchaseUnitCost(lineTotal, quantity), { shouldValidate: true })
                            } })}
                          />
                        </label>
                      ) : null}
                      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
                        <span className="truncate">{t('inventory.purchaseUnitCost')}</span>
                        <input
                          className={cn('min-h-10 w-full min-w-0 rounded-md border border-slate-200 px-3 text-sm tabular-nums outline-none', documentMode === 'purchase' ? 'bg-slate-100 text-slate-500' : 'bg-white text-slate-950 focus:border-emerald-700')}
                          min={0}
                          readOnly={documentMode === 'purchase'}
                          step="0.0001"
                          tabIndex={documentMode === 'purchase' ? -1 : undefined}
                          type="number"
                          {...register(`items.${index}.unit_cost`, { valueAsNumber: true })}
                        />
                      </label>
                      <label className="grid min-w-0 gap-1 text-xs font-medium text-emerald-800">
                        <span className="truncate">{t('Цена продажи')}, {getCurrencySymbol()}</span>
                        <input
                          className="min-h-10 w-full min-w-0 rounded-md border border-emerald-500/60 bg-white px-3 text-sm font-semibold tabular-nums text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          type="number"
                          {...register(`items.${index}.sale_price`, { valueAsNumber: true })}
                        />
                      </label>
                      {documentMode !== 'purchase' ? (
                        <div className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
                          <span>{t('Итого по позиции')}</span>
                          <div className="flex min-h-10 items-center rounded-md bg-slate-100 px-3 text-sm tabular-nums text-slate-900">
                            {formatNumber((item?.quantity ?? 0) * (item?.unit_cost ?? 0))}
                          </div>
                        </div>
                      ) : null}
                      {lineTotalError || errors.items?.[index]?.sale_price?.message ? (
                        <p className="col-span-2 text-xs text-red-700 sm:col-span-4">{t(lineTotalError ?? errors.items?.[index]?.sale_price?.message ?? '')}</p>
                      ) : null}
                    </div>
                  </div>
                )
              })}
              <Button onClick={() => append({ product_mode: 'existing', product_id: '', new_product_name: '', quantity: 1, unit_cost: 0, line_total: 0, sale_price: 0, comment: '' })} type="button" variant="secondary"><Plus className="size-4" />Добавить позицию</Button>
            </div>
            {documentMode === 'purchase' ? (
              <div className="grid gap-1 text-xs text-slate-500">
                <p>{t('inventory.purchaseCalculationHint')}</p>
                <p>{t('inventory.duplicatePurchaseHint')}</p>
              </div>
            ) : null}
            {errors.items?.message ? <p className="text-sm text-red-700">{t(errors.items.message)}</p> : null}
            {formError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div> : null}
            </div>

            <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
              {isDiscardConfirmOpen ? (
                <div className="grid gap-2 sm:flex sm:items-center sm:justify-between" role="alertdialog">
                  <p className="text-sm font-medium text-slate-900">{t('Отменить закупку и удалить весь заполненный список?')}</p>
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <Button onClick={() => setIsDiscardConfirmOpen(false)} type="button" variant="secondary">{t('inventory.keepEditing')}</Button>
                    <Button className="bg-red-600 text-white hover:bg-red-700" onClick={closeDocument} type="button">{t('Удалить')}</Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-2 sm:flex sm:items-center sm:justify-between sm:gap-3">
                  <p className="text-sm text-slate-600">
                    {t('Итого')}: <span className="text-lg font-semibold tabular-nums text-slate-950">{formatNumber(documentTotal)} {getCurrencySymbol()}</span>
                  </p>
                  <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:flex">
                    <Button onClick={discardAndCloseDocument} type="button" variant="secondary">Отмена</Button>
                    <Button className="whitespace-nowrap" disabled={isSubmitting || inventoryMutations.createDocument.isPending} type="submit">{isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{documentMode === 'purchase' ? t('Сохранить закупку') : 'Сохранить'}</Button>
                  </div>
                </div>
              )}
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  )
}
