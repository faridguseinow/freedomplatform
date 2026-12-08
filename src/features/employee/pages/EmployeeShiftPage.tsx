import { HelpLink } from '../../help/components/HelpLink'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { formatAzn } from './helpers/format'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Clock3,
  CreditCard,
  Info,
  Loader2,
  LogOut,
  Play,
  ReceiptText,
  RefreshCw,
  Save,
  Timer,
  Wallet,
  EyeOff,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { cn } from '../../../lib/utils/cn'
import { useShiftTemplates } from '../../shifts/shiftTemplatesApi'
import {
  useCurrentEmployeeShift,
  useEmployeeShiftMutations,
} from '../../shifts/shiftsApi'
import type { ShiftTemplateRow } from '../../../lib/supabase/database.types'
import { USER_ROLES } from '../../../types/roles'
import { ManagerShiftOverview } from '../components/ManagerShiftOverview'

const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))

const formatDuration = (openedAt: string | undefined, nowMs: number, t: (key: string, options?: Record<string, unknown>) => string) => {
  if (!openedAt || !nowMs) return '00:00'
  const minutes = Math.max(0, Math.floor((nowMs - new Date(openedAt).getTime()) / 60_000))
  const hours = Math.floor(minutes / 60)
  return t('common.durationHoursMinutes', { hours, minutes: minutes % 60 })
}

const isOpeningTemplateName = (name: string | null | undefined) => {
  const normalized = name?.trim().toLowerCase()
  return normalized === 'день открытия' || normalized === 'opening ceremony' || normalized === 'opening day'
}

const matchesShiftNumber = (template: ShiftTemplateRow, number: 1 | 2) => {
  const normalized = template.name.trim().toLowerCase()
  if (number === 1) {
    return /\b1\b/.test(normalized) || normalized.includes('birinci') || normalized.includes('первая') || normalized.includes('first')
  }
  return /\b2\b/.test(normalized) || normalized.includes('ikinci') || normalized.includes('вторая') || normalized.includes('second')
}

type ShiftMetricProps = {
  description?: string
  label: string
  value: string | number
  icon: typeof Clock3
  tone?: 'default' | 'green' | 'orange' | 'red'
}

type ShiftConfirmationAction = 'open' | 'close' | 'count'

const confirmationText: Record<ShiftConfirmationAction, { title: string; description: string; action: string }> = {
  open: {
    title: 'employeeShift.confirmOpenTitle',
    description: 'employeeShift.confirmOpenDescription',
    action: 'employeeShift.confirmOpenAction',
  },
  close: {
    title: 'employeeShift.confirmCloseTitle',
    description: 'employeeShift.confirmCloseDescription',
    action: 'employeeShift.confirmCloseAction',
  },
  count: {
    title: 'employeeShift.confirmCountTitle',
    description: 'employeeShift.confirmCountDescription',
    action: 'employeeShift.confirmCountAction',
  },
}

const confirmationIcon: Record<ShiftConfirmationAction, typeof Play> = {
  open: Play,
  close: Save,
  count: Calculator,
}

function ShiftConfirmationModal({
  action,
  isPending,
  onCancel,
  onConfirm,
}: {
  action: ShiftConfirmationAction
  isPending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useI18n()
  const text = confirmationText[action]
  const ActionIcon = confirmationIcon[action]
  const title = t(text.title)

  return (
    <Modal ariaLabel={title} onClose={isPending ? () => undefined : onCancel}>
      <section className="m-auto grid w-[calc(100%-2rem)] max-w-md gap-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-700">
            <AlertTriangle aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-slate-950">{title}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">{t(text.description)}</p>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button disabled={isPending} onClick={onCancel} type="button" variant="secondary">
            {t('employeeShift.cancelAction')}
          </Button>
          <Button disabled={isPending} onClick={onConfirm} type="button">
            {isPending ? <Loader2 className="size-4 animate-spin" /> : <ActionIcon className="size-4" />}
            {t(text.action)}
          </Button>
        </div>
      </section>
    </Modal>
  )
}

const metricToneClassName: Record<NonNullable<ShiftMetricProps['tone']>, string> = {
  default: 'border-slate-200 bg-white',
  green: 'border-emerald-200 bg-emerald-50',
  orange: 'border-amber-200 bg-amber-50',
  red: 'border-red-200 bg-red-50',
}

const metricValueClassName: Record<NonNullable<ShiftMetricProps['tone']>, string> = {
  default: 'text-slate-950',
  green: 'text-emerald-800',
  orange: 'text-amber-800',
  red: 'text-red-700',
}

const shiftRules = [
  'Система считает кассу по введённым данным. Работайте внимательно: проверяйте заказы, суммы, оплаты и остатки товара.',
  'Перед тем как принять оплату, обязательно проверьте итоговую сумму заказа и способ оплаты.',
  'Чаевые нельзя брать себе. Если клиент оставил чаевые, они обязательно записываются в системе и идут в кассу.',
  'Вся ответственность за кассу во время смены лежит на сотруднике, который открыл смену.',
  'Если в конце смены в кассе плюс, это тоже ошибка. Плюс не означает, что всё хорошо: значит где-то неверно записаны деньги, заказ или оплата.',
  'Если в кассе минус или плюс, обязательно сверяйте действия и пишите честный комментарий при закрытии смены.',
  'Нельзя давать в долг. Если клиент говорит, что оплатит в следующий раз, такой заказ нельзя закрывать как оплаченный.',
  'Открывая смену, вы подтверждаете, что прочитали правила, понимаете ответственность и будете работать строго по системе.',
]

function ShiftMetric({ description, icon: Icon, label, tone = 'default', value }: ShiftMetricProps) {
  const { t } = useI18n()
  return (
    <div className={cn('grid min-w-0 gap-2 rounded-lg border px-3 py-2.5', metricToneClassName[tone])}>
      <div className="flex min-w-0 items-start gap-1.5 text-xs font-medium leading-4 text-slate-500">
        <Icon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span className="min-w-0">{t(label)}</span>
        {description ? <MetricHint description={description} label={label} /> : null}
      </div>
      <div className={cn('text-2xl font-semibold leading-none tabular-nums', metricValueClassName[tone])}>{value}</div>
    </div>
  )
}

function MetricHint({ description, label }: { description: string; label: string }) {
  const { t } = useI18n()
  return (
    <div className="group relative ml-auto hidden shrink-0 sm:block">
      <button
        aria-label={`${t("ui.kak_schitaetsya_5d5b2b3")} ${t(label)}`}
        className="flex size-5 items-center justify-center rounded-full text-slate-400 outline-none hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-600"
        title={t(description)}
        type="button"
      >
        <Info aria-hidden="true" className="size-3.5" />
      </button>
      <div className="pointer-events-none absolute right-0 top-7 z-20 hidden w-64 rounded-md border border-slate-200 bg-white p-3 text-xs font-normal leading-5 text-slate-700 shadow-lg group-hover:block group-focus-within:block">
        {t(description)}
      </div>
    </div>
  )
}

function CashRow({
  label,
  sign,
  value,
}: {
  label: string
  sign?: '+' | '='
  value: string
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <span className="flex min-w-0 items-center gap-2 text-slate-600">
        <span className="w-3 shrink-0 text-center font-semibold text-slate-400">{sign ?? ''}</span>
        <span className="truncate">{t(label)}</span>
      </span>
      <span className="shrink-0 font-semibold tabular-nums text-slate-950">{value}</span>
    </div>
  )
}

export function EmployeeShiftPage() {
  const { currentOrganization, organizationId, profile, role, user } = useAuth()
  const { t } = useI18n()
  const navigate = useNavigate()
  const currentShiftQuery = useCurrentEmployeeShift(organizationId)
  const templatesQuery = useShiftTemplates(organizationId, true)
  const mutations = useEmployeeShiftMutations(organizationId)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [templateId, setTemplateId] = useState('')
  const [openingCash, setOpeningCash] = useState('')
  const [actualCashInput, setActualCashInput] = useState('')
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmationAction, setConfirmationAction] = useState<ShiftConfirmationAction | null>(null)
  // Администратор клуба и владелец платформы без своей смены видят смены сотрудников с кассой.
  const isManager = role === USER_ROLES.organizationAdmin || role === USER_ROLES.platformOwner
  const [showOwnShiftForm, setShowOwnShiftForm] = useState(false)
  const isDemoAccount =
    currentOrganization?.slug === 'demo' && user?.app_metadata.demo_account === true

  useEffect(() => {
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(intervalId)
  }, [])

  const payload = currentShiftQuery.data
  const shift = payload?.shift ?? null
  const summary = payload?.summary ?? null
  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data])
  // Сотруднику деньги смены сервер не отдаёт, пока он не нажал «Посчитать кассу».
  // После нажатия смена закрывается: деньги видны (и после перезагрузки), рабочее место заблокировано.
  const cashHidden = payload?.cash_hidden === true
  const countingStartedAt = shift?.cash_counted_at ?? null
  const cashSummary = summary
  const cashVisible = !cashHidden && cashSummary !== null
  const expectedCash = cashSummary?.expected_cash_amount ?? shift?.expected_cash_amount ?? 0
  const parsedActualCash = Number(actualCashInput)
  const actualCash = actualCashInput !== '' && Number.isFinite(parsedActualCash) ? parsedActualCash : null
  const variance = actualCash === null ? 0 : actualCash - expectedCash
  const hasVariance = actualCash !== null && Math.abs(variance) > 0.009
  const closeCommentRequired = hasVariance && !comment.trim()
  const closeDisabled = mutations.close.isPending || closeCommentRequired || !cashVisible
  const shiftChoices = useMemo(() => {
    const regularTemplates = templates.filter((template) => template.is_active && !isOpeningTemplateName(template.name))
    const first = regularTemplates.find((template) => matchesShiftNumber(template, 1)) ?? regularTemplates[0] ?? null
    const second =
      regularTemplates.find((template) => template.id !== first?.id && matchesShiftNumber(template, 2)) ??
      regularTemplates.find((template) => template.id !== first?.id) ??
      null

    return [
      { number: 1 as const, label: 'Первая смена', template: first },
      { number: 2 as const, label: 'Вторая смена', template: second },
    ]
  }, [templates])
  const defaultTemplateId = useMemo(() => shiftChoices[0]?.template?.id ?? '', [shiftChoices])
  const selectedTemplateId = templateId || defaultTemplateId

  const runAction = async (action: () => Promise<unknown>) => {
    setError(null)
    try {
      await action()
      return true
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Операция не выполнена.')
      return false
    }
  }

  const countCash = () => runAction(() => mutations.countCash.mutateAsync())

  const refreshCash = () => runAction(() => currentShiftQuery.refetch())

  // Если за время подсчёта ожидаемая сумма изменилась (например, администратор принял оплату),
  // показываем новую и не закрываем смену по старой цифре.
  const confirmCloseWithFreshCount = async () => {
    if (!countingStartedAt) {
      setConfirmationAction('close')
      return
    }
    const previousExpected = summary?.expected_cash_amount ?? 0
    let freshExpected = previousExpected
    const succeeded = await runAction(async () => {
      const result = await currentShiftQuery.refetch()
      if (result.error) throw result.error
      freshExpected = result.data?.summary?.expected_cash_amount ?? previousExpected
    })
    if (!succeeded) return
    if (Math.abs(freshExpected - previousExpected) > 0.009) {
      setError(t('employeeShift.cashChangedAfterCount'))
      return
    }
    setConfirmationAction('close')
  }

  const confirmShiftAction = async () => {
    if (!confirmationAction) return

    const succeeded = confirmationAction === 'count'
      ? await countCash()
      : confirmationAction === 'open'
      ? await runAction(() =>
          mutations.open.mutateAsync({
            shiftTemplateId: selectedTemplateId,
            openingCashAmount: Number(openingCash),
          }),
        )
      : await runAction(() =>
          mutations.close.mutateAsync({
            actualCashAmount: actualCash ?? 0,
            comment: comment || null,
            handoverCashAmount: actualCash ?? 0,
          }),
        )

    if (succeeded) {
      setConfirmationAction(null)
      if (confirmationAction === 'open') {
        navigate(getTenantRoutePath('/employee', currentOrganization?.slug), { replace: true })
      }
    }
  }

  if (currentShiftQuery.isLoading) {
    return (
      <div className="inline-flex min-h-28 items-center justify-center gap-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-600">
        <Loader2 className="size-4 animate-spin text-emerald-700" /> Загрузка смены
      </div>
    )
  }

  if (!shift) {
    if (isManager && !showOwnShiftForm) {
      return (
        <ManagerShiftOverview
          onOpenOwnShift={role === USER_ROLES.organizationAdmin ? () => setShowOwnShiftForm(true) : undefined}
          organizationId={organizationId}
          organizationSlug={currentOrganization?.slug}
        />
      )
    }

    if (isDemoAccount) {
      return (
        <section className="grid min-h-64 place-items-center rounded-lg border border-emerald-200 bg-emerald-50 px-5 text-center shadow-sm">
          <div className="grid max-w-lg justify-items-center gap-3">
            <span className="grid size-12 place-items-center rounded-full bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-100">
              <Loader2 aria-hidden="true" className="size-6 animate-spin" />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-emerald-950">{t('demo.shift.preparingTitle')}</h2>
              <p className="mt-1 text-sm leading-6 text-emerald-900/75">
                {t('demo.shift.preparingDescription')}
              </p>
            </div>
          </div>
        </section>
      )
    }

    return (
      <>
      <section className="grid content-start gap-3">
        {isManager ? (
          <Button className="min-h-10 justify-self-start" onClick={() => setShowOwnShiftForm(false)} type="button" variant="secondary">
            <ArrowLeft className="size-4" />
            {t('managerShift.backToClubShifts')}
          </Button>
        ) : null}
        {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

        <form
          className="grid gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm lg:grid-cols-[minmax(220px,1fr)_minmax(280px,360px)_minmax(180px,240px)_auto] lg:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            if (!selectedTemplateId) {
              setError('Выберите первую или вторую смену.')
              return
            }
            setConfirmationAction('open')
          }}
        >
          <header className="min-w-0 self-center lg:pb-1">
            <h2 className="text-xl font-semibold text-slate-950">Открыть смену<HelpLink audience="employee" section="openShift" /></h2>
            <p className="mt-1 truncate text-sm leading-5 text-slate-600">
              {currentOrganization?.name ?? 'Организация'} · {new Date().toLocaleString(getCurrentLocale())}
            </p>
          </header>
          <div className="grid gap-1.5 text-sm font-medium text-slate-700">
            <span>Смена</span>
            <div className="grid grid-cols-2 gap-2">
              {shiftChoices.map((choice) => {
                const isSelected = selectedTemplateId === choice.template?.id
                return (
                  <button
                    className={cn(
                      'grid min-h-14 content-center rounded-md border px-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                      isSelected
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-emerald-200 hover:bg-emerald-50/40',
                    )}
                    disabled={!choice.template}
                    key={choice.number}
                    onClick={() => setTemplateId(choice.template?.id ?? '')}
                    type="button"
                  >
                    <span className="text-base font-semibold">{choice.number}</span>
                    <span className="text-xs font-medium">{t(choice.label)}</span>
                  </button>
                )
              })}
            </div>
            {!shiftChoices.some((choice) => choice.template) && !templatesQuery.isLoading ? (
              <span className="text-xs font-normal text-red-700">Активные шаблоны смен не найдены.</span>
            ) : null}
          </div>
          <Input
            id="opening_cash"
            label={t('employeeShift.enterAmount')}
            min={0}
            onChange={(event) => setOpeningCash(event.target.value)}
            step="0.01"
            type="number"
            value={openingCash}
          />
          <Button className="whitespace-nowrap lg:min-h-11" disabled={mutations.open.isPending || !selectedTemplateId} type="submit">
            {mutations.open.isPending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            Открыть смену
          </Button>
        </form>
        <section className="rounded-lg border border-amber-200 bg-white shadow-sm">
          <div className="border-b border-amber-100 bg-amber-50 px-4 py-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-950">{t("ui.pravila_kassy_b2f6e94")}</h3>
                <p className="mt-1 text-sm leading-5 text-slate-700">
                  {t("ui.pered_otkrytiem_smeny_sotrudnik_obyazan_prochitat_i__6a28e1d")}
                </p>
              </div>
            </div>
          </div>
          <ol className="grid gap-0 px-4 py-2">
            {shiftRules.map((rule, index) => (
              <li className="grid grid-cols-[2rem_1fr] gap-2 border-b border-slate-100 py-3 last:border-b-0" key={rule}>
                <span className="flex size-7 items-center justify-center rounded-md bg-slate-100 text-sm font-semibold text-slate-700">
                  {index + 1}
                </span>
                <p className="text-sm leading-6 text-slate-800">{t(rule)}</p>
              </li>
            ))}
          </ol>
        </section>
      </section>
      {confirmationAction ? (
        <ShiftConfirmationModal
          action={confirmationAction}
          isPending={mutations.open.isPending || mutations.close.isPending || mutations.countCash.isPending}
          onCancel={() => setConfirmationAction(null)}
          onConfirm={() => void confirmShiftAction()}
        />
      ) : null}
      </>
    )
  }

  const openingCashAmount = shift.opening_cash_amount ?? 0
  const cashSales = cashSummary?.cash_sales_total ?? 0
  const otherCash = expectedCash - openingCashAmount - cashSales
  const hasOtherCash = Math.abs(otherCash) > 0.009
  const activeSessions = summary?.active_sessions_count ?? 0
  const refusedCount = summary?.payment_refused_count ?? 0
  const varianceTone = actualCash === null ? 'idle' : !hasVariance ? 'ok' : variance < 0 ? 'short' : 'over'

  return (
    <>
    <section className="grid content-start gap-3 self-start">
      <header className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-slate-950 sm:text-2xl">Моя смена<HelpLink audience="employee" section="closeShift" /></h2>
            {countingStartedAt ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                {t('employeeShift.countingBadge')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
                Открыта
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-sm text-slate-600">
            {profile?.full_name ?? profile?.email} · {formatDateTime(shift.opened_at)}
          </p>
        </div>
        <div className="flex items-center gap-2 self-start rounded-md border border-slate-200 bg-slate-50 px-3 py-2 sm:self-auto">
          <Clock3 aria-hidden="true" className="size-4 text-slate-500" />
          <div>
            <div className="text-[11px] font-medium uppercase text-slate-500">Длительность</div>
            <div className="text-base font-semibold tabular-nums text-slate-950">
              {formatDuration(shift.opened_at, nowMs, t)}
            </div>
          </div>
        </div>
      </header>

      {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      <section className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid min-w-0 content-start gap-3 xl:col-start-1 xl:row-start-1">
          {cashVisible ? (
            <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
              <div className="grid content-start gap-1 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase text-emerald-800">
                  <Wallet aria-hidden="true" className="size-4" />
                  Ожидаемая касса
                </div>
                <div className="text-3xl font-bold tabular-nums text-emerald-800 sm:text-4xl">{formatAzn(expectedCash)}</div>
                <p className="text-xs leading-5 text-slate-600">{t('employeeShift.expectedCashHint')}</p>
              </div>
              <div className="grid min-w-0 content-start">
                <CashRow label="Начальная наличность" value={formatAzn(openingCashAmount)} />
                <CashRow label="Наличные" sign="+" value={formatAzn(cashSales)} />
                {hasOtherCash ? (
                  <CashRow label="employeeShift.otherCash" sign="+" value={formatAzn(otherCash)} />
                ) : null}
                <div className="my-1 border-t border-slate-200" />
                <CashRow label="Ожидаемая касса" sign="=" value={formatAzn(expectedCash)} />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <CreditCard aria-hidden="true" className="size-4 text-slate-500" />
                    {t('Картой')}
                    <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500">
                      {t('employeeShift.cardNotInCash')}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-slate-950">{formatAzn(cashSummary?.card_transfer_sales_total)}</span>
                </div>
                {countingStartedAt ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs leading-5 text-slate-500">
                    <span className="min-w-0">
                      {t('employeeShift.countedAt', {
                        time: new Intl.DateTimeFormat(getCurrentLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(countingStartedAt)),
                      })}
                    </span>
                    <Button
                      disabled={currentShiftQuery.isFetching}
                      onClick={() => void refreshCash()}
                      className="min-h-8 px-3 py-1 text-xs"
                      type="button"
                      variant="secondary"
                    >
                      {currentShiftQuery.isFetching ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw className="size-4" />
                      )}
                      {t('employeeShift.recountCash')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
                <EyeOff aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-950">{t('employeeShift.cashHiddenTitle')}</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">{t('employeeShift.cashHiddenDescription')}</p>
              </div>
            </section>
          )}

          <div className="grid grid-cols-3 gap-2">
            <ShiftMetric
              description="Количество заказов организации, которые ещё открыты или ожидают оплату. При закрытии смены они переходят в передачу следующей смене."
              icon={ReceiptText}
              label="Открытые заказы"
              value={summary?.open_orders_count ?? 0}
            />
            <ShiftMetric
              description="Количество таймерных сессий, которые сейчас продолжаются. При закрытии смены они переходят в передачу следующей смене."
              icon={Timer}
              label="Активные сессии"
              tone={activeSessions > 0 ? 'orange' : 'default'}
              value={activeSessions}
            />
            <ShiftMetric
              description="Количество заказов, закрытых в этой смене как отказ от оплаты. Если число больше нуля, администратору нужно проверить причину."
              icon={AlertTriangle}
              label="Отказы"
              tone={refusedCount > 0 ? 'red' : 'default'}
              value={refusedCount}
            />
          </div>
        </div>

        <div className="order-last grid min-w-0 content-start gap-3 xl:order-none xl:col-start-1 xl:row-start-2">

          {isDemoAccount ? (
            <section className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-950 shadow-sm">
              <div className="flex items-start gap-3">
                <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-emerald-700" />
                <div>
                  <h3 className="font-semibold">{t('demo.shift.readyTitle')}</h3>
                  <p className="mt-1 text-emerald-900/80">{t('demo.shift.readyDescription')}</p>
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-950">{t("ui.instruktsiya_zakrytiya_smeny_9c23dca")}</h3>
              <ol className="mt-3 grid gap-2.5 text-sm leading-5 text-slate-700">
                {[
                  ...(cashHidden ? ['employeeShift.stepCountCash'] : []),
                  "ui.pereschitayte_realnye_nalichnye_v_kasse_9518776",
                  "ui.vvedite_etu_summu_v_pole_fakticheskaya_nalichnost_a7d1a85",
                  "ui.sravnite_fakticheskuyu_summu_s_ozhidaemoy_kassoy_4ba42ca",
                  "ui.esli_summy_sovpadayut_smenu_mozhno_zakryt_bez_kommen_10dcacd",
                  "ui.esli_est_rashozhdenie_obyazatelno_napishite_korotkiy_57254e5",
                  "ui.nazhmite_zavershit_smenu_otkrytye_zakazy_i_aktivnye__bf5d6f4",
                ].map((key, index) => (
                  <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-2.5" key={key}>
                    <span className="grid size-6 place-items-center rounded-full border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      {index + 1}
                    </span>
                    <span className="pt-0.5">{t(key)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {shift.status !== 'open' ? (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
              <LogOut className="mb-2 size-5 text-slate-400" />
              Смена завершена. Рабочее место заблокировано до открытия новой смены.
            </div>
          ) : null}
        </div>

        {isDemoAccount ? (
          <aside className="grid content-start gap-4 self-start rounded-lg border border-slate-200 bg-white p-4 shadow-sm xl:col-start-2 xl:row-span-2 xl:row-start-1">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-950">
              <Clock3 aria-hidden="true" className="size-5 text-emerald-700" />
              {t('demo.shift.howItWorksTitle')}
            </div>
            <div className="grid gap-3 text-sm leading-6 text-slate-700">
              <p>{t('demo.shift.realProjectDescription')}</p>
              <p>{t('demo.shift.demoDescription')}</p>
            </div>
            <div className="rounded-md bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
              {t('demo.shift.resetDescription')}
            </div>
          </aside>
        ) : (
          <form
            className="grid content-start gap-4 self-start rounded-lg border border-slate-200 bg-white p-4 shadow-sm xl:sticky xl:top-3 xl:col-start-2 xl:row-span-2 xl:row-start-1"
            onSubmit={(event) => {
              event.preventDefault()
              if (actualCash === null) {
                return
              }
              if (closeDisabled) {
                setError('При расхождении укажите комментарий.')
                return
              }
              void confirmCloseWithFreshCount()
            }}
          >
            <div className="flex items-center gap-2 text-base font-semibold text-slate-950">
              <Save aria-hidden="true" className="size-5 text-emerald-700" /> Завершить смену
            </div>

            {cashVisible ? (
              <>
                <div className="grid gap-1.5">
                  <Input
                    className="h-12 text-lg font-semibold tabular-nums"
                    id="actual_cash"
                    inputMode="decimal"
                    label="Фактическая наличность"
                    min={0}
                    onChange={(event) => setActualCashInput(event.target.value)}
                    required
                    step="0.01"
                    suffix={getCurrencySymbol()}
                    type="number"
                    value={actualCashInput}
                  />
                  <span className="text-xs leading-5 text-slate-500">{t('employeeShift.enterActualHint')}</span>
                </div>

                <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-slate-200 text-center">
                  <div className="grid gap-1 bg-slate-50 px-2 py-2.5">
                    <span className="text-[11px] font-medium uppercase text-slate-500">Ожидается</span>
                    <strong className="text-sm tabular-nums text-slate-950">{formatAzn(expectedCash)}</strong>
                  </div>
                  <div className="grid gap-1 border-x border-slate-200 bg-slate-50 px-2 py-2.5">
                    <span className="text-[11px] font-medium uppercase text-slate-500">{t('employeeShift.actual')}</span>
                    <strong className="text-sm tabular-nums text-slate-950">{actualCash === null ? '—' : formatAzn(actualCash)}</strong>
                  </div>
                  <div
                    className={cn(
                      'grid gap-1 px-2 py-2.5',
                      varianceTone === 'ok' && 'bg-success-50',
                      varianceTone === 'short' && 'bg-red-50',
                      varianceTone === 'over' && 'bg-amber-50',
                      varianceTone === 'idle' && 'bg-slate-50',
                    )}
                  >
                    <span className="text-[11px] font-medium uppercase text-slate-500">{t('employeeShift.difference')}</span>
                    <strong
                      className={cn(
                        'text-sm tabular-nums',
                        varianceTone === 'ok' && 'text-success-800',
                        varianceTone === 'short' && 'text-red-700',
                        varianceTone === 'over' && 'text-amber-800',
                        varianceTone === 'idle' && 'text-slate-500',
                      )}
                    >
                      {varianceTone === 'idle'
                        ? '—'
                        : varianceTone === 'ok'
                          ? t('employeeShift.matches')
                          : `${variance > 0 ? '+' : ''}${formatAzn(variance)}`}
                    </strong>
                  </div>
                </div>

                {varianceTone === 'short' || varianceTone === 'over' ? (
                  <div
                    className={cn(
                      'flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-5',
                      varianceTone === 'short' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900',
                    )}
                  >
                    <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {t(varianceTone === 'short' ? 'employeeShift.shortageHint' : 'employeeShift.surplusHint')}
                    </span>
                  </div>
                ) : null}

                <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                  <span>
                    Комментарий{' '}
                    {hasVariance ? <span className="text-red-700">*</span> : <span className="font-normal text-slate-500">({t('employeeShift.optional')})</span>}
                  </span>
                  <textarea
                    className={cn(
                      'min-h-20 rounded-md border bg-white px-3 py-2 text-sm text-slate-950 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15',
                      closeCommentRequired ? 'border-red-300' : 'border-slate-200',
                    )}
                    onChange={(event) => setComment(event.target.value)}
                    value={comment}
                  />
                </label>

                <Button className="min-h-12 text-base" disabled={closeDisabled || actualCash === null || currentShiftQuery.isFetching} type="submit">
                  {mutations.close.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  Завершить смену
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm leading-6 text-slate-600">{t('employeeShift.countCashHint')}</p>
                <Button
                  className="min-h-12 text-base"
                  disabled={mutations.countCash.isPending}
                  onClick={() => setConfirmationAction('count')}
                  type="button"
                >
                  {mutations.countCash.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Calculator className="size-4" />
                  )}
                  {t('employeeShift.countCashAction')}
                </Button>
              </>
            )}
            <p className="text-xs leading-5 text-slate-500">
              Открытые заказы и активные сессии уйдут в передачу следующей смене.
            </p>
          </form>
        )}
      </section>
    </section>
    {confirmationAction ? (
      <ShiftConfirmationModal
        action={confirmationAction}
        isPending={mutations.open.isPending || mutations.close.isPending || mutations.countCash.isPending}
        onCancel={() => setConfirmationAction(null)}
        onConfirm={() => void confirmShiftAction()}
      />
    ) : null}
    </>
  )
}
