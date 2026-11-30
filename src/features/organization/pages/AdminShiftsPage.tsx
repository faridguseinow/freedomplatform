import { HelpLink } from '../../help/components/HelpLink'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { Archive, ChevronRight, Clock, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { useI18n } from '../../../lib/i18n/I18nContext'
import type { AdminShiftReportRow } from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { getCurrentFinancialCycle } from '../../finance/financialCycle'
import { todayDate } from '../../finance/financeApi'
import { useFinancialPeriods } from '../../finance/financialPeriodsApi'
import { shiftStatusLabel, useAdminShifts } from '../../shifts/shiftsApi'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { FilterMenu } from '../../../components/ui/FilterMenu'
import type { ShiftStatus } from '../../../lib/supabase/database.types'

const formatMoney = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2 }).format(value ?? 0) + ' ' + getCurrencySymbol()

const shiftRevenue = (shift: AdminShiftReportRow) =>
  Number(shift.cash_sales_total ?? 0) + Number(shift.card_transfer_sales_total ?? 0)

const formatTime = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(getCurrentLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(value))
    : null

// Browsers lack Azerbaijani month names, so Azerbaijani uses our catalogs.
const formatDayLabel = (date: string, t: (key: string) => string) => {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number)
  const value = new Date(year, month - 1, day)
  const locale = getCurrentLocale()
  if (!locale.toLowerCase().startsWith('az')) {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long' }).format(value)
  }
  const weekday = value.getDay()
  return `${day} ${t(`finance.month.${String(month).padStart(2, '0')}`)}, ${t(`shifts.weekday.${weekday}`)}`
}

const statusAccent: Record<ShiftStatus, string> = {
  open: 'bg-emerald-500',
  closing: 'bg-amber-500',
  closed: 'bg-slate-300',
  force_closed: 'bg-red-400',
}

const statusPill: Record<ShiftStatus, string> = {
  open: 'bg-emerald-50 text-emerald-800',
  closing: 'bg-amber-50 text-amber-800',
  closed: 'bg-slate-100 text-slate-600',
  force_closed: 'bg-red-50 text-red-700',
}

const statusFilters = ['all', 'open', 'closed'] as const
type StatusFilter = (typeof statusFilters)[number]
const varianceFilters = ['all', 'variance'] as const
type VarianceFilter = (typeof varianceFilters)[number]

export function AdminShiftsPage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  const shiftsQuery = useAdminShifts(organizationId, 'all')
  const periodsQuery = useFinancialPeriods(organizationId)
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [varianceFilter, setVarianceFilter] = useState<VarianceFilter>('all')
  const shifts = useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const visibleShifts = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return shifts.filter((shift) => {
      if (statusFilter === 'open' && !(shift.status === 'open' || shift.status === 'closing')) return false
      if (statusFilter === 'closed' && !(shift.status === 'closed' || shift.status === 'force_closed')) return false
      if (varianceFilter === 'variance' && !Number(shift.cash_variance ?? 0)) return false
      if (!needle) return true
      return [shift.shift_template_name, shift.employee_full_name, shift.employee_email, shift.business_date]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [search, shifts, statusFilter, varianceFilter])
  const dayGroups = useMemo(() => {
    const groups = new Map<string, AdminShiftReportRow[]>()
    visibleShifts.forEach((shift) => {
      const group = groups.get(shift.business_date) ?? []
      group.push(shift)
      groups.set(shift.business_date, group)
    })

    return [...groups.entries()].map(([date, dayShifts]) => ({
      date,
      shifts: [...dayShifts].sort((first, second) =>
        new Date(first.opened_at).getTime() - new Date(second.opened_at).getTime()),
    }))
  }, [visibleShifts])
  const finalizedPeriods = useMemo(
    () => (periodsQuery.data ?? []).filter((period) => period.status === 'approved' || period.status === 'locked'),
    [periodsQuery.data],
  )
  const periodGroups = useMemo(
    () => finalizedPeriods.map((period) => {
      const groups = dayGroups.filter((group) =>
        group.date >= period.period_start && group.date <= period.period_end)
      return {
        groups,
        period,
        shiftsCount: groups.reduce((sum, group) => sum + group.shifts.length, 0),
        totalRevenue: groups.reduce((sum, group) => sum + group.shifts.reduce(
          (daySum, shift) => daySum + shiftRevenue(shift),
          0,
        ), 0),
      }
    }),
    [dayGroups, finalizedPeriods],
  )
  const currentDayGroups = useMemo(
    () => dayGroups.filter((group) => !finalizedPeriods.some((period) =>
      group.date >= period.period_start && group.date <= period.period_end)),
    [dayGroups, finalizedPeriods],
  )
  const currentCycle = useMemo(
    () => getCurrentFinancialCycle(periodsQuery.data ?? [], todayDate()),
    [periodsQuery.data],
  )
  const selectedPeriod = periodGroups.find(({ period }) => period.id === selectedPeriodId) ?? null
  const buildAdminPath = (path: string) =>
    getTenantRoutePath(path, currentOrganization?.slug)
  const getShiftTemplateName = (shift: AdminShiftReportRow) => {
    const name = shift.shift_template_name?.trim()
    if (!name) return t("ui.bez_shablona_2e1a5ce")
    const translatedName = t(name.toLocaleLowerCase())
    return translatedName === name.toLocaleLowerCase() ? name : translatedName
  }
  const currentShiftCount = currentDayGroups.reduce((sum, group) => sum + group.shifts.length, 0)
  const currentRevenue = currentDayGroups.reduce(
    (sum, group) => sum + group.shifts.reduce((daySum, shift) => daySum + shiftRevenue(shift), 0),
    0,
  )

  type ShiftDayGroup = (typeof dayGroups)[number]

  const renderShift = (shift: AdminShiftReportRow) => {
    const variance = Number(shift.cash_variance ?? 0)
    const opened = formatTime(shift.opened_at)
    const closed = formatTime(shift.closed_at)
    return (
      <Link
        className="relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 overflow-hidden rounded-lg border border-slate-200 bg-white py-2.5 pl-4 pr-2 shadow-sm transition-colors hover:border-emerald-200 active:bg-slate-50 lg:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem_8rem_auto]"
        key={shift.id}
        to={buildAdminPath(`/admin/shifts/${shift.id}`)}
      >
        <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', statusAccent[shift.status])} />
        <div className="min-w-0">
          <h4 className="flex min-w-0 items-baseline gap-1.5 text-[15px] font-semibold text-slate-950">
            <span className="truncate">{shift.employee_full_name || shift.employee_email || getShiftTemplateName(shift)}</span>
          </h4>
          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
            <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold', statusPill[shift.status])}>
              {t(shiftStatusLabel[shift.status])}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
              <Clock aria-hidden="true" className="size-3" />
              {opened}{closed ? `–${closed}` : ''}
            </span>
            <span className="truncate">· {getShiftTemplateName(shift)}</span>
          </p>
        </div>
        <div className="hidden text-right lg:block">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t('shifts.cashShort')}</p>
          <p className="text-sm font-medium tabular-nums text-slate-800">{formatMoney(shift.cash_sales_total)}</p>
        </div>
        <div className="hidden text-right lg:block">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t('shifts.cardShort')}</p>
          <p className="text-sm font-medium tabular-nums text-slate-800">{formatMoney(shift.card_transfer_sales_total)}</p>
        </div>
        <div className="hidden text-right lg:block">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t('shifts.varianceShort')}</p>
          <p className={cn(
            'text-sm font-medium tabular-nums',
            variance < 0 ? 'text-red-700' : variance > 0 ? 'text-amber-700' : 'text-slate-400',
          )}>
            {variance > 0 ? '+' : ''}{formatMoney(variance)}
          </p>
        </div>
        <div className="text-right">
          <p className="hidden text-[11px] font-semibold uppercase text-slate-400 lg:block">{t('shifts.revenueShort')}</p>
          <p className="whitespace-nowrap text-[15px] font-semibold tabular-nums text-slate-950">{formatMoney(shiftRevenue(shift))}</p>
          {variance ? (
            <p className={cn(
              'mt-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums lg:hidden',
              variance < 0 ? 'text-red-700' : 'text-amber-700',
            )}>
              {variance < 0 ? t('shifts.shortage') : t('shifts.overage')} {formatMoney(Math.abs(variance))}
            </p>
          ) : null}
        </div>
        <ChevronRight aria-hidden="true" className="size-4 text-slate-400" />
      </Link>
    )
  }

  const renderGroups = (groups: ShiftDayGroup[]) => (
    <div className="grid gap-4">
      {groups.map((group) => {
        const dayRevenue = group.shifts.reduce((sum, shift) => sum + shiftRevenue(shift), 0)
        return (
          <section className="grid gap-2" key={group.date}>
            <header className="flex items-baseline justify-between gap-3 px-1">
              <h4 className="min-w-0 truncate text-sm font-semibold text-slate-700">
                {formatDayLabel(group.date, t)}
                <span className="ml-2 text-xs font-medium normal-case text-slate-400">
                  {t('shifts.shiftsInPeriod', { count: group.shifts.length })}
                </span>
              </h4>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-success-800">{formatMoney(dayRevenue)}</span>
            </header>
            <div className="grid gap-2">{group.shifts.map(renderShift)}</div>
          </section>
        )
      })}
    </div>
  )

  const activeFilterGroups = [
    {
      key: 'status',
      label: t("ui.status_f7f293b"),
      defaultValue: 'all',
      value: statusFilter,
      options: statusFilters.map((item) => ({
        value: item,
        label: item === 'all' ? t("ui.vse_fd08da7") : item === 'open' ? t('shifts.filterOpen') : t('shifts.filterClosed'),
      })),
    },
    {
      key: 'variance',
      label: t('shifts.varianceShort'),
      defaultValue: 'all',
      value: varianceFilter,
      options: varianceFilters.map((item) => ({
        value: item,
        label: item === 'all' ? t("ui.vse_fd08da7") : t('shifts.filterWithVariance'),
      })),
    },
  ]

  return (
    <section className="grid gap-4">
      <header className="grid gap-2">
        <h2 className="text-2xl font-semibold text-slate-950 sm:text-3xl">{t("ui.smeny_415748c")}<HelpLink section="shifts" /></h2>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          {t("ui.kassovaya_otvetstvennost_zakrytiya_rashozhdeniya_i_p_3578077")}
        </p>
      </header>

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t("ui.poisk_6433b52")}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('shifts.searchPlaceholder')}
            type="search"
            value={search}
          />
        </label>
        <FilterMenu
          groups={activeFilterGroups}
          onApply={(values) => {
            setStatusFilter((statusFilters as readonly string[]).includes(values.status ?? '') ? values.status as StatusFilter : 'all')
            setVarianceFilter(values.variance === 'variance' ? 'variance' : 'all')
          }}
        />
      </div>

      {shiftsQuery.isLoading ? (
        <SkeletonList />
      ) : null}

      <section className="grid gap-3">
        <div className="flex items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-950">{t('shifts.currentPeriod')}</h3>
            <p className="text-xs text-slate-500 tabular-nums">{currentCycle.start} — {currentCycle.end}</p>
            <p className="mt-0.5 text-xs font-medium text-slate-600">{t('shifts.shiftsInPeriod', { count: currentShiftCount })}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[11px] font-semibold uppercase text-slate-400">{t('shifts.totalRevenue')}</p>
            <p className="text-lg font-semibold tabular-nums text-success-800">{formatMoney(currentRevenue)}</p>
          </div>
        </div>
        {currentDayGroups.length ? renderGroups(currentDayGroups) : null}

        {!shiftsQuery.isLoading && currentDayGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-600">
            {t("ui.smeny_ne_naydeny_6a589a1")}
          </div>
        ) : null}
      </section>

      <details className="shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-slate-900">
          <span className="inline-flex items-center gap-2">
            <Archive className="size-4 text-slate-500" />
            {t('shifts.archive')}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{periodGroups.length}</span>
        </summary>
        <div className="grid max-h-48 gap-2 overflow-y-auto border-t border-slate-100 p-3 overscroll-contain">
          {periodGroups.length ? periodGroups.map(({ period, shiftsCount, totalRevenue }) => (
            <button
              className="flex w-full items-center justify-between gap-4 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-left hover:border-emerald-200 hover:bg-emerald-50"
              key={period.id}
              onClick={() => setSelectedPeriodId(period.id)}
              type="button"
            >
              <span>
                <span className="block font-semibold text-slate-950">{period.period_start} — {period.period_end}</span>
                <span className="mt-1 block text-xs text-slate-500">{t('shifts.shiftsInPeriod', { count: shiftsCount })}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm font-semibold text-success-800">{formatMoney(totalRevenue)}</span>
                <span className="mt-1 block text-xs text-slate-500">{t('shifts.closedPeriod')}</span>
              </span>
            </button>
          )) : (
            <p className="px-1 py-2 text-sm text-slate-500">{t('shifts.noArchivedPeriods')}</p>
          )}
        </div>
      </details>

      {selectedPeriod ? (
        <Modal onClose={() => setSelectedPeriodId(null)}>
          <div className="flex h-[min(90svh,56rem)] w-full max-w-4xl flex-col gap-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 shadow-xl sm:p-5">
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t('shifts.closedPeriod')}</h3>
                <p className="mt-1 text-sm text-slate-600">{selectedPeriod.period.period_start} — {selectedPeriod.period.period_end}</p>
              </div>
              <ModalCloseButton
                aria-label={t('Закрыть')}
                className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                onClick={() => setSelectedPeriodId(null)}
                type="button"
              >
                <X className="size-4" />
              </ModalCloseButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {selectedPeriod.groups.length ? renderGroups(selectedPeriod.groups) : (
                <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
                  {t("ui.smeny_ne_naydeny_6a589a1")}
                </div>
              )}
            </div>
          </div>
        </Modal>
      ) : null}

    </section>
  )
}
