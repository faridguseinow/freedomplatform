import { getCurrentLocale } from '../../../lib/i18n/translator'
import {
  BriefcaseBusiness,
  ChevronRight,
  Eye,
  HelpCircle,
  LayoutDashboard,
  QrCode,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { useAuth } from '../../../hooks/useAuth'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { cn } from '../../../lib/utils/cn'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { todayDate } from '../../finance/financeApi'
import {
  usePaymentMethodSummaryByShiftIds,
  useProductProfitReport,
  useRevenueBreakdownByShiftIds,
  useUsageHoursBreakdownByShiftIds,
} from '../../orders/paymentsApi'
import { useAdminOpenOrdersCount } from '../../orders/ordersApi'
import { useAdminShifts } from '../../shifts/shiftsApi'
import { useCustomerDebts } from '../../debts/debtsApi'
import { SetupChecklist } from '../../help/components/SetupChecklist'
import { useCombos } from '../catalog/comboApi'
import { useInventoryBalances } from '../catalog/inventoryApi'
import { usePlaces, useProducts, useServices } from '../catalog/catalogApi'
import { SkeletonList, SkeletonStats } from '../../../components/ui/Skeleton'

const formatNumber = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2 }).format(value ?? 0)

const formatMoney = (value: number | null | undefined) => `${formatNumber(value)} ${getCurrencySymbol()}`

const formatTime = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(value))

// Browsers lack Azerbaijani month names, so Azerbaijani uses our catalogs.
const formatLongDate = (date: string, t: (key: string) => string) => {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number)
  const value = new Date(year, month - 1, day)
  const locale = getCurrentLocale()
  if (!locale.toLowerCase().startsWith('az')) {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long', year: 'numeric' }).format(value)
  }
  return `${day} ${t(`finance.month.${String(month).padStart(2, '0')}`)} ${year}, ${t(`shifts.weekday.${value.getDay()}`)}`
}

const formatUsageDuration = (hours: number | null | undefined, t: (value: string) => string) => {
  const totalMinutes = Math.round(Math.max(0, hours ?? 0) * 60)
  const wholeHours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60

  if (wholeHours && minutes) return `${wholeHours} ${t("ui.ch_285cc40")} ${minutes} ${t("ui.min_d6035dc")}`
  if (wholeHours) return `${wholeHours} ${t("ui.ch_285cc40")}`
  return `${minutes} ${t("ui.min_d6035dc")}`
}

type StatCardProps = {
  className?: string
  description?: string
  label: string
  to?: string
  value: string | number
  tone?: 'default' | 'success' | 'warning' | 'danger'
}

function StatCard({ className: extraClassName, description, label, to, tone = 'default', value }: StatCardProps) {
  const { t } = useI18n()
  const className = cn(
    'min-w-0 rounded-lg border bg-white p-3 shadow-sm',
    tone === 'default' && 'border-slate-200',
    tone === 'success' && 'border-success-200 bg-success-50/40',
    tone === 'warning' && 'border-amber-200 bg-amber-50/50',
    tone === 'danger' && 'border-red-200 bg-red-50/50',
    extraClassName,
    to && 'block transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2',
  )
  const content = (
    <>
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-medium uppercase leading-4 text-slate-500 sm:text-xs">{t(label)}</p>
        {description ? (
          <div className="group relative">
            <button
              aria-label={`${t('ui.kak_schitaetsya_5d5b2b3')} ${t(label)}`}
              className="flex size-5 items-center justify-center rounded-full text-slate-400 outline-none hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              title={t(description)}
              type="button"
            >
              <HelpCircle aria-hidden="true" className="size-4" />
            </button>
            <div className="pointer-events-none absolute left-1/2 top-7 z-20 hidden w-72 -translate-x-1/2 rounded-md border border-slate-200 bg-white p-3 text-xs font-normal leading-5 text-slate-700 shadow-lg group-hover:block group-focus-within:block">
              {t(description)}
            </div>
          </div>
        ) : null}
      </div>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums text-slate-950 sm:text-xl">{value}</p>
    </>
  )

  return to ? <Link className={className} to={to}>{content}</Link> : <div className={className}>{content}</div>
}

export function AdminDashboardPage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  const openOrdersCountQuery = useAdminOpenOrdersCount(organizationId)
  const shiftsQuery = useAdminShifts(organizationId, 'all')
  const placesQuery = usePlaces({ organizationId })
  const productsQuery = useProducts({ organizationId })
  const servicesQuery = useServices({ organizationId })
  const combosQuery = useCombos(organizationId)
  const inventoryQuery = useInventoryBalances(organizationId)
  const debtsQuery = useCustomerDebts(organizationId)
  const [productReportRange, setProductReportRange] = useState<'today' | 'all' | 'period'>('today')
  const [productReportStart, setProductReportStart] = useState(todayDate())
  const [productReportEnd, setProductReportEnd] = useState(todayDate())
  const [selectedProductId, setSelectedProductId] = useState('all')
  const [productReportType, setProductReportType] = useState<'all' | 'product' | 'service'>('all')
  const [productReportSort, setProductReportSort] = useState<'profit' | 'revenue' | 'quantity'>('profit')
  const organizationTimeZone = currentOrganization?.timezone || 'Asia/Baku'

  const shifts = shiftsQuery.data ?? []
  const places = placesQuery.data ?? []
  const products = productsQuery.data ?? []
  const services = servicesQuery.data ?? []
  const combos = combosQuery.data ?? []
  const inventory = inventoryQuery.data ?? []

  const activeShift = shifts
    .filter((shift) => shift.status === 'open' || shift.status === 'closing')
    .sort((first, second) => second.opened_at.localeCompare(first.opened_at))[0]
  const todayBusinessDate = todayDate()
  const reportBusinessDate =
    activeShift?.business_date ??
    shifts.find((shift) => shift.business_date === todayBusinessDate)?.business_date ??
    todayBusinessDate
  const currentDayShifts = shifts.filter((shift) => shift.business_date === reportBusinessDate)
  const currentShiftIds = currentDayShifts.map((shift) => shift.id)
  const paymentSummaryQuery = usePaymentMethodSummaryByShiftIds(organizationId, currentShiftIds)
  const paymentSummary = paymentSummaryQuery.data
  const revenueBreakdownQuery = useRevenueBreakdownByShiftIds(organizationId, currentShiftIds)
  const revenueBreakdown = revenueBreakdownQuery.data
  const usageHoursQuery = useUsageHoursBreakdownByShiftIds(organizationId, currentShiftIds)
  const usageHours = usageHoursQuery.data
  const productProfitQuery = useProductProfitReport(
    organizationId,
    productReportRange === 'all' ? null : productReportRange === 'today' ? reportBusinessDate : productReportStart,
    productReportRange === 'all' ? null : productReportRange === 'today' ? reportBusinessDate : productReportEnd,
    organizationTimeZone,
  )
  const todayProfitQuery = useProductProfitReport(organizationId, reportBusinessDate, reportBusinessDate, organizationTimeZone)
  const productProfitRows = (productProfitQuery.data ?? [])
    .filter((row) => selectedProductId === 'all' || row.productId === selectedProductId)
    .filter((row) => productReportType === 'all' || row.itemType === productReportType)
    .sort((first, second) => second[productReportSort] - first[productReportSort])
  const productReportTotals = productProfitRows.reduce(
    (totals, row) => ({
      quantity: totals.quantity + row.quantity,
      revenue: totals.revenue + row.revenue,
      cost: totals.cost + row.cost,
      profit: totals.profit + row.profit,
    }),
    { quantity: 0, revenue: 0, cost: 0, profit: 0 },
  )
  const productReportMaxValue = Math.max(1, ...productProfitRows.map((row) => Math.abs(row[productReportSort])))
  const formatMargin = (profit: number, revenue: number) =>
    revenue > 0 ? `${Math.round((profit / revenue) * 100)}%` : '—'
  const todayProfitRows = todayProfitQuery.data ?? []
  const serviceRevenue = todayProfitRows
    .filter((row) => row.itemType === 'service')
    .reduce((sum, row) => sum + row.revenue, 0)
  const catalogProfit = todayProfitRows.reduce((sum, row) => sum + row.profit, 0)
  const catalogCost = todayProfitRows
    .filter((row) => row.itemType === 'product')
    .reduce((sum, row) => sum + row.cost, 0)
  const cleanIncome = (paymentSummary?.total ?? 0) - catalogCost
  const openOrders = openOrdersCountQuery.data ?? 0
  const openShifts = shifts.filter((shift) => shift.status === 'open' || shift.status === 'closing').length
  const timedPlaces = places.filter((place) => place.has_timer).length
  const lowStock = inventory.filter((item) => item.stock_quantity <= item.minimum_stock_quantity).length
  const totalDebt = (debtsQuery.data ?? []).reduce((sum, debt) => sum + Number(debt.balance_amount), 0)
  const isLoading =
    openOrdersCountQuery.isLoading ||
    shiftsQuery.isLoading ||
    placesQuery.isLoading ||
    productsQuery.isLoading ||
    servicesQuery.isLoading ||
    combosQuery.isLoading ||
    inventoryQuery.isLoading ||
    debtsQuery.isLoading ||
    paymentSummaryQuery.isLoading ||
    revenueBreakdownQuery.isLoading ||
    usageHoursQuery.isLoading ||
    todayProfitQuery.isLoading ||
    productProfitQuery.isLoading

  const firstError =
    openOrdersCountQuery.error ??
    shiftsQuery.error ??
    placesQuery.error ??
    productsQuery.error ??
    servicesQuery.error ??
    combosQuery.error ??
    inventoryQuery.error ??
    debtsQuery.error ??
    paymentSummaryQuery.error ??
    revenueBreakdownQuery.error ??
    usageHoursQuery.error ??
    todayProfitQuery.error ??
    productProfitQuery.error
  const buildAdminPath = (path: string) =>
    getTenantRoutePath(path, currentOrganization?.slug)

  return (
    <section className="grid gap-5">
      <header className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <CatalogImage
              alt={currentOrganization?.name ?? 'Организация'}
              className="size-12 shrink-0 sm:size-14"
              imagePath={currentOrganization?.logo_path}
            />
            <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold text-slate-950 sm:text-2xl">
                {currentOrganization?.name ?? t("ui.organizatsiya_48b493a")}
              </h2>
              <p className="mt-0.5 truncate text-sm text-slate-500">{formatLongDate(reportBusinessDate, t)}</p>
              <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs font-medium">
                <span
                  aria-hidden="true"
                  className={cn('size-2 shrink-0 rounded-full', activeShift ? 'bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.2)]' : 'bg-slate-300')}
                />
                <span className={cn('truncate', activeShift ? 'text-emerald-800' : 'text-slate-500')}>
                  {activeShift
                    ? t('dashboard.shiftOpenBy', {
                        name: activeShift.employee_full_name || activeShift.employee_email || '—',
                        time: formatTime(activeShift.opened_at),
                      })
                    : t('dashboard.noOpenShift')}
                </span>
              </p>
            </div>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
            <Link
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              to={getTenantRoutePath('/employee', currentOrganization?.slug)}
            >
              <BriefcaseBusiness aria-hidden="true" className="size-4" />
              {t('ui.rabochee_mesto_de35a3c')}
            </Link>
            <Link
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-emerald-700 px-3 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              to={buildAdminPath('/admin/live')}
            >
              <Eye aria-hidden="true" className="size-4" />
              {t('dashboard.monitoring')}
            </Link>
          </div>
        </div>
      </header>

      <Link
        className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-4"
        to={buildAdminPath('/admin/online-menu')}
      >
        <QrCode aria-hidden="true" className="size-6 shrink-0 text-emerald-700" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-slate-950">{t('onlineMenu.nav')}</span>
          <span className="block text-sm text-slate-500">{t('onlineMenu.dashboardHint')}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-slate-400" />
      </Link>

      <SetupChecklist />

      {firstError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {firstError.message}
        </div>
      ) : null}

      {isLoading ? (
        <SkeletonStats />
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard className="col-span-2 sm:col-span-1" label="Выручка сегодня (всего)" tone="success" value={formatMoney(paymentSummary?.total ?? 0)} />
        <StatCard label="Наличными" tone="success" value={formatMoney(paymentSummary?.cash ?? 0)} />
        <StatCard label="По карте" tone="default" value={formatMoney(paymentSummary?.card ?? 0)} />
        <StatCard label="Открытые заказы" tone={openOrders ? 'warning' : 'default'} value={openOrders} />
        <StatCard label="Открытые смены" tone={openShifts ? 'success' : 'default'} value={openShifts} />
      </div>

      <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-950 sm:text-lg">{t("ui.vyruchka_po_napravleniyam_segodnya_99f8f48")}</h3>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard
            description="Выручка по заказам PlayStation без товарных позиций. Товары из этих заказов считаются отдельно в карточке Товары."
            label="PlayStation"
            tone="default"
            value={formatMoney(revenueBreakdown?.playstation ?? 0)}
          />
          <StatCard
            description="Выручка по заказам бильярда без товарных позиций. Товары из этих заказов считаются отдельно в карточке Товары."
            label="Бильярд"
            tone="default"
            value={formatMoney(revenueBreakdown?.billiard ?? 0)}
          />
          <StatCard
            description="dashboard.serviceRevenueDescription"
            label="dashboard.serviceRevenue"
            tone="default"
            value={formatMoney(serviceRevenue)}
          />
          <StatCard
            description="dashboard.catalogProfitDescription"
            label="dashboard.catalogProfit"
            tone="default"
            value={formatMoney(catalogProfit)}
          />
          <StatCard
            className="col-span-2 sm:col-span-1"
            description="dashboard.cleanIncomeDescription"
            label="dashboard.cleanIncome"
            tone="success"
            value={formatMoney(cleanIncome)}
          />
        </div>
      </section>

      <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-950 sm:text-lg">{t("ui.vremya_po_napravleniyam_segodnya_58b54d7")}</h3>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <StatCard
            description="Сумма фактического времени всех сессий PlayStation и VIP-кабинетов за выбранный операционный день."
            label="PlayStation"
            value={formatUsageDuration(usageHours?.playstation, t)}
          />
          <StatCard
            description="Сумма фактического времени всех бильярдных сессий за выбранный операционный день."
            label="Бильярд"
            value={formatUsageDuration(usageHours?.billiard, t)}
          />
          <StatCard
            description="Сумма времени занятости обычных столов: от открытия заказа до закрытия или до текущего момента."
            label="Столы"
            value={formatUsageDuration(usageHours?.tables, t)}
          />
          <StatCard
            description="Общее занятое время по PlayStation, бильярду и столам за выбранный операционный день."
            label="Всего часов"
            value={formatUsageDuration(usageHours?.total, t)}
          />
        </div>
      </section>

      <section className="grid content-start gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-950 sm:text-lg">{t("ui.rabochee_sostoyanie_135cf32")}</h3>
            <LayoutDashboard className="size-5 text-emerald-700" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
            <StatCard label="Места" to={buildAdminPath('/admin/places')} value={`${places.length} / ${t("ui.taymer_831d20c")} ${timedPlaces}`} />
            <StatCard label="Товары" to={buildAdminPath('/admin/products')} value={products.length} />
            <StatCard label="Услуги" to={buildAdminPath('/admin/services')} value={services.length} />
            <StatCard label="Комбо" to={buildAdminPath('/admin/combos')} value={combos.length} />
            <StatCard label="Низкий остаток" to={buildAdminPath('/admin/inventory?filter=low-stock')} tone={lowStock ? 'danger' : 'default'} value={lowStock} />
            <StatCard label="debt.totalOutstanding" to={buildAdminPath('/admin/debts')} tone={totalDebt ? 'danger' : 'default'} value={formatMoney(totalDebt)} />
          </div>
      </section>

      <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-slate-950">{t('dashboard.productProfitReport')}</h3>
          <p className="mt-1 text-sm text-slate-600">{t('dashboard.productProfitDescription')}</p>
        </div>
        <div className={cn('grid min-w-0 gap-x-3 gap-y-2', productReportRange === 'period' ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-2')}>
            <label className="grid gap-1 text-xs font-medium text-slate-600">
              {t('dashboard.reportRange')}
              <select
                className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                onChange={(event) => setProductReportRange(event.target.value as 'today' | 'all' | 'period')}
                value={productReportRange}
              >
                <option value="today">{t('dashboard.today')}</option>
                <option value="all">{t('dashboard.allTime')}</option>
                <option value="period">{t('dashboard.customPeriod')}</option>
              </select>
            </label>
            {productReportRange === 'period' ? (
              <>
                <label className="grid gap-1 text-xs font-medium text-slate-600">
                  {t('dashboard.periodStart')}
                  <input className="min-h-10 rounded-md border border-slate-200 px-3 text-sm" max={productReportEnd} onChange={(event) => setProductReportStart(event.target.value)} type="date" value={productReportStart} />
                </label>
                <label className="grid gap-1 text-xs font-medium text-slate-600">
                  {t('dashboard.periodEnd')}
                  <input className="min-h-10 rounded-md border border-slate-200 px-3 text-sm" min={productReportStart} onChange={(event) => setProductReportEnd(event.target.value)} type="date" value={productReportEnd} />
                </label>
              </>
            ) : null}
            <label className="grid gap-1 text-xs font-medium text-slate-600">
              {t('dashboard.catalogPosition')}
              <select className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900" onChange={(event) => setSelectedProductId(event.target.value)} value={selectedProductId}>
                <option value="all">{t('dashboard.allProductsAndServices')}</option>
                {(productProfitQuery.data ?? []).map((row) => (
                  <option key={row.productId} value={row.productId}>
                    {row.name} · {t(row.itemType === 'service' ? 'dashboard.service' : 'dashboard.product')}
                  </option>
                ))}
              </select>
            </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-slate-200 p-0.5" role="group">
            {(['all', 'product', 'service'] as const).map((type) => (
              <button
                aria-pressed={productReportType === type}
                className={cn(
                  'min-h-8 rounded px-3 text-xs font-semibold transition-colors',
                  productReportType === type ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100',
                )}
                key={type}
                onClick={() => setProductReportType(type)}
                type="button"
              >
                {t(type === 'all' ? 'dashboard.typeAll' : type === 'product' ? 'dashboard.typeProducts' : 'dashboard.typeServices')}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            {t('dashboard.sortBy')}
            <select
              className="min-h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900"
              onChange={(event) => setProductReportSort(event.target.value as 'profit' | 'revenue' | 'quantity')}
              value={productReportSort}
            >
              <option value="profit">{t('dashboard.sortProfit')}</option>
              <option value="revenue">{t('dashboard.sortRevenue')}</option>
              <option value="quantity">{t('dashboard.sortQuantity')}</option>
            </select>
          </label>
        </div>

        {productProfitRows.length ? (
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              { label: 'dashboard.totalSold', value: formatNumber(productReportTotals.quantity) },
              { label: 'dashboard.revenue', value: formatMoney(productReportTotals.revenue) },
              { label: 'dashboard.cost', value: formatMoney(productReportTotals.cost) },
              { label: 'dashboard.totalProfit', value: formatMoney(productReportTotals.profit), tone: 'profit' },
              { label: 'dashboard.margin', value: formatMargin(productReportTotals.profit, productReportTotals.revenue) },
            ].map((item) => (
              <div
                className={cn(
                  'rounded-md border px-3 py-2',
                  item.tone === 'profit' ? 'border-success-200 bg-success-50' : 'border-slate-200 bg-slate-50',
                )}
                key={item.label}
              >
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{t(item.label)}</dt>
                <dd className={cn('mt-0.5 text-base font-bold tabular-nums', item.tone === 'profit' ? 'text-success-800' : 'text-slate-950')}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        {productProfitQuery.isLoading ? <SkeletonList rows={5} /> : (
        <div className="grid gap-2">
          {productProfitRows.length ? productProfitRows.map((row) => {
            const isService = row.itemType === 'service'
            const share = Math.max(0, Math.min(100, (Math.abs(row[productReportSort]) / productReportMaxValue) * 100))
            return (
              <article className="relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 overflow-hidden rounded-md border border-slate-200 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]" key={row.productId}>
                <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-emerald-500/10" style={{ width: `${share}%` }} />
                <CatalogImage alt={row.name} className="relative size-11" imagePath={row.imagePath} />
                <div className="relative min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <h4 className="truncate font-medium text-slate-950">{row.name}</h4>
                    <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase', isService ? 'bg-cyan-50 text-cyan-800' : 'bg-slate-100 text-slate-600')}>
                      {t(isService ? 'dashboard.service' : 'dashboard.product')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{t('dashboard.piecesSold', { count: formatNumber(row.quantity) })}</span>
                    {' · '}{t('dashboard.inOrders', { count: row.ordersCount })}
                  </p>
                </div>
                <dl className="relative col-span-2 grid grid-cols-3 gap-3 text-right text-xs sm:col-span-1 sm:min-w-80">
                  <div>
                    <dt className="text-slate-500">{t('dashboard.revenue')}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{formatMoney(row.revenue)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t('dashboard.cost')}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-slate-900" title={isService ? t('dashboard.noCostForServices') : undefined}>
                      {isService ? '—' : formatMoney(row.cost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t('dashboard.netProfit')}</dt>
                    <dd className={cn('mt-0.5 text-sm font-bold tabular-nums', row.profit >= 0 ? 'text-success-700' : 'text-red-700')}>
                      {formatMoney(row.profit)}
                      <span className="ml-1 text-[10px] font-medium text-slate-500">{isService ? '' : formatMargin(row.profit, row.revenue)}</span>
                    </dd>
                  </div>
                </dl>
              </article>
            )
          }) : (
            <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-sm text-slate-500">
              {t('dashboard.noProductSales')}
            </div>
          )}
        </div>
        )}
        <p className="text-[11px] leading-4 text-slate-500">{t('dashboard.reportCountingNote')}</p>
      </section>

    </section>
  )
}
