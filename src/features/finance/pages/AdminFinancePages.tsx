import { HelpLink } from '../../help/components/HelpLink'
import { FilterMenu, type FilterGroup } from '../../../components/ui/FilterMenu'
import { BackLink } from '../../../components/ui/BackLink'
import { getCurrentCurrencyCode, getCurrencySymbol } from '../../../lib/money/currency'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Calculator,
  CalendarCheck,
  ChartNoAxesCombined,
  Edit3,
  Eye,
  HelpCircle,
  ListChecks,
  LockOpen,
  Loader2,
  Plus,
  ReceiptText,
  Repeat,
  Save,
  Search,
  Settings,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '../../../components/common/EmptyState'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { USER_ROLES } from '../../../types/roles'
import type {
  FinancePaymentMethod,
  FinanceCategoryRow,
  FinanceTransactionRow,
  FinanceTransactionType,
  FinancialPeriodRow,
  FinancialPeriodSummary,
} from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import {
  todayDate,
  useFinanceCategories,
  useFinancePeriodSummary,
  useFinanceSettings,
  useFinanceSettingsMutation,
  useFinanceTransactions,
} from '../financeApi'
import { useExpenseMutations } from '../expensesApi'
import {
  useFinancialPeriod,
  useFinancialPeriodMutations,
  useFinancialPeriods,
} from '../financialPeriodsApi'
import {
  getCurrentFinancialCycle,
  getNextFinancialPeriodRange,
} from '../financialCycle'
import { useIncomeMutations } from '../incomeApi'
import {
  usePaymentMethodSummary,
  usePaymentTrafficAnalytics,
  useRevenueBreakdown,
  useUsageHoursBreakdown,
} from '../../orders/paymentsApi'
import { useInventoryMutations, useStockDocuments } from '../../organization/catalog/inventoryApi'
import {
  usePlatformShareMutations,
  usePlatformSharePayments,
} from '../platformShareApi'
import {
  useRecurringExpenseMutations,
  useRecurringExpenses,
  type RecurringExpenseInput,
} from '../recurringExpensesApi'
import { SkeletonList, SkeletonStats } from '../../../components/ui/Skeleton'

const DEFAULT_END = todayDate()

type PlatformPaymentPeriod = {
  amount: number | string
  billing_period_start: string | null
  billing_period_end: string | null
  status: string
}

const EXPENSE_FORM_CATEGORY_CODES = new Set([
  'rent',
  'salary',
  'utilities',
  'marketing',
  'other_expense',
  'platform_share_payment',
])

const isExpenseFormCategory = (category: { system_code: string | null }) =>
  EXPENSE_FORM_CATEGORY_CODES.has(category.system_code ?? '')

const PLATFORM_PAST_MONTHS = 3
const PLATFORM_PREPAY_MONTHS = 3

function parseMonth(month: string) {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number)
  return [year, monthIndex] as const
}

function monthBounds(month: string) {
  const [year, monthIndex] = parseMonth(month)
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate()
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` }
}

function shiftMonth(month: string, delta: number) {
  const [year, monthIndex] = parseMonth(month)
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function platformMonthPaidAmount(month: string, payments: PlatformPaymentPeriod[]) {
  const { start, end } = monthBounds(month)
  return payments.reduce((total, payment) => {
    const overlaps =
      payment.status !== 'rejected' &&
      payment.billing_period_start &&
      payment.billing_period_end &&
      start <= payment.billing_period_end &&
      end >= payment.billing_period_start
    return overlaps ? total + Number(payment.amount ?? 0) : total
  }, 0)
}

type PlatformMonthOption = { month: string; paid: number; remaining: number; full: boolean }

function platformMonthOption(month: string, payments: PlatformPaymentPeriod[], fee: number): PlatformMonthOption {
  const paid = platformMonthPaidAmount(month, payments)
  const remaining = fee > 0 ? Math.max(0, Math.round((fee - paid) * 100) / 100) : 0
  return { month, paid, remaining, full: fee > 0 ? remaining <= 0 : paid > 0 }
}

function formatPlatformMonth(month: string, t: (key: string) => string) {
  const [year, monthIndex] = parseMonth(month)
  return `${t(`finance.month.${String(monthIndex).padStart(2, '0')}`)} ${year}`
}

function platformMonthOptions(payments: PlatformPaymentPeriod[], fee: number) {
  const currentMonth = todayDate().slice(0, 7)
  const lastMonth = shiftMonth(currentMonth, PLATFORM_PREPAY_MONTHS)
  const options: PlatformMonthOption[] = []
  for (let month = shiftMonth(currentMonth, -PLATFORM_PAST_MONTHS); month <= lastMonth; month = shiftMonth(month, 1)) {
    options.push(platformMonthOption(month, payments, fee))
  }
  return options
}

function usePlatformMonthPicker(payments: PlatformPaymentPeriod[], fee: number) {
  const [selectedMonth, setSelectedMonth] = useState('')
  const options = platformMonthOptions(payments, fee)
  const defaultMonth = options.find((option) => !option.full)?.month ?? ''
  const month = options.some((option) => option.month === selectedMonth && !option.full) ? selectedMonth : defaultMonth
  const option = options.find((item) => item.month === month) ?? null
  return { month, option, options, reset: () => setSelectedMonth(''), setMonth: setSelectedMonth }
}

function readPlatformPeriod(
  form: FormData,
  formElement: HTMLFormElement,
  payments: PlatformPaymentPeriod[],
  fee: number,
  amount: number,
  t: (key: string) => string,
) {
  const month = String(form.get('platform_period_month') ?? '')
  const monthInput = formElement.elements.namedItem('platform_period_month') as HTMLSelectElement | null
  const amountInput = formElement.elements.namedItem('amount') as HTMLInputElement | null
  monthInput?.setCustomValidity('')
  amountInput?.setCustomValidity('')

  if (!/^\d{4}-\d{2}$/.test(month)) return null
  const option = platformMonthOption(month, payments, fee)
  if (option.full) {
    monthInput?.setCustomValidity(t('finance.platformMonthFullyPaid'))
    monthInput?.reportValidity()
    return null
  }
  if (fee > 0 && amount > option.remaining + 0.001) {
    const message = t('finance.platformAmountExceeds').replace('{{amount}}', money(option.remaining))
    if (amountInput) {
      amountInput.setCustomValidity(message)
      amountInput.reportValidity()
    } else {
      monthInput?.setCustomValidity(message)
      monthInput?.reportValidity()
    }
    return null
  }

  return monthBounds(month)
}

function PlatformPeriodFields({
  fee,
  month,
  onMonthChange,
  option,
  options,
  t,
}: {
  fee: number
  month: string
  onMonthChange: (month: string) => void
  option: PlatformMonthOption | null
  options: PlatformMonthOption[]
  t: (key: string) => string
}) {
  return (
    <div className="grid gap-1.5 md:col-span-2">
      <label className="grid gap-1.5 text-sm font-medium text-slate-700 md:max-w-[calc(50%-0.375rem)]">
        <span>{t('finance.platformPaymentMonth')}</span>
        <select
          className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm"
          name="platform_period_month"
          onChange={(event) => onMonthChange(event.target.value)}
          required
          value={month}
        >
          <option disabled value="">
            {t('finance.selectPlatformMonth')}
          </option>
          {options.map((item) => (
            <option disabled={item.full} key={item.month} value={item.month}>
              {formatPlatformMonth(item.month, t)}
              {item.full
                ? ` — ${t('finance.platformMonthPaid')}`
                : item.paid > 0 && fee > 0
                  ? ` — ${t('finance.platformMonthLeft')} ${money(item.remaining)}`
                  : ''}
            </option>
          ))}
        </select>
      </label>
      {option && fee > 0 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-600">
            {t('finance.platformMonthlyFee')}: <span className="font-semibold text-slate-950">{money(fee)}</span>
          </span>
          <span className="text-slate-600">
            {t('finance.platformMonthPaidAmount')}: <span className="font-semibold text-slate-950">{money(option.paid)}</span>
          </span>
          <span className="text-slate-600">
            {t('finance.platformMonthRemaining')}: <span className="font-semibold text-emerald-700">{money(option.remaining)}</span>
          </span>
        </div>
      ) : null}
      <span className="text-xs font-normal text-slate-500">{t('finance.platformPrepaymentHint')}</span>
    </div>
  )
}

const formatPlainMoney = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(
    value ?? 0,
  )

const money = (value: number | null | undefined) => `${formatPlainMoney(value)} ${getCurrencySymbol()}`

const formatUsageDuration = (hours: number | null | undefined, t: (value: string) => string) => {
  const totalMinutes = Math.round(Math.max(0, hours ?? 0) * 60)
  const wholeHours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60

  if (wholeHours && minutes) return `${wholeHours} ${t("ui.ch_285cc40")} ${minutes} ${t("ui.min_d6035dc")}`
  if (wholeHours) return `${wholeHours} ${t("ui.ch_285cc40")}`
  return `${minutes} ${t("ui.min_d6035dc")}`
}

function parseLocalDate(value: string) {
  const [year = 1970, month = 1, day = 1] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function daysInclusive(start: string, end: string) {
  const startDate = parseLocalDate(start)
  const endDate = parseLocalDate(end)
  const dayMs = 24 * 60 * 60 * 1000
  return Math.max(1, Math.floor((endDate.getTime() - startDate.getTime()) / dayMs) + 1)
}

function useCurrentDate() {
  const [currentDate, setCurrentDate] = useState(() => todayDate())

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentDate(todayDate()), 60_000)
    return () => window.clearInterval(intervalId)
  }, [])

  return currentDate
}

function financialPeriodMutationMessage(message: string, t: (value: string) => string) {
  if (message.includes('public.cancel_financial_period')) {
    return t("ui.udalenie_periodov_esche_ne_podklyucheno_v_baze_prime_382939e")
  }

  return message
}

const periodStatusLabel: Record<string, string> = {
  open: 'Открыт',
  submitted: 'Закрыт',
  clarification_requested: 'Закрыт',
  approved: 'Закрыт',
  locked: 'Закрыт',
  rejected: 'Закрыт',
  cancelled: 'Удалён',
}

const methodOptions: { value: FinancePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Наличные' },
  { value: 'card_transfer', label: 'Карта' },
  { value: 'bank_transfer', label: 'Банк' },
  { value: 'other', label: 'Другое' },
]

const selectableMethodOptions = methodOptions.filter((method) => method.value !== 'bank_transfer')

const financeLinks: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: '/admin/finance/income', label: 'Доходы', Icon: Banknote },
  { href: '/admin/finance/expenses', label: 'Расходы', Icon: ReceiptText },
  { href: '/admin/finance/periods', label: 'Периоды', Icon: CalendarCheck },
]

function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: string
  description: string
  action?: ReactNode
  /** Parent page to return to; shows a back button left of the title. */
  back?: string
}) {
  const { t } = useI18n()

  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="grid min-w-0 gap-2">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {back ? <BackLink to={back} /> : null}
          <h2 className="min-w-0 text-2xl font-semibold tracking-normal text-slate-950 sm:text-3xl">
            {t(title)}
          <HelpLink section="finance" /></h2>
        </div>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">{t(description)}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  )
}

function MetricCard({
  description,
  label,
  value,
}: {
  description?: string
  label: string
  value: number | null | undefined
}) {
  const { t } = useI18n()
  return (
    <div className="relative min-w-0 rounded-md border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <p className="min-w-0 text-[10px] font-medium uppercase leading-4 text-slate-500 sm:text-xs">
          {t(label)}
        </p>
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
      <p className="mt-1.5 truncate text-lg font-semibold text-slate-950 sm:mt-2 sm:text-xl">
        {money(Number(value ?? 0))}
      </p>
    </div>
  )
}

function InfoCard({
  description,
  label,
  value,
}: {
  description?: string
  label: string
  value: string
}) {
  const { t } = useI18n()
  return (
    <div className="min-w-0 rounded-md border border-slate-200 bg-white p-3 sm:p-4">
      <p className="text-[10px] font-medium uppercase leading-4 text-slate-500 sm:text-xs">{t(label)}</p>
      <p className="mt-1.5 text-base font-semibold leading-5 text-slate-950 sm:mt-2 sm:text-xl">{value}</p>
      {description ? (
        <p className="mt-2 hidden text-sm leading-5 text-slate-600 sm:block">{t(description)}</p>
      ) : null}
    </div>
  )
}

function StatGrid({
  cardPayment,
  showCardPayment = false,
  showCashFlow = false,
  summary,
}: {
  cardPayment?: number | null
  showCardPayment?: boolean
  showCashFlow?: boolean
  summary: FinancialPeriodSummary | null | undefined
}) {
  const items: { description: string; label: string; value: number | null | undefined }[] = [
    {
      label: 'Доход',
      value: summary?.revenue,
      description:
        'Все оплаченные и частично оплаченные доходы за текущий период по дате начисления: доходы из заказов и ручные доходы.',
    },
    {
      label: 'Закупка товаров',
      value: summary?.cogs,
      description:
        'Общая сумма закупок, проведённых через кнопку «Базарлык» на складе за текущий период.',
    },
    {
      label: 'После закупок',
      value: summary?.gross_profit,
      description:
        'Доход минус все закупки товаров за период, до остальных операционных расходов.',
    },
    {
      label: 'Опер. расходы',
      value: summary?.operating_expenses,
      description:
        'Расходы, которые влияют на прибыль: не отменённые, не ожидающие подтверждения и не отклонённые, по дате начисления.',
    },
    {
      label: 'Чистая прибыль',
      value: summary?.net_profit_before_platform_share,
      description: 'Доход минус закупки товаров и операционные расходы.',
    },
  ]

  if (showCardPayment) {
    items.push({
      label: 'Оплата картой',
      value: cardPayment,
      description:
        'Сумма завершённых платежей по карте за текущий период. Считается напрямую из платежей, чтобы видеть безналичный оборот.',
    })
  }

  if (showCashFlow) {
    items.push(
      {
        label: 'Cash in',
        value: summary?.cash_inflow,
        description:
          'Фактически полученные деньги за текущий период по дате оплаты: оплаченные и частично оплаченные доходы.',
      },
      {
        label: 'Cash out',
        value: summary?.cash_outflow,
        description:
          'Фактически потраченные деньги за текущий период по дате оплаты: оплаченные расходы и закупки.',
      },
    )
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
      {items.map(({ description, label, value }) => (
        <MetricCard description={description} key={label} label={label} value={value} />
      ))}
    </div>
  )
}

type PeriodMetric = {
  Icon: LucideIcon
  cardClassName: string
  getValue: (period: FinancialPeriodSummary) => number
  iconClassName: string
  label: string
  positiveWhenUp: boolean
  sparklineClassName: string
  toneClassName: string
}

const periodMetrics: PeriodMetric[] = [
  {
    Icon: Banknote,
    cardClassName: 'finance-period-metric--revenue',
    getValue: (period) => period.revenue,
    iconClassName: 'bg-emerald-100 text-emerald-700',
    label: 'finance.periodMetricRevenue',
    positiveWhenUp: true,
    sparklineClassName: 'text-emerald-600',
    toneClassName: 'border-emerald-200 bg-emerald-50/50',
  },
  {
    Icon: ReceiptText,
    cardClassName: 'finance-period-metric--operations',
    getValue: (period) => period.operating_expenses,
    iconClassName: 'bg-amber-100 text-amber-700',
    label: 'finance.periodMetricOperatingExpenses',
    positiveWhenUp: false,
    sparklineClassName: 'text-amber-600',
    toneClassName: 'border-amber-200 bg-amber-50/50',
  },
  {
    Icon: ShoppingCart,
    cardClassName: 'finance-period-metric--purchases',
    getValue: (period) => period.cogs,
    iconClassName: 'bg-orange-100 text-orange-700',
    label: 'finance.periodMetricPurchases',
    positiveWhenUp: false,
    sparklineClassName: 'text-orange-600',
    toneClassName: 'border-orange-200 bg-orange-50/50',
  },
  {
    Icon: Calculator,
    cardClassName: 'finance-period-metric--expenses',
    getValue: (period) => period.cogs + period.operating_expenses,
    iconClassName: 'bg-red-100 text-red-700',
    label: 'finance.periodMetricTotalExpenses',
    positiveWhenUp: false,
    sparklineClassName: 'text-red-600',
    toneClassName: 'border-red-200 bg-red-50/50',
  },
  {
    Icon: ChartNoAxesCombined,
    cardClassName: 'finance-period-metric--profit',
    getValue: (period) => period.net_profit_before_platform_share,
    iconClassName: 'bg-sky-100 text-sky-700',
    label: 'finance.periodMetricNetProfit',
    positiveWhenUp: true,
    sparklineClassName: 'text-sky-600',
    toneClassName: 'border-sky-200 bg-sky-50/50',
  },
]

type PeriodChartPoint = { label: string; value: number }

function PeriodChart({ className, points }: { className: string; points: PeriodChartPoint[] }) {
  const width = 720
  const height = 116
  const margin = { bottom: 24, left: 66, right: 10, top: 10 }
  const chartWidth = width - margin.left - margin.right
  const chartHeight = height - margin.top - margin.bottom
  const rawMinimum = Math.min(0, ...points.map((point) => point.value))
  const rawMaximum = Math.max(0, ...points.map((point) => point.value))
  const minimum = rawMinimum === rawMaximum ? rawMinimum - 1 : rawMinimum
  const maximum = rawMinimum === rawMaximum ? rawMaximum + 1 : rawMaximum
  const range = maximum - minimum
  const steps = Math.max(points.length - 1, 1)
  const xAt = (index: number) => margin.left + (index / steps) * chartWidth
  const yAt = (value: number) => margin.top + ((maximum - value) / range) * chartHeight
  const polyline = points.map((point, index) => `${xAt(index)},${yAt(point.value)}`).join(' ')
  const ticks = [maximum, (maximum + minimum) / 2, minimum]
  const zeroY = yAt(0)
  const formatAxisValue = (value: number) => new Intl.NumberFormat(getCurrentLocale(), {
    maximumFractionDigits: 1,
    notation: Math.abs(value) >= 1000 ? 'compact' : 'standard',
  }).format(value)

  return (
    <svg aria-label="Period comparison chart" className="h-28 w-full" role="img" viewBox={`0 0 ${width} ${height}`}>
      <g className="text-slate-300">
        {ticks.map((tick) => (
          <line key={tick} stroke="currentColor" strokeWidth="1" x1={margin.left} x2={width - margin.right} y1={yAt(tick)} y2={yAt(tick)} />
        ))}
        <line stroke="currentColor" strokeWidth="1" x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} />
      </g>
      <line className="text-slate-500" stroke="currentColor" strokeDasharray="4 3" strokeWidth="1.25" x1={margin.left} x2={width - margin.right} y1={zeroY} y2={zeroY} />
      <g className="text-slate-500" fill="currentColor" fontSize="9">
        {ticks.map((tick) => (
          <text dominantBaseline="middle" key={tick} textAnchor="end" x={margin.left - 8} y={yAt(tick)}>{formatAxisValue(tick)}</text>
        ))}
        {points.map((point, index) => (
          <text key={`${point.label}-${index}`} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} x={xAt(index)} y={height - 6}>{point.label}</text>
        ))}
      </g>
      <polyline className={className} fill="none" points={polyline} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
      {points.map((point, index) => (
        <circle className={className} cx={xAt(index)} cy={yAt(point.value)} fill="currentColor" key={`${point.label}-${point.value}-${index}`} r="3">
          <title>{point.label}: {money(point.value)}</title>
        </circle>
      ))}
    </svg>
  )
}

function PeriodComparisonGrid({
  currentPeriod,
  periods,
  summary,
}: {
  currentPeriod: FinancialPeriodRow
  periods: FinancialPeriodRow[]
  summary: FinancialPeriodSummary
}) {
  const { t } = useI18n()
  const validPeriods = periods
    .filter((period) => period.status !== 'cancelled')
    .sort((first, second) => first.period_start.localeCompare(second.period_start))
  const currentIndex = validPeriods.findIndex((period) => period.id === currentPeriod.id)
  const historyEnd = currentIndex >= 0 ? currentIndex + 1 : validPeriods.length
  const history = validPeriods.slice(Math.max(0, historyEnd - 8), historyEnd)
  const previousPeriod = currentIndex > 0 ? validPeriods[currentIndex - 1] : null
  const formatPercent = (value: number) => new Intl.NumberFormat(getCurrentLocale(), {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(value)

  return (
    <div className="grid gap-3">
      {periodMetrics.map((metric) => {
        const currentValue = metric.getValue(summary)
        const previousValue = previousPeriod ? metric.getValue(previousPeriod) : null
        const change = previousValue === null || previousValue === 0
          ? previousValue === 0 && currentValue === 0 ? 0 : null
          : ((currentValue - previousValue) / Math.abs(previousValue)) * 100
        const isUp = (change ?? 0) > 0
        const isDown = (change ?? 0) < 0
        const isPositive = change === 0 || (isUp && metric.positiveWhenUp) || (isDown && !metric.positiveWhenUp)
        const chartPoints = history.length
          ? history.map((period) => ({
            label: `${period.period_start.slice(5, 7)}.${period.period_start.slice(2, 4)}`,
            value: period.id === currentPeriod.id ? currentValue : metric.getValue(period),
          }))
          : [{
            label: `${currentPeriod.period_start.slice(5, 7)}.${currentPeriod.period_start.slice(2, 4)}`,
            value: currentValue,
          }]
        const ChangeIcon = isDown ? ArrowDownRight : ArrowUpRight

        return (
          <article className={cn('finance-period-metric grid min-w-0 gap-4 rounded-lg border p-4 shadow-sm md:grid-cols-[minmax(190px,240px)_minmax(0,1fr)] md:items-center', metric.toneClassName, metric.cardClassName)} key={metric.label}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', metric.iconClassName)}>
                  <metric.Icon aria-hidden="true" className="size-4" />
                </span>
                <p className="min-w-0 text-xs font-semibold uppercase leading-4 text-slate-600">
                  {t(metric.label)}
                </p>
              </div>
              <div className="mt-3 min-w-0">
                <p className="truncate text-lg font-semibold text-slate-950">{money(currentValue)}</p>
                {change === null ? (
                  <p className="mt-1 text-xs text-slate-500">{t('finance.noPreviousPeriod')}</p>
                ) : (
                  <p className={cn('mt-1 flex items-center gap-0.5 text-xs font-semibold', isPositive ? 'text-success-700' : 'text-red-700')}>
                    {change !== 0 ? <ChangeIcon aria-hidden="true" className="size-3.5" /> : null}
                    {formatPercent(change)}% · {t('finance.vsPreviousPeriod')}
                  </p>
                )}
              </div>
            </div>
            <div className="finance-period-chart min-w-0 rounded-md border px-2 pt-1">
              <PeriodChart className={metric.sparklineClassName} points={chartPoints} />
            </div>
          </article>
        )
      })}
    </div>
  )
}

// Safety net for posted purchases that somehow have no finance row yet.
// Purchases that already have a row are never re-synced: rows in locked periods
// cannot be updated (the RPC fails with 400) and re-syncing open ones only spams the audit log.
function useSyncPostedPurchaseFinanceTransactions(organizationId: string | null) {
  const purchaseDocuments = useStockDocuments(organizationId, 'purchase')
  const purchaseTransactions = useFinanceTransactions(organizationId, 'purchase')
  const inventoryMutations = useInventoryMutations(organizationId)
  const syncedDocumentIds = useRef(new Set<string>())

  useEffect(() => {
    if (!purchaseDocuments.isSuccess || !purchaseTransactions.isSuccess) return
    const documentsWithTransaction = new Set(
      purchaseTransactions.data
        .filter((row) => row.source_type === 'stock_document' && row.source_id)
        .map((row) => row.source_id as string),
    )
    for (const document of purchaseDocuments.data ?? []) {
      if (document.status !== 'posted') continue
      if (documentsWithTransaction.has(document.id) || syncedDocumentIds.current.has(document.id)) continue
      syncedDocumentIds.current.add(document.id)
      inventoryMutations.syncPurchaseFinanceTransaction.mutate(document.id)
    }
  }, [
    inventoryMutations.syncPurchaseFinanceTransaction,
    purchaseDocuments.data,
    purchaseDocuments.isSuccess,
    purchaseTransactions.data,
    purchaseTransactions.isSuccess,
  ])
}

function RevenueBreakdownGrid({
  billiard,
  goods,
  other,
  playstation,
  tables,
}: {
  billiard: number | undefined
  goods: number | undefined
  other?: number | undefined
  playstation: number | undefined
  tables: number | undefined
}) {
  const items = [
    {
      label: 'PlayStation',
      value: playstation,
      description:
        'Выручка по заказам PlayStation без товарных позиций. Товары из этих заказов считаются отдельно в карточке Товары.',
    },
    {
      label: 'Бильярд',
      value: billiard,
      description:
        'Выручка по заказам бильярда без товарных позиций. Товары из этих заказов считаются отдельно в карточке Товары.',
    },
    {
      label: 'Столы',
      value: tables,
      description:
        'Вся оплаченная выручка заказов со столов и VIP-комнат: услуги, товары, комбо и ручные позиции внутри этих заказов.',
    },
    {
      label: 'Прибыль товаров',
      value: goods,
      description:
        'Чистая прибыль по товарным позициям: сумма продаж товаров минус snapshot-себестоимость этих товаров в заказах.',
    },
  ]

  if ((other ?? 0) > 0) {
    items.push({
      label: 'Другое',
      value: other,
      description: 'Оплаченная выручка, которая не относится к PlayStation, бильярду, столам или товарам.',
    })
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <MetricCard
          description={item.description}
          key={item.label}
          label={item.label}
          value={item.value}
        />
      ))}
    </div>
  )
}

function UsageHoursGrid({
  billiard,
  playstation,
  tables,
  total,
}: {
  billiard: number | undefined
  playstation: number | undefined
  tables: number | undefined
  total: number | undefined
}) {
  const { t } = useI18n()
  const items = [
    {
      label: 'PlayStation',
      value: playstation,
      description:
        'Фактические часы сессий PlayStation и VIP-кабинетов за выбранный период.',
    },
    {
      label: 'Бильярд',
      value: billiard,
      description: 'Фактические часы бильярдных сессий за выбранный период.',
    },
    {
      label: 'Столы',
      value: tables,
      description:
        'Время занятости обычных столов: от открытия заказа до закрытия или до текущего момента.',
    },
    {
      label: 'Всего часов',
      value: total,
      description: 'Общее занятое время по PlayStation, бильярду и столам.',
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <InfoCard
          description={item.description}
          key={item.label}
          label={item.label}
          value={formatUsageDuration(item.value, t)}
        />
      ))}
    </div>
  )
}

type PaymentChartPoint = {
  amount: number
  count: number
  hour: number
}

function PaymentLineChart({ compact = false, points }: { compact?: boolean; points: PaymentChartPoint[] }) {
  const { t } = useI18n()
  const maxAmount = Math.max(...points.map((point) => point.amount), 0)
  const chartMaximum = maxAmount || 1
  const yAxisTicks = [1, 0.75, 0.5, 0.25, 0]
  const chartWidth = 1000
  const chartHeight = compact ? 208 : 256
  const coordinates = points.map((point, index) => ({
    x: points.length > 1 ? (index / (points.length - 1)) * chartWidth : chartWidth / 2,
    y: chartHeight - (point.amount / chartMaximum) * (chartHeight - 8),
  }))
  const linePath = coordinates
    .map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`)
    .join(' ')
  const areaPath = coordinates.length
    ? `${linePath} L ${coordinates.at(-1)?.x ?? 0} ${chartHeight} L ${coordinates[0]?.x ?? 0} ${chartHeight} Z`
    : ''
  const gradientId = compact ? 'payment-line-gradient-compact' : 'payment-line-gradient-full'

  return (
    <div className="w-full">
      <div className={cn('grid gap-2', compact ? 'grid-cols-[3.25rem_1fr]' : 'grid-cols-[4rem_1fr]')}>
        <div
          className={cn(
            'flex flex-col justify-between pr-1 text-right text-[10px] text-slate-500 sm:text-xs',
            compact ? 'h-52' : 'h-64',
          )}
        >
          {yAxisTicks.map((tick) => (
            <span key={tick}>{money(maxAmount * tick)}</span>
          ))}
        </div>
        <div className="min-w-0">
          <div
            aria-label={t("ui.po_gorizontali_chas_po_vertikali_summa_oplat_0ead36f")}
            className={cn(
              'relative border-b border-l border-slate-300',
              compact ? 'h-52' : 'h-64',
            )}
            role="img"
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              {yAxisTicks.map((tick) => (
                <span className="border-t border-dashed border-slate-200" key={tick} />
              ))}
            </div>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full overflow-visible text-emerald-600"
              preserveAspectRatio="none"
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.03" />
                </linearGradient>
              </defs>
              {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
              {linePath ? (
                <path
                  d={linePath}
                  fill="none"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </svg>
            <div
              className="absolute inset-0 grid"
              style={{ gridTemplateColumns: `repeat(${Math.max(points.length, 1)}, minmax(0, 1fr))` }}
            >
              {points.map((point) => {
                const details = `${String(point.hour).padStart(2, '0')}:00 — ${money(point.amount)}, ${point.count} ${t("ui.oplat_feb6c81")}`
                return <span aria-label={details} key={point.hour} title={details} />
              })}
            </div>
          </div>
          <div
            className={cn(
              'grid px-1 pt-2 text-center font-medium text-slate-500',
              compact ? 'gap-1 text-[9px]' : 'gap-1.5 text-[10px]',
            )}
            style={{ gridTemplateColumns: `repeat(${Math.max(points.length, 1)}, minmax(0, 1fr))` }}
          >
            {points.map((point) => (
              <span key={point.hour}>{String(point.hour).padStart(2, '0')}</span>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-slate-500">
        {t("ui.po_gorizontali_chas_po_vertikali_summa_oplat_0ead36f")}
      </p>
    </div>
  )
}

function PaymentTrafficAnalytics({ organizationId }: { organizationId: string | null }) {
  const { t } = useI18n()
  const analytics = usePaymentTrafficAnalytics(organizationId)
  const points = analytics.data?.points ?? []
  const peakHour = analytics.data?.peakHour
  const mobilePoints = Array.from({ length: 12 }, (_, interval) => {
    const intervalPoints = points.slice(interval * 2, interval * 2 + 2)

    return {
      amount: intervalPoints.reduce((total, point) => total + point.amount, 0),
      count: intervalPoints.reduce((total, point) => total + point.count, 0),
      hour: interval * 2,
    }
  })

  return (
    <section className="grid gap-3 rounded-md border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-slate-950">{t("ui.finansovaya_analitika_8b45181")}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {t("ui.vse_zavershennye_platezhi_do_segodnyashnego_dnya_sum_0c8e581")}
          </p>
        </div>
        <div className="grid gap-1 text-sm text-slate-700 sm:text-right">
          <span>
            {t("ui.chas_pik_fbb92ba")}: {peakHour ? `${String(peakHour.hour).padStart(2, '0')}:00` : '—'}
          </span>
        </div>
      </div>

      {analytics.isLoading ? (
        <SkeletonStats />
      ) : null}

      <div className="min-w-0 lg:hidden">
        <PaymentLineChart compact points={mobilePoints} />
      </div>
      <div className="hidden pb-2 lg:block">
        <PaymentLineChart points={points} />
      </div>
    </section>
  )
}

function MonthlyForecastAnalytics({
  cycleEnd,
  cycleStart,
  currentDate,
  summary,
}: {
  cycleEnd: string
  cycleStart: string
  currentDate: string
  summary: FinancialPeriodSummary | null | undefined
}) {
  const { t } = useI18n()
  const elapsedDays = daysInclusive(cycleStart, currentDate)
  const cycleDays = daysInclusive(cycleStart, cycleEnd)
  const remainingDays = Math.max(cycleDays - elapsedDays, 0)
  const grossRevenue = summary?.revenue ?? 0
  const netProfit = summary?.net_profit_before_platform_share ?? 0
  const averageGrossPerDay = grossRevenue / elapsedDays
  const averageNetPerDay = netProfit / elapsedDays
  const projectedGross = averageGrossPerDay * cycleDays
  const projectedNet = averageNetPerDay * cycleDays
  const progress = Math.min(100, Math.round((elapsedDays / cycleDays) * 100))

  const cards = [
    {
      description: 'Факт грязного дохода с начала текущего расчётного периода.',
      label: 'Факт дохода',
      value: grossRevenue,
    },
    {
      description: 'Средний грязный доход в день: факт дохода делится на прошедшие дни периода.',
      label: 'Средний доход в день',
      value: averageGrossPerDay,
    },
    {
      description: 'Примерный грязный доход за полный месяц: средний доход в день умножается на все дни периода.',
      label: 'Прогноз дохода за месяц',
      value: projectedGross,
    },
    {
      description: 'Примерная прибыль за месяц с учётом закупок товаров и операционных расходов.',
      label: 'Прогноз с расходами',
      value: projectedNet,
    },
  ]

  return (
    <section className="grid gap-3 rounded-md border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-slate-950">{t("ui.prognoz_mesyatsa_0f85546")}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {t("ui.otsenka_ne_popadaet_v_finansovye_periody_ona_tolko_p_48f8d8f")}
          </p>
        </div>
        <div className="grid gap-1 text-sm text-slate-700 sm:text-right">
          <span>
            {t("ui.period_b2822e2")}: {cycleStart} - {cycleEnd}
          </span>
          <span>
            {t("ui.proshlo_dney_5bc0101")}: {elapsedDays}/{cycleDays} · {progress}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {cards.map((card) => (
          <MetricCard
            description={card.description}
            key={card.label}
            label={card.label}
            value={card.value}
          />
        ))}
      </div>

      <div className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-700 sm:grid-cols-3">
        <div>
          <span className="font-medium text-slate-950">{t("ui.ostalos_dney_498f6cb")}:</span> {remainingDays}
        </div>
        <div>
          <span className="font-medium text-slate-950">{t("ui.tekuschaya_chistaya_pribyl_3d2a62f")}:</span>{' '}
          {money(netProfit)}
        </div>
        <div>
          <span className="font-medium text-slate-950">{t("ui.metod_cc9a1c8")}:</span>{' '}
          {t("ui.srednee_za_den_dney_v_periode_772f8cc")}
        </div>
      </div>
    </section>
  )
}

const AMOUNT_RANGES = [
  { value: 'lt20', min: 0, max: 20 },
  { value: '20to100', min: 20, max: 100 },
  { value: '100to500', min: 100, max: 500 },
  { value: 'gte500', min: 500, max: Number.POSITIVE_INFINITY },
] as const

type TransactionSort = 'newest' | 'oldest' | 'amount_desc' | 'amount_asc'

const transactionDate = (row: FinanceTransactionRow) => row.paid_date ?? row.accrual_date

/** Search, filters (category, amount, payment method) and sorting for a list of finance rows. */
function useTransactionFilters(
  rows: FinanceTransactionRow[],
  categories: FinanceCategoryRow[] | undefined,
) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [amount, setAmount] = useState('all')
  const [method, setMethod] = useState('all')
  const [sort, setSort] = useState<TransactionSort>('newest')
  const categoryById = new Map((categories ?? []).map((item) => [item.id, item.name]))
  const currency = getCurrencySymbol()

  const categoryCounts = new Map<string, number>()
  const methodCounts = new Map<string, number>()
  rows.forEach((row) => {
    const categoryKey = row.category_id ?? 'none'
    categoryCounts.set(categoryKey, (categoryCounts.get(categoryKey) ?? 0) + 1)
    const methodKey = row.payment_method ?? 'none'
    methodCounts.set(methodKey, (methodCounts.get(methodKey) ?? 0) + 1)
  })

  const needle = search.trim().toLowerCase()
  const range = AMOUNT_RANGES.find((item) => item.value === amount)
  const filtered = rows
    .filter((row) => {
      if (category !== 'all' && (row.category_id ?? 'none') !== category) return false
      if (method !== 'all' && (row.payment_method ?? 'none') !== method) return false
      if (range && (row.amount < range.min || row.amount >= range.max)) return false
      if (!needle) return true
      return [row.title, row.description, row.recipient_or_supplier, row.reference]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
    .sort((left, right) => {
      if (sort === 'amount_desc') return right.amount - left.amount
      if (sort === 'amount_asc') return left.amount - right.amount
      const byDate = transactionDate(left).localeCompare(transactionDate(right))
        || left.created_at.localeCompare(right.created_at)
      return sort === 'oldest' ? byDate : -byDate
    })

  const groups: FilterGroup[] = [
    {
      key: 'category',
      label: t("ui.kategoriya_19c8583"),
      defaultValue: 'all',
      value: category,
      display: 'chips',
      options: [
        { value: 'all', label: t("ui.vse_fd08da7"), count: rows.length },
        ...[...categoryCounts.entries()]
          .map(([id, count]) => ({
            value: id,
            label: id === 'none' ? t("ui.bez_kategorii_5aaa8a1") : t(categoryById.get(id) ?? '—'),
            count,
          }))
          .sort((left, right) => right.count - left.count),
      ],
    },
    {
      key: 'amount',
      label: t('finance.filter.amount'),
      defaultValue: 'all',
      value: amount,
      options: [
        { value: 'all', label: t("ui.vse_fd08da7") },
        { value: 'lt20', label: `< 20 ${currency}` },
        { value: '20to100', label: `20–100 ${currency}` },
        { value: '100to500', label: `100–500 ${currency}` },
        { value: 'gte500', label: `500+ ${currency}` },
      ],
    },
    {
      key: 'method',
      label: t('finance.filter.method'),
      defaultValue: 'all',
      value: method,
      options: [
        { value: 'all', label: t("ui.vse_fd08da7") },
        ...[...methodCounts.entries()].map(([value, count]) => ({
          value,
          label: value === 'none'
            ? t('finance.filter.noMethod')
            : t(methodOptions.find((item) => item.value === value)?.label ?? value),
          count,
        })),
      ],
    },
    {
      key: 'sort',
      label: t('finance.filter.sort'),
      defaultValue: 'newest',
      value: sort,
      options: (['newest', 'oldest', 'amount_desc', 'amount_asc'] as const).map((item) => ({
        value: item,
        label: t(`finance.sort.${item}`),
      })),
    },
  ]

  const toolbar = (
    <div className="flex items-center gap-2">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">{t("ui.poisk_6433b52")}</span>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('finance.searchTransactions')}
          type="search"
          value={search}
        />
      </label>
      <FilterMenu
        groups={groups}
        onApply={(values) => {
          setCategory(values.category ?? 'all')
          setAmount(values.amount ?? 'all')
          setMethod(values.method ?? 'all')
          setSort((values.sort ?? 'newest') as TransactionSort)
        }}
      />
    </div>
  )

  const isFiltered = Boolean(needle) || category !== 'all' || amount !== 'all' || method !== 'all'
  return { filtered, isFiltered, toolbar }
}

const shortDate = (value: string) => `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(2, 4)}`

function TransactionTable({
  categories,
  onCancel,
  onOpen,
  rows,
  type,
}: {
  categories: FinanceCategoryRow[] | undefined
  onCancel?: (row: FinanceTransactionRow) => void
  onOpen?: (row: FinanceTransactionRow) => void
  rows: FinanceTransactionRow[] | undefined
  type: FinanceTransactionType | undefined
}) {
  const { t } = useI18n()
  const categoryById = new Map((categories ?? []).map((category) => [category.id, category.name]))
  const paymentMethodByValue = new Map(methodOptions.map((method) => [method.value, method.label]))
  const isExpense = type === 'expense'
  const canCancel = (row: FinanceTransactionRow) => row.source_type === 'manual' && row.status !== 'cancelled'
  const categoryName = (row: FinanceTransactionRow) =>
    row.category_id ? t(categoryById.get(row.category_id) ?? '—') : null
  const methodName = (row: FinanceTransactionRow) =>
    row.payment_method ? t(paymentMethodByValue.get(row.payment_method) ?? row.payment_method) : null

  if (!rows?.length) {
    return (
      <EmptyState
        description="После оплаты заказов или ручного ввода здесь появятся финансовые операции."
        icon={ReceiptText}
        title="Операций пока нет"
      />
    )
  }

  const deleteButton = (row: FinanceTransactionRow) => (
    <button
      aria-label={t("ui.udalit_86ea33a")}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700"
      onClick={(event) => {
        event.stopPropagation()
        onCancel?.(row)
      }}
      title={t("ui.udalit_86ea33a")}
      type="button"
    >
      <Trash2 aria-hidden="true" className="size-4" />
    </button>
  )

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <ul className="divide-y divide-slate-200 lg:hidden">
        {rows.map((row) => {
          const category = categoryName(row)
          const method = methodName(row)
          return (
            <li className="flex items-center gap-2 px-3 py-2.5" key={row.id}>
              <button
                className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-left disabled:cursor-default"
                disabled={!isExpense}
                onClick={() => onOpen?.(row)}
                type="button"
              >
                <span className="min-w-0">
                  <span className="block truncate !text-[15px] font-medium text-slate-950">{row.title}</span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 !text-xs text-slate-500">
                    <span className="shrink-0 tabular-nums">{shortDate(transactionDate(row))}</span>
                    {category ? <span className="truncate">· {category}</span> : null}
                    {method ? <span className="shrink-0">· {method}</span> : null}
                  </span>
                </span>
                <span className="whitespace-nowrap !text-[15px] font-semibold tabular-nums text-slate-950">{money(row.amount)}</span>
              </button>
              {isExpense && canCancel(row) ? deleteButton(row) : isExpense ? <span className="size-8 shrink-0" /> : null}
            </li>
          )
        })}
      </ul>

      <div className="hidden lg:block">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="whitespace-nowrap border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-24 px-4 py-2.5"><span className="block truncate">Дата оплаты</span></th>
              <th className="px-4 py-2.5">Название</th>
              <th className="w-[24%] px-4 py-2.5">Категория</th>
              <th className="w-32 px-4 py-2.5"><span className="block truncate">Метод оплаты</span></th>
              <th className="w-32 px-4 py-2.5 text-right">Сумма</th>
              {isExpense ? <th className="w-24 px-4 py-2.5"><span className="sr-only">Действия</span></th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((row) => {
              const category = categoryName(row)
              const method = methodName(row)
              return (
                <tr
                  className={cn('transition-colors', isExpense && 'cursor-pointer hover:bg-slate-50')}
                  key={row.id}
                  onClick={isExpense ? () => onOpen?.(row) : undefined}
                >
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-500">{shortDate(transactionDate(row))}</td>
                  <td className="px-4 py-2.5">
                    <p className="truncate font-medium text-slate-950" title={row.title}>{row.title}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    {category ? (
                      <span className="inline-block max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 align-middle text-xs font-medium text-slate-700" title={category}>{category}</span>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="truncate px-4 py-2.5 text-slate-600">{method ?? <span className="text-slate-400">—</span>}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-950">{money(row.amount)}</td>
                  {isExpense ? (
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        <button
                          aria-label={t("ui.otkryt_1259571")}
                          className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950"
                          onClick={(event) => {
                            event.stopPropagation()
                            onOpen?.(row)
                          }}
                          title={t("ui.otkryt_1259571")}
                          type="button"
                        >
                          <Eye aria-hidden="true" className="size-4" />
                        </button>
                        {canCancel(row) ? deleteButton(row) : <span className="size-8" />}
                      </div>
                    </td>
                  ) : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function MoneyForm({
  onCreated,
  type,
  organizationId,
  userId,
}: {
  onCreated?: () => void
  type: 'income' | 'expense'
  organizationId: string | null
  userId: string | undefined
}) {
  const { t } = useI18n()
  const categories = useFinanceCategories(
    organizationId,
    type === 'expense' ? ['expense', 'platform_share_payment'] : type,
  )
  const platformPayments = usePlatformSharePayments(type === 'expense' ? organizationId : null)
  const financeSettings = useFinanceSettings(type === 'expense' ? organizationId : null)
  const platformFee = Number(financeSettings.data?.monthly_platform_fee ?? 0)
  const platformMonth = usePlatformMonthPicker(platformPayments.data ?? [], platformFee)
  const platformShareMutations = usePlatformShareMutations(organizationId)
  const incomeMutations = useIncomeMutations(organizationId)
  const expenseMutations = useExpenseMutations(organizationId)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [selectedCategoryId, setSelectedCategoryId] = useState('')
  const expenseIdempotencyKey = useRef(crypto.randomUUID())
  const visibleCategories = categories.data?.filter(
    (category) => type !== 'expense' || isExpenseFormCategory(category),
  )
  const selectedCategory = visibleCategories?.find((category) => category.id === selectedCategoryId)
  const isPlatformPayment = selectedCategory?.system_code === 'platform_share_payment'
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return
    setIsSubmitting(true)
    setSubmitError(null)
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const categoryId = String(form.get('category_id') ?? '')
    const input = {
      title: String(form.get('title') ?? ''),
      amount: Number(form.get('amount') ?? 0),
      categoryId: categoryId || null,
      paymentMethod: String(form.get('payment_method') || 'cash') as FinancePaymentMethod,
      accrualDate: String(form.get(type === 'expense' ? 'paid_date' : 'accrual_date') || todayDate()),
      paidDate: String(form.get('paid_date') || todayDate()),
      recipientOrSupplier: String(form.get('recipient_or_supplier') || '') || null,
      description: String(form.get('description') || '') || null,
    }

    try {
      if (type === 'income') {
        await incomeMutations.createManualIncome.mutateAsync(input)
      } else if (categoryId) {
        if (isPlatformPayment) {
          const period = readPlatformPeriod(form, formElement, platformPayments.data ?? [], platformFee, input.amount, t)
          if (!period) return
          await platformShareMutations.reportPeriodPayment.mutateAsync({
            periodStart: period.start,
            periodEnd: period.end,
            amount: input.amount,
            paymentMethod: input.paymentMethod,
            paymentDate: input.paidDate ?? input.accrualDate,
            reference: input.title,
            comment: input.description,
          })
        } else {
          await expenseMutations.createExpense.mutateAsync({
            ...input,
            categoryId,
            idempotencyKey: expenseIdempotencyKey.current,
          })
          expenseIdempotencyKey.current = crypto.randomUUID()
        }
      }
      formElement.reset()
      setSelectedCategoryId('')
      platformMonth.reset()
      onCreated?.()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t('finance.expenseSaveFailed'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!userId) return null

  const isPending =
    type === 'income'
      ? incomeMutations.createManualIncome.isPending
      : expenseMutations.createExpense.isPending || platformShareMutations.reportPeriodPayment.isPending || isSubmitting

  return (
    <form className="grid gap-3 rounded-md border border-slate-200 bg-white p-4" onSubmit={handleSubmit}>
      <div className="grid gap-3 md:grid-cols-2">
        <Input label="Название" name="title" required />
        {isPlatformPayment && platformFee > 0 ? (
          <Input
            defaultValue={platformMonth.option?.remaining || ''}
            key={`platform-amount-${platformMonth.month}-${platformMonth.option?.remaining ?? 0}`}
            label="Сумма"
            max={platformMonth.option?.remaining || undefined}
            min="0.01"
            name="amount"
            onInput={(event) => event.currentTarget.setCustomValidity('')}
            required
            step="0.01"
            type="number"
          />
        ) : (
          <Input key="amount" label="Сумма" min="0.01" name="amount" required step="0.01" type="number" />
        )}
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          <span>Категория</span>
          <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" name="category_id" onChange={(event) => setSelectedCategoryId(event.target.value)} required={type === 'expense'} value={selectedCategoryId}>
            {type === 'expense' ? (
              <option disabled value="">{t('finance.selectCategory')}</option>
            ) : (
              <option value="">Без категории</option>
            )}
            {visibleCategories?.map((category) => (
              <option key={category.id} value={category.id}>
                {t(category.name)}
              </option>
            ))}
          </select>
        </label>
        {isPlatformPayment ? (
          <PlatformPeriodFields
            fee={platformFee}
            month={platformMonth.month}
            onMonthChange={platformMonth.setMonth}
            option={platformMonth.option}
            options={platformMonth.options}
            t={t}
          />
        ) : null}
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          <span>Метод оплаты</span>
          <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" name="payment_method">
            {selectableMethodOptions.map((method) => (
              <option key={method.value} value={method.value}>
                {method.label}
              </option>
            ))}
          </select>
        </label>
        {type === 'income' ? (
          <Input defaultValue={todayDate()} label="Дата начисления" name="accrual_date" type="date" />
        ) : null}
        <Input defaultValue={todayDate()} label="Дата оплаты" name="paid_date" required type="date" />
        {type === 'expense' ? <Input label="Получатель / поставщик" name="recipient_or_supplier" /> : null}
      </div>
      {submitError ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {submitError}
        </p>
      ) : null}
      <Button className="justify-self-start" disabled={isPending} type="submit">
        {isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <ReceiptText aria-hidden="true" className="size-4" />}
        Добавить
      </Button>
    </form>
  )
}

type ExpenseModalMode = 'view' | 'edit'

function ExpenseTransactionModal({
  mode,
  onClose,
  onEdit,
  organizationId,
  row,
}: {
  mode: ExpenseModalMode
  onClose: () => void
  onEdit?: (() => void) | undefined
  organizationId: string | null
  row: FinanceTransactionRow
}) {
  const { t } = useI18n()
  const categories = useFinanceCategories(organizationId, ['expense', 'platform_share_payment'])
  const platformPayments = usePlatformSharePayments(organizationId)
  const financeSettings = useFinanceSettings(organizationId)
  const platformFee = Number(financeSettings.data?.monthly_platform_fee ?? 0)
  const platformMonth = usePlatformMonthPicker(platformPayments.data ?? [], platformFee)
  const platformShareMutations = usePlatformShareMutations(organizationId)
  const expenseMutations = useExpenseMutations(organizationId)
  const [selectedCategoryId, setSelectedCategoryId] = useState(row.category_id ?? '')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const selectedCategory = categories.data?.find((category) => category.id === selectedCategoryId)
  const isPlatformPayment = selectedCategory?.system_code === 'platform_share_payment'
  const modalCategories = categories.data?.filter(
    (category) => isExpenseFormCategory(category) || category.id === row.category_id,
  )
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitError(null)
    const form = new FormData(event.currentTarget)
    const categoryId = String(form.get('category_id') ?? '')
    if (!categoryId) return

    try {
      if (isPlatformPayment) {
        const period = readPlatformPeriod(form, event.currentTarget, platformPayments.data ?? [], platformFee, Number(row.amount), t)
        if (!period) return
        await platformShareMutations.convertExpenseToPeriodPayment.mutateAsync({
          transactionId: row.id,
          periodStart: period.start,
          periodEnd: period.end,
        })
      } else {
        await expenseMutations.updateExpense.mutateAsync({
          transactionId: row.id,
          input: {
            title: String(form.get('title') ?? ''),
            amount: Number(form.get('amount') ?? 0),
            categoryId,
            paymentMethod: String(form.get('payment_method') || 'cash') as FinancePaymentMethod,
            accrualDate: String(form.get('paid_date') || row.paid_date || row.accrual_date),
            paidDate: String(form.get('paid_date') || row.paid_date || row.accrual_date),
            recipientOrSupplier: String(form.get('recipient_or_supplier') || '') || null,
            description: String(form.get('description') || '') || null,
          },
        })
      }
      onClose()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t('finance.expenseSaveFailed'))
    }
  }

  const isEdit = mode === 'edit'

  return (
    <Modal onClose={onClose}>
      <form className="grid w-full max-w-2xl gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-xl" onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-950">{isEdit ? 'Редактировать расход' : 'Расход'}</h3>
          <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={onClose} type="button">
            <X className="size-4" />
          </ModalCloseButton>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Input defaultValue={row.title} disabled={!isEdit} label="Название" name="title" required />
          <Input defaultValue={row.amount} disabled={!isEdit} label="Сумма" min="0.01" name="amount" required step="0.01" type="number" />
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>Категория</span>
            <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm disabled:bg-slate-50" disabled={!isEdit} name="category_id" onChange={(event) => setSelectedCategoryId(event.target.value)} required value={selectedCategoryId}>
              <option disabled value="">{t('finance.selectCategory')}</option>
              {modalCategories?.map((category) => (
                <option key={category.id} value={category.id}>
                  {t(category.name)}
                </option>
              ))}
            </select>
          </label>
          {isEdit && isPlatformPayment ? (
            <PlatformPeriodFields
              fee={platformFee}
              month={platformMonth.month}
              onMonthChange={platformMonth.setMonth}
              option={platformMonth.option}
              options={platformMonth.options}
              t={t}
            />
          ) : null}
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>Метод оплаты</span>
            <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm disabled:bg-slate-50" defaultValue={row.payment_method ?? 'cash'} disabled={!isEdit} name="payment_method">
              {methodOptions
                .filter((method) => method.value !== 'bank_transfer' || row.payment_method === 'bank_transfer')
                .map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
            </select>
          </label>
          <Input defaultValue={row.paid_date ?? row.accrual_date} disabled={!isEdit} label="Дата оплаты" name="paid_date" required type="date" />
          <Input defaultValue={row.recipient_or_supplier ?? ''} disabled={!isEdit} label="Получатель / поставщик" name="recipient_or_supplier" />
          <Input defaultValue={row.status} disabled label="Статус" name="status_display" />
        </div>
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          <span>Описание</span>
          <textarea className="min-h-24 rounded-md border border-slate-200 px-3 py-2 text-sm outline-none disabled:bg-slate-50" defaultValue={row.description ?? ''} disabled={!isEdit} name="description" />
        </label>

        {submitError ? <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{submitError}</p> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} type="button" variant="secondary">Закрыть</Button>
          {!isEdit && onEdit ? (
            <Button onClick={onEdit} type="button">
              <Edit3 className="size-4" />
              {t("ui.izmenit_9d809f8")}
            </Button>
          ) : null}
          {isEdit ? (
            <Button disabled={expenseMutations.updateExpense.isPending || platformShareMutations.convertExpenseToPeriodPayment.isPending} type="submit">
              {expenseMutations.updateExpense.isPending || platformShareMutations.convertExpenseToPeriodPayment.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Сохранить
            </Button>
          ) : null}
        </div>
      </form>
    </Modal>
  )
}

export function AdminFinancePage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  useSyncPostedPurchaseFinanceTransactions(organizationId)
  const currentDate = useCurrentDate()
  const periods = useFinancialPeriods(organizationId)
  const currentCycle = getCurrentFinancialCycle(periods.data ?? [], currentDate)
  const periodSummary = useFinancePeriodSummary(organizationId, currentCycle.start, currentCycle.toDate)
  const paymentMethodSummary = usePaymentMethodSummary(organizationId, currentCycle.start, currentCycle.toDate)
  const revenueBreakdown = useRevenueBreakdown(organizationId, currentCycle.start, currentCycle.toDate)
  const usageHours = useUsageHoursBreakdown(organizationId, currentCycle.start, currentCycle.toDate)
  const revenueBreakdownData = revenueBreakdown.data ?? {
    billiard: 0,
    goods: 0,
    other: 0,
    playstation: 0,
    tables: 0,
    total: 0,
  }
  const buildAdminPath = (path: string) =>
    getTenantRoutePath(path, currentOrganization?.slug)

  return (
    <section className="grid gap-4 sm:gap-5">
      <PageHeader
        title="Финансы"
        description="Финансовый центр организации: доходы, расходы, P&L, движение денег и аналитика оплат."
      />
      <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
        {t("ui.tekuschiy_raschetnyy_period_f675682")}: {currentCycle.start} - {currentCycle.end}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {financeLinks.map(({ href, label, Icon }) => (
          <Link
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:min-h-16 sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:text-sm"
            key={href}
            to={buildAdminPath(href)}
          >
            <Icon aria-hidden="true" className="size-5 text-emerald-700" />
            {label}
          </Link>
        ))}
      </div>
      <StatGrid
        cardPayment={paymentMethodSummary.data?.card ?? null}
        showCardPayment
        summary={periodSummary.data}
      />
      <section className="grid gap-3">
        <h3 className="text-lg font-semibold text-slate-950">{t("ui.vyruchka_po_napravleniyam_itogo_42a6e73")}</h3>
        <RevenueBreakdownGrid
          billiard={revenueBreakdownData.billiard}
          goods={revenueBreakdownData.goods}
          other={revenueBreakdownData.other}
          playstation={revenueBreakdownData.playstation}
          tables={revenueBreakdownData.tables}
        />
        {revenueBreakdown.error ? (
          <p className="text-sm text-rose-700">
            {t("ui.ne_udalos_zagruzit_vyruchku_po_napravleniyam_fb0e0dd")}: {revenueBreakdown.error.message}
          </p>
        ) : null}
      </section>
      {usageHours.data ? (
        <section className="grid gap-3">
          <h3 className="text-lg font-semibold text-slate-950">{t("ui.vremya_po_napravleniyam_period_fc0f31c")}</h3>
          <UsageHoursGrid
            billiard={usageHours.data.billiard}
            playstation={usageHours.data.playstation}
            tables={usageHours.data.tables}
            total={usageHours.data.total}
          />
        </section>
      ) : null}
      <PaymentTrafficAnalytics organizationId={organizationId} />
      <MonthlyForecastAnalytics
        currentDate={currentDate}
        cycleEnd={currentCycle.end}
        cycleStart={currentCycle.start}
        summary={periodSummary.data}
      />
    </section>
  )
}

export function AdminFinanceIncomePage() {
  const { organizationId, user } = useAuth()
  const { t } = useI18n()
  const transactions = useFinanceTransactions(organizationId, 'income')
  const categories = useFinanceCategories(organizationId, 'income')
  const periods = useFinancialPeriods(organizationId)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [selectedPeriod, setSelectedPeriod] = useState<FinancialPeriodRow | null>(null)

  const visibleTransactions = (transactions.data ?? []).filter((row) => row.status !== 'cancelled')
  const closedPeriods = (periods.data ?? []).filter((period) => period.status !== 'cancelled')
  const belongsToPeriod = (row: FinanceTransactionRow, period: FinancialPeriodRow) =>
    row.accrual_date >= period.period_start && row.accrual_date <= period.period_end
  const currentTransactions = visibleTransactions.filter(
    (row) => !closedPeriods.some((period) => belongsToPeriod(row, period)),
  )
  const selectedPeriodTransactions = selectedPeriod
    ? visibleTransactions.filter((row) => belongsToPeriod(row, selectedPeriod))
    : []
  const incomeFilters = useTransactionFilters(currentTransactions, categories.data)

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance"
        action={(
          <Button onClick={() => setIsCreateOpen(true)} type="button">
            <Plus className="size-4" />
            {t('Добавить доход')}
          </Button>
        )}
        description="Автоматические доходы из оплаченных заказов и ручной доход организации."
        title="Доходы"
      />

      <section className="grid gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-950">{t('Текущий незакрытый период')}</h3>
            <p className="text-sm text-slate-600">{t('Доходы отображаются подробно, пока финансовый период не закрыт.')}</p>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {t('Общий доход')}: {money(incomeFilters.filtered.reduce((sum, row) => sum + row.amount, 0))}
            {incomeFilters.isFiltered ? <span className="ml-2 font-normal text-slate-500">({t('finance.filteredCount', { count: incomeFilters.filtered.length })})</span> : null}
          </p>
        </div>
        {incomeFilters.toolbar}
        {transactions.isLoading ? <SkeletonList rows={6} /> : incomeFilters.isFiltered && !incomeFilters.filtered.length ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-600">{t('finance.noMatches')}</p>
        ) : (
          <TransactionTable categories={categories.data} rows={incomeFilters.filtered} type="income" />
        )}
      </section>

      {closedPeriods.length ? (
        <section className="grid gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-950">{t('Закрытые периоды')}</h3>
            <p className="text-sm text-slate-600">{t('Доходы закрытого периода собраны в одну итоговую карточку.')}</p>
          </div>
          <div className="grid gap-3">
            {closedPeriods.map((period) => {
              const periodTransactions = visibleTransactions.filter((row) => belongsToPeriod(row, period))
              const total = periodTransactions.reduce((sum, row) => sum + row.amount, 0)

              return (
                <article className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between" key={period.id}>
                  <div>
                    <p className="text-sm text-slate-500">{period.period_start} — {period.period_end}</p>
                    <p className="mt-1 text-lg font-semibold text-slate-950">{t('Общий доход')}: {money(total)}</p>
                    <p className="mt-1 text-sm text-slate-600">{periodTransactions.length} {t('операций')}</p>
                  </div>
                  <Button onClick={() => setSelectedPeriod(period)} type="button" variant="secondary">
                    <Eye className="size-4" />
                    {t('Открыть доходы')}
                  </Button>
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {isCreateOpen ? (
        <Modal onClose={() => setIsCreateOpen(false)}>
          <div className="grid max-h-[calc(100svh-3rem)] w-full max-w-3xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-950">{t('Добавить доход')}</h3>
              <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={() => setIsCreateOpen(false)} type="button"><X className="size-4" /></ModalCloseButton>
            </div>
            <MoneyForm
              onCreated={() => setIsCreateOpen(false)}
              organizationId={organizationId}
              type="income"
              userId={user?.id}
            />
          </div>
        </Modal>
      ) : null}

      {selectedPeriod ? (
        <Modal onClose={() => setSelectedPeriod(null)}>
          <div className="flex max-h-[calc(100svh-3rem)] w-full max-w-6xl flex-col gap-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t('Доходы периода')}</h3>
                <p className="mt-1 text-sm text-slate-600">{selectedPeriod.period_start} — {selectedPeriod.period_end}</p>
              </div>
              <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={() => setSelectedPeriod(null)} type="button"><X className="size-4" /></ModalCloseButton>
            </div>
            <div className="rounded-md bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-900">
              {t('Общий доход')}: {money(selectedPeriodTransactions.reduce((sum, row) => sum + row.amount, 0))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <TransactionTable categories={categories.data} rows={selectedPeriodTransactions} type="income" />
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  )
}

export function AdminFinanceExpensesPage() {
  const { organizationId, role, user } = useAuth()
  const { t } = useI18n()
  useSyncPostedPurchaseFinanceTransactions(organizationId)
  const transactions = useFinanceTransactions(organizationId, ['expense', 'purchase', 'platform_share_payment'])
  const categories = useFinanceCategories(organizationId, ['expense', 'platform_share_payment'])
  const periods = useFinancialPeriods(organizationId)
  const expenseMutations = useExpenseMutations(organizationId)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [selectedPeriod, setSelectedPeriod] = useState<FinancialPeriodRow | null>(null)
  const [selectedTransaction, setSelectedTransaction] = useState<FinanceTransactionRow | null>(null)
  const [transactionModalMode, setTransactionModalMode] = useState<ExpenseModalMode>('view')

  const visibleTransactions = (transactions.data ?? []).filter((row) => row.status !== 'cancelled')
  const closedPeriods = (periods.data ?? []).filter((period) => period.status !== 'cancelled')
  const belongsToPeriod = (row: FinanceTransactionRow, period: FinancialPeriodRow) =>
    row.accrual_date >= period.period_start && row.accrual_date <= period.period_end
  const currentTransactions = visibleTransactions.filter(
    (row) => !closedPeriods.some((period) => belongsToPeriod(row, period)),
  )
  const selectedPeriodTransactions = selectedPeriod
    ? visibleTransactions.filter((row) => belongsToPeriod(row, selectedPeriod))
    : []

  const expenseFilters = useTransactionFilters(currentTransactions, categories.data)

  const openTransaction = (row: FinanceTransactionRow) => {
    setSelectedPeriod(null)
    setSelectedTransaction(row)
    const canEdit = row.source_type === 'manual' && row.status !== 'cancelled'
    setTransactionModalMode(role === USER_ROLES.platformOwner && canEdit ? 'edit' : 'view')
  }
  const cancelTransaction = (row: FinanceTransactionRow) => {
    const reason = window.prompt('Причина удаления')
    if (!reason?.trim()) return
    expenseMutations.cancelExpense.mutate({ transactionId: row.id, reason: reason.trim() })
  }

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance"
        action={(
          <Button onClick={() => setIsCreateOpen(true)} type="button">
            <Plus className="size-4" />
            {t('Добавить расход')}
          </Button>
        )}
        description="Закупки из амбара появляются здесь автоматически вместе с остальными расходами."
        title="Расходы"
      />

      <section className="grid gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-950">{t('Текущий незакрытый период')}</h3>
            <p className="text-sm text-slate-600">{t('Расходы отображаются подробно, пока финансовый период не закрыт.')}</p>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {t('Общие траты')}: {money(expenseFilters.filtered.reduce((sum, row) => sum + row.amount, 0))}
            {expenseFilters.isFiltered ? <span className="ml-2 font-normal text-slate-500">({t('finance.filteredCount', { count: expenseFilters.filtered.length })})</span> : null}
          </p>
        </div>
        {expenseFilters.toolbar}
        {transactions.isLoading ? <SkeletonList rows={6} /> : expenseFilters.isFiltered && !expenseFilters.filtered.length ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-600">{t('finance.noMatches')}</p>
        ) : (
          <TransactionTable
            categories={categories.data}
            onCancel={cancelTransaction}
            onOpen={openTransaction}
            rows={expenseFilters.filtered}
            type="expense"
          />
        )}
      </section>

      {closedPeriods.length ? (
        <section className="grid gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-950">{t('Закрытые периоды')}</h3>
            <p className="text-sm text-slate-600">{t('Расходы закрытого периода собраны в одну итоговую карточку.')}</p>
          </div>
          <div className="grid gap-3">
            {closedPeriods.map((period) => {
              const periodTransactions = visibleTransactions.filter((row) => belongsToPeriod(row, period))
              const total = periodTransactions.reduce((sum, row) => sum + row.amount, 0)

              return (
                <article className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between" key={period.id}>
                  <div>
                    <p className="text-sm text-slate-500">{period.period_start} — {period.period_end}</p>
                    <p className="mt-1 text-lg font-semibold text-slate-950">{t('Общие траты')}: {money(total)}</p>
                    <p className="mt-1 text-sm text-slate-600">{periodTransactions.length} {t('операций')}</p>
                  </div>
                  <Button onClick={() => setSelectedPeriod(period)} type="button" variant="secondary">
                    <Eye className="size-4" />
                    {t('Открыть расходы')}
                  </Button>
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {isCreateOpen ? (
        <Modal onClose={() => setIsCreateOpen(false)}>
          <div className="grid max-h-[calc(100svh-3rem)] w-full max-w-3xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-950">{t('Добавить расход')}</h3>
              <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={() => setIsCreateOpen(false)} type="button"><X className="size-4" /></ModalCloseButton>
            </div>
            <MoneyForm
              onCreated={() => setIsCreateOpen(false)}
              organizationId={organizationId}
              type="expense"
              userId={user?.id}
            />
          </div>
        </Modal>
      ) : null}

      {selectedPeriod ? (
        <Modal onClose={() => setSelectedPeriod(null)}>
          <div className="flex max-h-[calc(100svh-3rem)] w-full max-w-6xl flex-col gap-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t('Расходы периода')}</h3>
                <p className="mt-1 text-sm text-slate-600">{selectedPeriod.period_start} — {selectedPeriod.period_end}</p>
              </div>
              <ModalCloseButton aria-label="Закрыть" className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" onClick={() => setSelectedPeriod(null)} type="button"><X className="size-4" /></ModalCloseButton>
            </div>
            <div className="rounded-md bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-900">
              {t('Общие траты')}: {money(selectedPeriodTransactions.reduce((sum, row) => sum + row.amount, 0))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <TransactionTable
                categories={categories.data}
                onCancel={cancelTransaction}
                onOpen={openTransaction}
                rows={selectedPeriodTransactions}
                type="expense"
              />
            </div>
          </div>
        </Modal>
      ) : null}

      {selectedTransaction ? (
        <ExpenseTransactionModal
          mode={transactionModalMode}
          onClose={() => setSelectedTransaction(null)}
          onEdit={
            selectedTransaction.source_type === 'manual' && selectedTransaction.status !== 'cancelled'
              ? () => setTransactionModalMode('edit')
              : undefined
          }
          organizationId={organizationId}
          row={selectedTransaction}
        />
      ) : null}
    </section>
  )
}

// Keep the old URL working while purchases are now shown in the common expenses list.
export function AdminFinancePurchasesPage() {
  return <AdminFinanceExpensesPage />
}

export function AdminFinanceCashFlowPage() {
  const { organizationId } = useAuth()
  const currentDate = useCurrentDate()
  const periods = useFinancialPeriods(organizationId)
  const currentCycle = getCurrentFinancialCycle(periods.data ?? [], currentDate)
  const summary = useFinancePeriodSummary(organizationId, currentCycle.start, currentCycle.toDate)
  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance" description="Движение денег по датам оплаты за текущий финансовый период." title="Cash flow" />
      <StatGrid showCashFlow summary={summary.data} />
    </section>
  )
}

export function AdminFinanceProfitLossPage() {
  const { organizationId } = useAuth()
  const currentDate = useCurrentDate()
  const periods = useFinancialPeriods(organizationId)
  const currentCycle = getCurrentFinancialCycle(periods.data ?? [], currentDate)
  const summary = useFinancePeriodSummary(organizationId, currentCycle.start, currentCycle.toDate)
  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance" description="Доходы минус закупки товаров и остальные расходы организации." title="P&L" />
      <StatGrid summary={summary.data} />
    </section>
  )
}

export function AdminFinanceRecurringPage() {
  const { organizationId, user } = useAuth()
  const rows = useRecurringExpenses(organizationId)
  const categories = useFinanceCategories(organizationId, 'expense')
  const mutations = useRecurringExpenseMutations(organizationId)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!organizationId || !user?.id) return
    const form = new FormData(event.currentTarget)
    const input: RecurringExpenseInput = {
      organization_id: organizationId,
      category_id: String(form.get('category_id') ?? ''),
      title: String(form.get('title') ?? ''),
      amount: Number(form.get('amount') ?? 0),
      frequency: String(form.get('frequency') || 'monthly') as RecurringExpenseInput['frequency'],
      start_date: String(form.get('start_date') || DEFAULT_END),
      next_generation_date: String(form.get('next_generation_date') || DEFAULT_END),
      payment_method: String(form.get('payment_method') || 'cash') as FinancePaymentMethod,
      created_by: user.id,
    }
    mutations.upsert.mutate({ input })
  }

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance"
        action={<Button disabled={mutations.generateDue.isPending} onClick={() => mutations.generateDue.mutate(undefined)} type="button">Сгенерировать</Button>}
        description="Регулярные расходы создают финансовые операции по расписанию."
        title="Регулярные расходы"
      />
      <form className="grid gap-3 rounded-md border border-slate-200 bg-white p-4" onSubmit={handleSubmit}>
        <div className="grid gap-3 md:grid-cols-3">
          <Input label="Название" name="title" required />
          <Input label="Сумма" min="0.01" name="amount" required step="0.01" type="number" />
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>Категория</span>
            <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" name="category_id" required>
              {categories.data?.filter(isExpenseFormCategory).map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>Частота</span>
            <select className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-sm" name="frequency">
              <option value="weekly">Еженедельно</option>
              <option value="monthly">Ежемесячно</option>
              <option value="quarterly">Ежеквартально</option>
              <option value="yearly">Ежегодно</option>
            </select>
          </label>
          <Input defaultValue={DEFAULT_END} label="Старт" name="start_date" type="date" />
          <Input defaultValue={DEFAULT_END} label="Следующее создание" name="next_generation_date" type="date" />
        </div>
        <Button className="justify-self-start" disabled={mutations.upsert.isPending} type="submit">
          <Repeat aria-hidden="true" className="size-4" />
          Добавить правило
        </Button>
      </form>
      <div className="grid gap-2">
        {rows.data?.map((row) => (
          <div className="rounded-md border border-slate-200 bg-white p-4" key={row.id}>
            <p className="font-medium text-slate-950">{row.title}</p>
            <p className="text-sm text-slate-600">{money(row.amount)} · {row.frequency} · следующее: {row.next_generation_date}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

export function AdminFinancePeriodsPage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  const rows = useFinancialPeriods(organizationId)
  const mutations = useFinancialPeriodMutations(organizationId)
  const [periodFilter, setPeriodFilter] = useState<'active' | 'all' | 'cancelled'>('active')
  const [editingPeriod, setEditingPeriod] = useState<FinancialPeriodRow | null>(null)
  const [cancellingPeriod, setCancellingPeriod] = useState<FinancialPeriodRow | null>(null)
  const buildAdminPath = (path: string) =>
    getTenantRoutePath(path, currentOrganization?.slug)
  const periods = rows.data ?? []
  const currentDate = useCurrentDate()
  const nextPeriod = getNextFinancialPeriodRange(periods, currentDate)
  const visiblePeriods = periods.filter((period) => {
    if (periodFilter === 'active') return period.status !== 'cancelled'
    if (periodFilter === 'cancelled') return period.status === 'cancelled'
    return true
  })
  const totals = periods
    .filter((period) => period.status !== 'cancelled')
    .reduce(
    (result, period) => ({
      expenses: result.expenses + period.cogs + period.operating_expenses,
      profit: result.profit + period.net_profit_before_platform_share,
      revenue: result.revenue + period.revenue,
    }),
    { expenses: 0, profit: 0, revenue: 0 },
    )
  const mutationError =
    mutations.close.error ?? mutations.reopen.error ?? mutations.update.error ?? mutations.cancel.error
  const mutationErrorMessage = mutationError
    ? financialPeriodMutationMessage(mutationError.message, t)
    : null

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    mutations.close.mutate({
      periodStart: String(form.get('period_start') || nextPeriod.start),
      periodEnd: String(form.get('period_end') || nextPeriod.end),
    })
  }
  const handleEditSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingPeriod) return
    const form = new FormData(event.currentTarget)
    mutations.update.mutate(
      {
        periodId: editingPeriod.id,
        periodStart: String(form.get('period_start') || editingPeriod.period_start),
        periodEnd: String(form.get('period_end') || editingPeriod.period_end),
      },
      { onSuccess: () => setEditingPeriod(null) },
    )
  }
  const handleCancelSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!cancellingPeriod) return
    const form = new FormData(event.currentTarget)
    mutations.cancel.mutate(
      {
        periodId: cancellingPeriod.id,
        comment: String(form.get('comment') || '') || null,
      },
      { onSuccess: () => setCancellingPeriod(null) },
    )
  }
  const isClosedPeriod = (period: FinancialPeriodRow) =>
    ['submitted', 'clarification_requested', 'approved', 'locked', 'rejected'].includes(period.status)
  const canChangePeriod = (period: FinancialPeriodRow) => period.status === 'open'
  const statusClassName = (period: FinancialPeriodRow) =>
    cn(
      'inline-flex rounded-md px-2 py-1 text-xs font-semibold',
      isClosedPeriod(period) && 'bg-success-50 text-success-800',
      period.status === 'cancelled' && 'bg-slate-100 text-slate-500',
      period.status === 'open' && 'bg-slate-100 text-slate-700',
    )
  const periodActions = (period: FinancialPeriodRow) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Link
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
        to={buildAdminPath(`/admin/finance/periods/${period.id}`)}
      >
        <Eye aria-hidden="true" className="size-4" />
        {t("ui.otkryt_1259571")}
      </Link>
      {isClosedPeriod(period) ? (
        <Button
          disabled={mutations.reopen.isPending}
          onClick={() => {
            if (window.confirm(t('finance.confirmReopenPeriod'))) {
              mutations.reopen.mutate({ periodId: period.id })
            }
          }}
          type="button"
          variant="secondary"
        >
          <LockOpen aria-hidden="true" className="size-4" />
          {t('finance.reopenPeriod')}
        </Button>
      ) : (
        <>
          <Button
            disabled={!canChangePeriod(period) || mutations.close.isPending}
            onClick={() => mutations.close.mutate({
              periodEnd: period.period_end,
              periodStart: period.period_start,
            })}
            type="button"
          >
            <ListChecks aria-hidden="true" className="size-4" />
            {t('finance.closePeriod')}
          </Button>
          <Button
            disabled={!canChangePeriod(period) || mutations.update.isPending}
            onClick={() => setEditingPeriod(period)}
            type="button"
            variant="secondary"
          >
            <Edit3 aria-hidden="true" className="size-4" />
            {t("ui.izmenit_9d809f8")}
          </Button>
          <Button
            disabled={!canChangePeriod(period) || mutations.cancel.isPending}
            onClick={() => setCancellingPeriod(period)}
            type="button"
            variant="danger"
          >
            <Trash2 aria-hidden="true" className="size-4" />
            {t("ui.udalit_86ea33a")}
          </Button>
        </>
      )}
    </div>
  )

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance" description={t('finance.periodsOwnerDescription')} title={t("ui.finansovye_periody_32fa387")} />

      {mutationErrorMessage ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {mutationErrorMessage}
        </div>
      ) : null}

      <section className="grid gap-3 rounded-md border border-slate-200 bg-white p-4">
        <div>
          <h3 className="font-semibold text-slate-950">{t('finance.closePeriod')}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {t('finance.closePeriodDescription')}
          </p>
        </div>
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={handleSubmit}>
          <Input key={`start-${nextPeriod.start}`} label={t("ui.nachalo_cb26bdc")} name="period_start" readOnly required type="date" value={nextPeriod.start} />
          <Input key={`end-${nextPeriod.end}`} label={t("ui.konets_4e895fd")} name="period_end" readOnly required type="date" value={nextPeriod.end} />
          <Button disabled={mutations.close.isPending || !nextPeriod.isReady} type="submit">
            <ListChecks aria-hidden="true" className="size-4" />
            {t('finance.closePeriod')}
          </Button>
        </form>
        {!nextPeriod.isReady ? (
          <p className="text-sm text-slate-500">{t('finance.periodNotReady')}</p>
        ) : null}
      </section>

      <section className="grid gap-3 rounded-md border border-slate-200 bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-950">{t("ui.spisok_periodov_806ed64")}</h3>
            <p className="mt-1 text-sm text-slate-600">
              {t("ui.redaktirovanie_pereschityvaet_period_udalenie_pomech_0c49cda")}
            </p>
          </div>
          <FilterMenu
            groups={[{
              key: 'period',
              label: t("ui.status_f7f293b"),
              defaultValue: 'active',
              value: periodFilter,
              options: [
                { value: 'active', label: t("ui.aktivnye_6009f6c") },
                { value: 'all', label: t("ui.vse_fd08da7") },
                { value: 'cancelled', label: t("ui.udalennye_655b54d") },
              ],
            }]}
            onApply={(values) => setPeriodFilter(values.period === 'all' || values.period === 'cancelled' ? values.period : 'active')}
          />
        </div>

        <div className="grid gap-2 md:grid-cols-3">
          <MetricCard label={t('finance.totalIncome')} value={totals.revenue} />
          <MetricCard label={t('finance.totalExpenses')} value={totals.expenses} />
          <MetricCard label={t('finance.totalNetProfit')} value={totals.profit} />
        </div>

        {rows.isLoading ? (
          <SkeletonList rows={4} />
        ) : null}

        <div className="hidden overflow-hidden rounded-lg border border-slate-200 2xl:block">
          <table className="w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-3 font-medium">{t("ui.period_b2822e2")}</th>
                <th className="px-3 py-3 font-medium">{t("ui.status_f7f293b")}</th>
                <th className="px-3 py-3 font-medium">{t("ui.dohod_40b65a7")}</th>
                <th className="px-3 py-3 font-medium">{t('Закупка товаров')}</th>
                <th className="px-3 py-3 font-medium">{t("ui.pribyl_539b700")}</th>
                <th className="px-3 py-3 text-right font-medium">{t("ui.deystviya_9978ac3")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {visiblePeriods.map((period) => (
                <tr className={period.status === 'cancelled' ? 'bg-slate-50 text-slate-500' : undefined} key={period.id}>
                  <td className="px-3 py-3 font-medium text-slate-950">{period.period_start} - {period.period_end}</td>
                  <td className="px-3 py-3"><span className={statusClassName(period)}>{t(periodStatusLabel[period.status] ?? period.status)}</span></td>
                  <td className="px-3 py-3">{money(period.revenue)}</td>
                  <td className="px-3 py-3">{money(period.cogs)}</td>
                  <td className="px-3 py-3 font-semibold text-slate-950">{money(period.net_profit_before_platform_share)}</td>
                  <td className="px-3 py-3">{periodActions(period)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-2 2xl:hidden">
          {visiblePeriods.map((period) => (
            <article className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4" key={period.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-slate-950">{period.period_start} - {period.period_end}</h4>
                  <span className={statusClassName(period)}>{t(periodStatusLabel[period.status] ?? period.status)}</span>
                </div>
                <div className="text-right text-sm font-semibold text-slate-950">{money(period.net_profit_before_platform_share)}</div>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-xs uppercase text-slate-500">{t("ui.dohod_40b65a7")}</dt><dd>{money(period.revenue)}</dd></div>
                <div><dt className="text-xs uppercase text-slate-500">{t('Закупка товаров')}</dt><dd>{money(period.cogs)}</dd></div>
              </dl>
              {periodActions(period)}
            </article>
          ))}
        </div>

        {!rows.isLoading && !visiblePeriods.length ? (
          <div className="rounded-md border border-dashed border-slate-200 p-6 text-sm text-slate-500">
            {t("ui.periodov_v_etom_filtre_net_87c056b")}
          </div>
        ) : null}
      </section>

      {editingPeriod ? (
        <Modal onClose={() => setEditingPeriod(null)}>
          <form className="grid w-full max-w-lg gap-4 rounded-lg bg-white p-5 shadow-xl" onSubmit={handleEditSubmit}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t("ui.izmenit_period_06af0f5")}</h3>
                <p className="mt-1 text-sm text-slate-600">{t("ui.posle_sohraneniya_summy_budut_pereschitany_po_novym__2376a1b")}</p>
              </div>
              <Button className="px-2" onClick={() => setEditingPeriod(null)} type="button" variant="ghost">
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input defaultValue={editingPeriod.period_start} label={t("ui.nachalo_cb26bdc")} name="period_start" required type="date" />
              <Input defaultValue={editingPeriod.period_end} label={t("ui.konets_4e895fd")} name="period_end" required type="date" />
            </div>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setEditingPeriod(null)} type="button" variant="secondary">{t("ui.otmena_0ec753b")}</Button>
              <Button disabled={mutations.update.isPending} type="submit">
                <Save aria-hidden="true" className="size-4" />
                {t("ui.sohranit_4864057")}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {cancellingPeriod ? (
        <Modal onClose={() => setCancellingPeriod(null)}>
          <form className="grid w-full max-w-lg gap-4 rounded-lg bg-white p-5 shadow-xl" onSubmit={handleCancelSubmit}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t("ui.udalit_period_631f3f9")}</h3>
                <p className="mt-1 text-sm text-slate-600">
                  {t("ui.period_budet_pomechen_kak_udalennyy_fizicheski_finan_b7cb449")}
                </p>
              </div>
              <Button className="px-2" onClick={() => setCancellingPeriod(null)} type="button" variant="ghost">
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <Input label={t("ui.kommentariy_829038c")} name="comment" placeholder={t("ui.naprimer_nevernye_daty_perioda_851114e")} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setCancellingPeriod(null)} type="button" variant="secondary">{t("ui.otmena_0ec753b")}</Button>
              <Button disabled={mutations.cancel.isPending} type="submit" variant="danger">
                <Trash2 aria-hidden="true" className="size-4" />
                {t("ui.udalit_86ea33a")}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  )
}

export function AdminFinancePeriodDetailPage() {
  const { periodId } = useParams()
  const period = useFinancialPeriod(periodId ?? null)
  const periods = useFinancialPeriods(period.data?.organization_id ?? null)
  const liveSummary = useFinancePeriodSummary(
    period.data?.organization_id ?? null,
    period.data?.period_start ?? '',
    period.data?.period_end ?? '',
  )

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance/periods" description="Детальный финансовый период организации." title="Финансовый период" />
      {period.data ? (
        <PeriodComparisonGrid
          currentPeriod={period.data}
          periods={periods.data ?? []}
          summary={liveSummary.data ?? period.data}
        />
      ) : null}
    </section>
  )
}

export function AdminFinanceSettingsPage() {
  const { organizationId } = useAuth()
  const { t } = useI18n()
  const settings = useFinanceSettings(organizationId)
  const mutation = useFinanceSettingsMutation(organizationId)
  const periods = useFinancialPeriods(organizationId)
  const currentDate = useCurrentDate()
  const reportingCurrency = settings.data?.reporting_currency_code || getCurrentCurrencyCode()
  const cycle = getCurrentFinancialCycle(periods.data ?? [], currentDate)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const input = {
      large_expense_threshold: Number(form.get('large_expense_threshold') ?? 0) || null,
      require_large_expense_approval: form.get('require_large_expense_approval') === 'on',
      reporting_currency_code: String(form.get('reporting_currency_code') || '') || null,
    }

    mutation.mutate(input)
  }

  return (
    <section className="grid gap-5">
      <PageHeader back="/admin/finance"
        description={t("ui.rabochie_finansovye_nastroyki_organizatsii_b15930d")}
        title={t("ui.nastroyki_finansov_079ad77")}
      />

      <section className="grid gap-3 rounded-md border border-slate-200 bg-white p-4">
        <div>
          <h3 className="font-semibold text-slate-950">{t("ui.tekuschie_pravila_rascheta_1f6afb3")}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {t("ui.zdes_pokazan_tekuschiy_finansovyy_tsikl_periodov_2c431fa")}
          </p>
        </div>
        <div className="grid gap-3">
          <InfoCard
            description={t('finance.calendarCycleDescription')}
            label="Текущий финансовый период"
            value={`${cycle.start} - ${cycle.end}`}
          />
        </div>
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">
          {t("ui.sleduyuschee_zakrytie_finansovogo_mesyatsa_9ec43f2")}: {cycle.end}.{' '}
          {t("ui.proverte_chto_vse_smeny_zakryty_rashody_vneseny_a_sp_3d41fb3")}
        </p>
      </section>

      <form className="grid gap-4 rounded-md border border-slate-200 bg-white p-4" onSubmit={handleSubmit}>
        <div>
          <h3 className="font-semibold text-slate-950">{t("ui.rabochie_nastroyki_organizatsii_2af206e")}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {t("ui.eti_parametry_vliyayut_na_otchety_sozdanie_periodov__b9cc599")}
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Input
            defaultValue={settings.data?.large_expense_threshold ?? ''}
            label={t("ui.porog_krupnogo_rashoda_140afa5")}
            min="0"
            name="large_expense_threshold"
            placeholder="Например: 100"
            step="0.01"
            type="number"
          />
          <Input
            defaultValue={reportingCurrency}
            label={t("ui.valyuta_otcheta_59de5ee")}
            maxLength={3}
            name="reporting_currency_code"
            placeholder={getCurrentCurrencyCode()}
          />
          <label className="flex min-h-11 items-center gap-2 rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-700">
            <input defaultChecked={settings.data?.require_large_expense_approval ?? false} name="require_large_expense_approval" type="checkbox" />
            {t("ui.trebovat_podtverzhdenie_krupnyh_rashodov_780ba89")}
          </label>
        </div>

        <div className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-600">
          <p>{t('finance.calendarPeriodRule')}</p>
          <p>
            <span className="font-medium text-slate-800">{t("ui.porog_krupnogo_rashoda_140afa5")}:</span>{' '}
            {t("ui.esli_vklyucheno_podtverzhdenie_rashody_ot_etoy_summy_1017151")}
          </p>
          <p>
            <span className="font-medium text-slate-800">{t("ui.valyuta_otcheta_59de5ee")}:</span>{' '}
            {t("ui.ispolzuetsya_tolko_kak_valyuta_otobrazheniya_finanso_dd1a8f2")}
          </p>
        </div>

        <Button className="justify-self-start" disabled={mutation.isPending} type="submit">
          <Settings aria-hidden="true" className="size-4" />
          {t("ui.sohranit_4864057")}
        </Button>
      </form>
    </section>
  )
}

export function AdminFinanceComingSoonPage() {
  return (
    <section className="grid gap-5">
      <PageHeader description="Страница зарезервирована под следующий финансовый отчёт." title="Финансы" />
      <EmptyState description="Данные доступны в соседних разделах финансового блока." icon={Calculator} title="Раздел в подготовке" />
    </section>
  )
}
