import { Banknote, Link2, Loader2, Settings, Wallet, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { BackLink } from '../../../components/ui/BackLink'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { EmptyState } from '../../../components/common/EmptyState'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getCurrencySymbol } from '../../../lib/money/currency'
import type { FinancePaymentMethod, ShiftTemplateRow } from '../../../lib/supabase/database.types'
import { todayDate } from '../../finance/financeApi'
import { formatPaymentMonth, money } from '../../finance/paymentMonths'
import { SalaryShiftFields } from '../components/SalaryShiftFields'
import {
  currentMonth,
  salaryForMonth,
  salaryMonthOption,
  salaryMonths,
  useSalaryMutations,
  useSalaryOverview,
  useSalaryPicker,
  useSalaryShifts,
  type SalaryOverview,
  type UnassignedSalaryExpense,
} from '../salaryApi'

const methodKeys: Record<FinancePaymentMethod, string> = {
  cash: 'Наличные',
  card_transfer: 'Карта',
  bank_transfer: 'Банк',
  other: 'Другое',
}

/** 2026-12-08 → 08.12.26, как в списке расходов. */
const formatDate = (value: string) => {
  const [year = '', month = '', day = ''] = value.slice(0, 10).split('-')
  return `${day}.${month}.${year.slice(2)}`
}

type Dialog =
  | { kind: 'settings'; shift: ShiftTemplateRow }
  | { kind: 'pay'; shift: ShiftTemplateRow }
  | { kind: 'assign'; expense: UnassignedSalaryExpense }

function SalaryDialog({
  children,
  isPending,
  onClose,
  onSubmit,
  submitDisabled = false,
  submitLabel,
  title,
}: {
  children: ReactNode
  isPending: boolean
  onClose: () => void
  onSubmit: (form: FormData) => Promise<unknown>
  submitDisabled?: boolean
  submitLabel: string
  title: string
}) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const close = isPending ? () => undefined : onClose

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isPending || submitDisabled) return
    setError(null)
    try {
      await onSubmit(new FormData(event.currentTarget))
      onClose()
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : t('finance.expenseSaveFailed'))
    }
  }

  return (
    <Modal ariaLabel={title} onClose={close}>
      <form
        className="grid max-h-[calc(100svh-3rem)] w-full max-w-2xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
        onSubmit={handleSubmit}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-semibold text-slate-950">{title}</h3>
          <ModalCloseButton
            aria-label={t('salary.close')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
            onClick={close}
            type="button"
          >
            <X className="size-4" />
          </ModalCloseButton>
        </div>
        {children}
        {error ? (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button disabled={isPending} onClick={onClose} type="button" variant="secondary">{t('salary.close')}</Button>
          <Button disabled={isPending || submitDisabled} type="submit">
            {isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function SettingsDialog({ amount, month, onClose, organizationId, shift }: {
  amount: number
  month: string
  onClose: () => void
  organizationId: string | null
  shift: ShiftTemplateRow
}) {
  const { t } = useI18n()
  const { setSalary } = useSalaryMutations(organizationId)
  return (
    <SalaryDialog
      isPending={setSalary.isPending}
      onClose={onClose}
      onSubmit={(form) =>
        setSalary.mutateAsync({ shiftTemplateId: shift.id, fromMonth: month, amount: Number(form.get('amount')) })
      }
      submitLabel={t('salary.save')}
      title={`${t('salary.settings')} — ${shift.name}`}
    >
      <div className="grid gap-1.5">
        <Input
          defaultValue={amount || ''}
          inputMode="decimal"
          label={t('salary.monthly')}
          min="0"
          name="amount"
          required
          step="0.01"
          suffix={getCurrencySymbol()}
          type="number"
        />
        <p className="text-xs leading-5 text-slate-500">
          {t('salary.settingsHint', { month: formatPaymentMonth(month, t) })}
        </p>
      </div>
    </SalaryDialog>
  )
}

function PayDialog({ month, onClose, organizationId, shift }: {
  month: string
  onClose: () => void
  organizationId: string | null
  shift: ShiftTemplateRow
}) {
  const { t } = useI18n()
  const picker = useSalaryPicker(organizationId, { templateId: shift.id, month })
  const { pay } = useSalaryMutations(organizationId)
  const [requestId] = useState(() => crypto.randomUUID())
  return (
    <SalaryDialog
      isPending={pay.isPending}
      onClose={onClose}
      onSubmit={(form) =>
        pay.mutateAsync({
          requestId,
          shiftTemplateId: picker.templateId,
          month: picker.month,
          amount: Number(form.get('amount')),
          paymentMethod: String(form.get('payment_method')) as FinancePaymentMethod,
          paidDate: String(form.get('paid_date') || todayDate()),
          recipient: String(form.get('recipient') ?? '').trim() || null,
        })
      }
      submitDisabled={!picker.month}
      submitLabel={t('salary.pay')}
      title={t('salary.payTitle')}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <SalaryShiftFields picker={picker} />
        <Input
          defaultValue={picker.option?.remaining || ''}
          inputMode="decimal"
          key={`${picker.templateId}-${picker.month}`}
          label={t('salary.amount')}
          max={picker.option?.remaining || undefined}
          min="0.01"
          name="amount"
          required
          step="0.01"
          suffix={getCurrencySymbol()}
          type="number"
        />
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          <span>{t('salary.method')}</span>
          <select className="min-h-11 w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm" name="payment_method">
            {(['cash', 'card_transfer', 'other'] as const).map((method) => (
              <option key={method} value={method}>{t(methodKeys[method])}</option>
            ))}
          </select>
        </label>
        <Input defaultValue={todayDate()} label={t('salary.date')} name="paid_date" required type="date" />
        <Input label={t('salary.recipient')} name="recipient" />
      </div>
      <p className="text-xs leading-5 text-slate-500">{t('salary.payHint')}</p>
    </SalaryDialog>
  )
}

function AssignDialog({ expense, onClose, organizationId }: {
  expense: UnassignedSalaryExpense
  onClose: () => void
  organizationId: string | null
}) {
  const { t } = useI18n()
  const picker = useSalaryPicker(organizationId)
  const { assign } = useSalaryMutations(organizationId)
  const exceeds = picker.option !== null && Number(expense.amount) > picker.option.remaining
  return (
    <SalaryDialog
      isPending={assign.isPending}
      onClose={onClose}
      onSubmit={() =>
        assign.mutateAsync({
          transactionId: expense.transaction_id,
          shiftTemplateId: picker.templateId,
          month: picker.month,
        })
      }
      submitDisabled={!picker.month || exceeds}
      submitLabel={t('salary.assign')}
      title={t('salary.assignTitle')}
    >
      <div className="flex items-baseline justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
        <span className="min-w-0 truncate text-slate-700">{expense.title} · {formatDate(expense.paid_date)}</span>
        <span className="shrink-0 font-semibold tabular-nums text-slate-950">{money(expense.amount)}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2"><SalaryShiftFields picker={picker} /></div>
      {exceeds ? <p className="text-sm text-red-700">{t('salary.assignExceeds')}</p> : null}
    </SalaryDialog>
  )
}

function ShiftSalaryCard({ month, onPay, onSettings, overview, shift }: {
  month: string
  onPay: () => void
  onSettings: () => void
  overview: SalaryOverview
  shift: ShiftTemplateRow
}) {
  const { t } = useI18n()
  const salary = salaryForMonth(overview.rates, shift.id, month)
  const { full, paid, remaining } = salaryMonthOption(overview, shift.id, month)
  const overdue = salaryMonths()
    .filter((item) => item < currentMonth() && item !== month)
    .map((item) => salaryMonthOption(overview, shift.id, item))
    .filter((item) => item.remaining > 0)
  const percent = salary > 0 ? Math.min(100, Math.round((paid / salary) * 100)) : 0

  return (
    <article className="grid content-start gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-lg font-semibold text-slate-950">{shift.name}</h3>
        {salary > 0 ? (
          <button
            aria-label={`${t('salary.settings')} — ${shift.name}`}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            onClick={onSettings}
            title={t('salary.settings')}
            type="button"
          >
            <Settings aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>

      {salary > 0 ? (
        <>
          <div>
            <p className="text-sm text-slate-600">{t(full ? 'salary.fullyPaid' : 'salary.remaining')}</p>
            <p className={`mt-1 text-3xl font-bold tabular-nums ${full ? 'text-emerald-700' : 'text-slate-950'}`}>
              {money(full ? paid : remaining)}
            </p>
          </div>
          <div
            aria-label={t('salary.paid')}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={percent}
            className="h-2 overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
          >
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>{t('salary.paid')}: <span className="font-semibold tabular-nums text-slate-950">{money(paid)}</span></span>
            <span>{t('salary.monthly')}: <span className="font-semibold tabular-nums text-slate-950">{money(salary)}</span></span>
          </div>
          {full ? null : (
            <Button className="w-full" onClick={onPay} type="button">
              <Banknote aria-hidden="true" className="size-4" />
              {t('salary.pay')}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm leading-6 text-slate-600">{t('salary.notSet')}</p>
          <Button className="w-full" onClick={onSettings} type="button" variant="secondary">
            <Settings aria-hidden="true" className="size-4" />
            {t('salary.set')}
          </Button>
        </>
      )}
      {overdue.length ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t('salary.overdue')}: {overdue.map((item) => `${formatPaymentMonth(item.month, t)} — ${money(item.remaining)}`).join(', ')}
        </p>
      ) : null}
    </article>
  )
}

export function AdminSalaryPage() {
  const { organizationId } = useAuth()
  const { t } = useI18n()
  const overviewQuery = useSalaryOverview(organizationId)
  const shiftsQuery = useSalaryShifts(organizationId)
  const [month, setMonth] = useState(currentMonth)
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const overview = overviewQuery.data
  const shifts = shiftsQuery.shifts
  const shiftName = new Map((shiftsQuery.data ?? []).map((item) => [item.id, item.name]))
  const payments = (overview?.payments ?? []).filter((item) => item.salary_month.slice(0, 7) === month)
  const loadError = overviewQuery.error ?? shiftsQuery.error
  const closeDialog = () => setDialog(null)

  return (
    <section className="grid gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid min-w-0 gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BackLink to="/admin/employees" />
            <h2 className="min-w-0 text-2xl font-semibold text-slate-950 sm:text-3xl">{t('salary.title')}</h2>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">{t('salary.description')}</p>
        </div>
        <label className="grid shrink-0 gap-1.5 text-sm font-medium text-slate-700 sm:w-56">
          <span>{t('salary.month')}</span>
          <select
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
            onChange={(event) => setMonth(event.target.value)}
            value={month}
          >
            {salaryMonths().map((item) => (
              <option key={item} value={item}>{formatPaymentMonth(item, t)}</option>
            ))}
          </select>
        </label>
      </header>

      {loadError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{loadError.message}</p>
      ) : !overview || shiftsQuery.isLoading ? (
        <SkeletonList />
      ) : (
        <>
          {shifts.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {shifts.map((shift) => (
                <ShiftSalaryCard
                  key={shift.id}
                  month={month}
                  onPay={() => setDialog({ kind: 'pay', shift })}
                  onSettings={() => setDialog({ kind: 'settings', shift })}
                  overview={overview}
                  shift={shift}
                />
              ))}
            </div>
          ) : (
            <EmptyState description={t('salary.noShiftsDescription')} icon={Wallet} title={t('salary.noShifts')} />
          )}

          {overview.unassigned.length ? (
            <section className="grid gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">{t('salary.unassigned')}</h3>
                <p className="text-sm leading-6 text-slate-600">{t('salary.unassignedDescription')}</p>
              </div>
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-sm">
                {overview.unassigned.map((expense) => (
                  <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" key={expense.transaction_id}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-950">{expense.title}</p>
                      <p className="text-xs text-slate-500">
                        {formatDate(expense.paid_date)}
                        {expense.payment_method ? ` · ${t(methodKeys[expense.payment_method])}` : ''}
                      </p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-slate-950">{money(expense.amount)}</span>
                    <Button
                      className="w-full sm:w-auto"
                      onClick={() => setDialog({ kind: 'assign', expense })}
                      type="button"
                      variant="secondary"
                    >
                      <Link2 aria-hidden="true" className="size-4" />
                      {t('salary.assign')}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="grid gap-3">
            <h3 className="text-lg font-semibold text-slate-950">
              {t('salary.payments')} — {formatPaymentMonth(month, t)}
            </h3>
            {payments.length ? (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-sm">
                {payments.map((payment) => (
                  <li className="flex items-center gap-3 px-4 py-3" key={payment.transaction_id}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-950">
                        {shiftName.get(payment.shift_template_id) ?? payment.title}
                        {payment.recipient ? ` · ${payment.recipient}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(payment.paid_date)}
                        {payment.payment_method ? ` · ${t(methodKeys[payment.payment_method])}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-950">{money(payment.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-600">
                {t('salary.noPayments')}
              </p>
            )}
            <p className="text-xs leading-5 text-slate-500">{t('salary.paymentsHint')}</p>
          </section>

          {dialog?.kind === 'settings' ? (
            <SettingsDialog
              amount={salaryForMonth(overview.rates, dialog.shift.id, month)}
              month={month}
              onClose={closeDialog}
              organizationId={organizationId}
              shift={dialog.shift}
            />
          ) : null}
          {dialog?.kind === 'pay' ? (
            <PayDialog month={month} onClose={closeDialog} organizationId={organizationId} shift={dialog.shift} />
          ) : null}
          {dialog?.kind === 'assign' ? (
            <AssignDialog expense={dialog.expense} onClose={closeDialog} organizationId={organizationId} />
          ) : null}
        </>
      )}
    </section>
  )
}
