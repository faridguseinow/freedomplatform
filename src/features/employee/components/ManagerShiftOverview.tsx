import { AlertTriangle, ChevronRight, Clock3, CreditCard, Loader2, Play, ReceiptText, RefreshCw, Timer, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { useOrganizationOpenShifts, type OrganizationOpenShift } from '../../shifts/shiftsApi'
import { formatAzn } from '../pages/helpers/format'

const formatTime = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))

function CashLine({ label, sign, value }: { label: string; sign?: '+' | '='; value: string }) {
  const { t } = useI18n()
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="flex min-w-0 items-center gap-2 text-slate-600">
        <span className="w-3 shrink-0 text-center font-semibold text-slate-400">{sign ?? ''}</span>
        <span className="truncate">{t(label)}</span>
      </span>
      <span className="shrink-0 font-semibold tabular-nums text-slate-950">{value}</span>
    </div>
  )
}

function OpenShiftCard({ item, nowMs, organizationSlug }: { item: OrganizationOpenShift; nowMs: number; organizationSlug?: string | null | undefined }) {
  const { t } = useI18n()
  const { shift, summary } = item
  const openingCash = shift.opening_cash_amount ?? 0
  const cashSales = summary?.cash_sales_total ?? 0
  const expectedCash = summary?.expected_cash_amount ?? openingCash + cashSales
  const otherCash = expectedCash - openingCash - cashSales
  const minutes = Math.max(0, Math.floor((nowMs - new Date(shift.opened_at).getTime()) / 60_000))
  const templateName = item.template_name?.trim()
  const translatedTemplate = templateName ? t(templateName.toLocaleLowerCase()) : null
  const templateLabel = templateName
    ? translatedTemplate === templateName.toLocaleLowerCase() ? templateName : translatedTemplate
    : null
  const refusedCount = summary?.payment_refused_count ?? 0
  const activeSessions = summary?.active_sessions_count ?? 0

  return (
    <article className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg font-semibold text-slate-950">
              {item.employee_full_name || item.employee_email || t('managerShift.unknownEmployee')}
            </h3>
            {shift.cash_counted_at ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                {t('employeeShift.countingBadge')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
                {t('managerShift.open')}
              </span>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
            {templateLabel ? <span>{templateLabel}</span> : null}
            <span>{t('managerShift.openedAt', { time: formatTime(shift.opened_at) })}</span>
            <span className="inline-flex items-center gap-1">
              <Clock3 aria-hidden="true" className="size-3.5" />
              {t('common.durationHoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })}
            </span>
          </p>
        </div>
        <Link
          className="inline-flex min-h-10 shrink-0 items-center gap-1 self-start rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          to={getTenantRoutePath(`/admin/shifts/${shift.id}`, organizationSlug)}
        >
          {t('managerShift.details')}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      </header>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
        <div className="grid content-start gap-1 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-emerald-800">
            <Wallet aria-hidden="true" className="size-4" />
            {t('Ожидаемая касса')}
          </div>
          <div className="text-3xl font-bold tabular-nums text-emerald-800">{formatAzn(expectedCash)}</div>
          <p className="text-xs leading-5 text-slate-600">{t('employeeShift.expectedCashHint')}</p>
        </div>
        <div className="grid min-w-0 content-start">
          <CashLine label="Начальная наличность" value={formatAzn(openingCash)} />
          <CashLine label="Наличные" sign="+" value={formatAzn(cashSales)} />
          {Math.abs(otherCash) > 0.009 ? (
            <CashLine label="employeeShift.otherCash" sign="+" value={formatAzn(otherCash)} />
          ) : null}
          <div className="my-1 border-t border-slate-200" />
          <CashLine label="Ожидаемая касса" sign="=" value={formatAzn(expectedCash)} />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <CreditCard aria-hidden="true" className="size-4 text-slate-500" />
              {t('Картой')}
              <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500">
                {t('employeeShift.cardNotInCash')}
              </span>
            </span>
            <span className="font-semibold tabular-nums text-slate-950">{formatAzn(summary?.card_transfer_sales_total)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-sm">
        {[
          { icon: ReceiptText, label: 'Открытые заказы', value: summary?.open_orders_count ?? 0, tone: 'text-slate-950' },
          { icon: Timer, label: 'Активные сессии', value: activeSessions, tone: activeSessions > 0 ? 'text-amber-800' : 'text-slate-950' },
          { icon: AlertTriangle, label: 'Отказы', value: refusedCount, tone: refusedCount > 0 ? 'text-red-700' : 'text-slate-950' },
        ].map(({ icon: Icon, label, tone, value }) => (
          <div className="grid min-w-0 gap-1 rounded-md border border-slate-200 px-3 py-2" key={label}>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{t(label)}</span>
            </span>
            <span className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</span>
          </div>
        ))}
      </div>
    </article>
  )
}

/**
 * «Смена» для администратора клуба и владельца платформы без своей открытой смены:
 * открытые смены сотрудников вместе с кассой (сотрудник её не видит до подсчёта).
 */
export function ManagerShiftOverview({
  onOpenOwnShift,
  organizationId,
  organizationSlug,
}: {
  onOpenOwnShift?: (() => void) | undefined
  organizationId: string | null
  organizationSlug?: string | null | undefined
}) {
  const { t } = useI18n()
  const shiftsQuery = useOrganizationOpenShifts(organizationId, true)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(intervalId)
  }, [])

  const shifts = shiftsQuery.data ?? []

  return (
    <section className="grid content-start gap-3 self-start">
      <header className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-slate-950 sm:text-2xl">{t('managerShift.title')}</h2>
          <p className="mt-1 text-sm leading-5 text-slate-600">{t('managerShift.description')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="min-h-10"
            disabled={shiftsQuery.isFetching}
            onClick={() => void shiftsQuery.refetch()}
            type="button"
            variant="secondary"
          >
            {shiftsQuery.isFetching ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {t('managerShift.refresh')}
          </Button>
          {onOpenOwnShift ? (
            <Button className="min-h-10" onClick={onOpenOwnShift} type="button" variant="secondary">
              <Play className="size-4" />
              {t('managerShift.openOwnShift')}
            </Button>
          ) : null}
        </div>
      </header>

      {shiftsQuery.error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {shiftsQuery.error instanceof Error ? shiftsQuery.error.message : t('managerShift.loadError')}
        </div>
      ) : null}

      {shiftsQuery.isLoading ? (
        <div className="inline-flex min-h-28 items-center justify-center gap-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-600">
          <Loader2 className="size-4 animate-spin text-emerald-700" />
        </div>
      ) : shifts.length === 0 && !shiftsQuery.error ? (
        <div className="grid min-h-40 place-items-center rounded-lg border border-slate-200 bg-white px-5 text-center shadow-sm">
          <div className="grid max-w-md justify-items-center gap-2">
            <Clock3 aria-hidden="true" className="size-6 text-slate-400" />
            <h3 className="text-base font-semibold text-slate-950">{t('managerShift.emptyTitle')}</h3>
            <p className="text-sm leading-6 text-slate-600">{t('managerShift.emptyDescription')}</p>
            <Link
              className="text-sm font-medium text-emerald-700 hover:underline"
              to={getTenantRoutePath('/admin/shifts', organizationSlug)}
            >
              {t('managerShift.allShifts')}
            </Link>
          </div>
        </div>
      ) : (
        shifts.map((item) => (
          <OpenShiftCard item={item} key={item.shift.id} nowMs={nowMs} organizationSlug={organizationSlug} />
        ))
      )}
    </section>
  )
}
