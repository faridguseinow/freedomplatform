import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { ServerError, toServerError } from '../../lib/errors/serverErrors'
import { supabase } from '../../lib/supabase/client'
import type { FinancePaymentMethod, ShiftTemplateRow } from '../../lib/supabase/database.types'
import { todayDate } from '../finance/financeApi'
import {
  PAYMENT_PAST_MONTHS,
  PAYMENT_PREPAY_MONTHS,
  shiftMonth,
  type PaymentMonthOption,
} from '../finance/paymentMonths'
import { isOpeningTemplateName, useShiftTemplates } from '../shifts/shiftTemplatesApi'

export type SalaryRate = {
  shift_template_id: string
  /** Первое число месяца, с которого действует сумма. */
  effective_from: string
  monthly_amount: number
}

export type SalaryPayment = {
  transaction_id: string
  shift_template_id: string
  salary_month: string
  title: string
  amount: number
  paid_date: string
  payment_method: FinancePaymentMethod | null
  recipient: string | null
}

export type UnassignedSalaryExpense = Pick<
  SalaryPayment,
  'transaction_id' | 'title' | 'amount' | 'paid_date' | 'payment_method'
>

export type SalaryOverview = {
  rates: SalaryRate[]
  payments: SalaryPayment[]
  unassigned: UnassignedSalaryExpense[]
}

const EMPTY_OVERVIEW: SalaryOverview = { rates: [], payments: [], unassigned: [] }

export const currentMonth = () => todayDate().slice(0, 7)

/** Зарплата смены за месяц ("2026-12"): последняя сумма, назначенная не позже этого месяца. */
export function salaryForMonth(rates: SalaryRate[], templateId: string, month: string) {
  const rate = rates
    .filter((item) => item.shift_template_id === templateId && item.effective_from.slice(0, 7) <= month)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]
  return Number(rate?.monthly_amount ?? 0)
}

export function salaryMonthOption(overview: SalaryOverview, templateId: string, month: string): PaymentMonthOption {
  const salary = salaryForMonth(overview.rates, templateId, month)
  const paid = overview.payments
    .filter((item) => item.shift_template_id === templateId && item.salary_month.slice(0, 7) === month)
    .reduce((total, item) => total + Number(item.amount), 0)
  const remaining = Math.max(0, Math.round((salary - paid) * 100) / 100)
  return { month, paid, remaining, full: remaining <= 0 }
}

export function salaryMonths() {
  const now = currentMonth()
  return Array.from({ length: PAYMENT_PAST_MONTHS + PAYMENT_PREPAY_MONTHS + 1 }, (_, index) =>
    shiftMonth(now, index - PAYMENT_PAST_MONTHS),
  )
}

export function useSalaryOverview(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['finance', 'salary', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_salary_overview', {
        target_organization_id: organizationId!,
      })
      if (error) throw toServerError(error)
      return data as SalaryOverview
    },
  })
}

/** Обычные смены клуба (без «Дня открытия»), по порядку. */
export function useSalaryShifts(organizationId: string | null) {
  const query = useShiftTemplates(organizationId, true)
  const shifts = useMemo(
    () => ((query.data ?? []) as ShiftTemplateRow[]).filter((item) => !isOpeningTemplateName(item.name)),
    [query.data],
  )
  return { ...query, shifts }
}

/** Выбор смены и месяца с остатком зарплаты. */
export function useSalaryPicker(organizationId: string | null, initial?: { templateId?: string; month?: string }) {
  const overviewQuery = useSalaryOverview(organizationId)
  const { shifts } = useSalaryShifts(organizationId)
  const overview = overviewQuery.data ?? EMPTY_OVERVIEW
  const [selectedTemplateId, setTemplateId] = useState<string | null>(initial?.templateId ?? null)
  const [selectedMonth, setMonth] = useState(initial?.month ?? '')

  const optionsFor = (templateId: string) =>
    salaryMonths()
      .filter((month) => salaryForMonth(overview.rates, templateId, month) > 0)
      .map((month) => salaryMonthOption(overview, templateId, month))

  const payableShifts = shifts.filter((shift) => optionsFor(shift.id).length > 0)
  const templateId = selectedTemplateId ?? payableShifts[0]?.id ?? ''
  const options = templateId ? optionsFor(templateId) : []
  const option =
    options.find((item) => item.month === selectedMonth && !item.full) ?? options.find((item) => !item.full) ?? null
  const month = option?.month ?? ''

  return {
    fee: month ? salaryForMonth(overview.rates, templateId, month) : 0,
    isLoading: overviewQuery.isLoading,
    isReady: overviewQuery.isSuccess,
    month,
    option,
    options,
    reset: () => {
      setTemplateId(null)
      setMonth('')
    },
    setMonth,
    setTemplateId,
    shifts: payableShifts,
    templateId,
  }
}

export type SalaryPicker = ReturnType<typeof useSalaryPicker>

export function useSalaryMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ['finance'] })

  return {
    setSalary: useMutation({
      mutationFn: async (input: { shiftTemplateId: string; fromMonth: string; amount: number }) => {
        if (!organizationId) throw new ServerError('Organization is required.')
        const { error } = await supabase.rpc('set_shift_salary', {
          target_organization_id: organizationId,
          target_shift_template_id: input.shiftTemplateId,
          target_from_month: `${input.fromMonth}-01`,
          target_monthly_amount: input.amount,
        })
        if (error) throw toServerError(error)
      },
      onSuccess,
    }),
    pay: useMutation({
      mutationFn: async (input: {
        /** Один на форму: повторная отправка не создаёт вторую выплату. */
        requestId: string
        shiftTemplateId: string
        month: string
        amount: number
        paymentMethod: FinancePaymentMethod
        paidDate: string
        recipient?: string | null
        reference?: string | null
        description?: string | null
      }) => {
        if (!organizationId) throw new ServerError('Organization is required.')
        const { error } = await supabase.rpc('pay_shift_salary', {
          target_request_id: input.requestId,
          target_organization_id: organizationId,
          target_shift_template_id: input.shiftTemplateId,
          target_month: `${input.month}-01`,
          target_amount: input.amount,
          target_payment_method: input.paymentMethod,
          target_paid_date: input.paidDate,
          target_recipient: input.recipient ?? null,
          target_reference: input.reference ?? null,
          target_description: input.description ?? null,
        })
        if (error) throw toServerError(error)
      },
      onSuccess,
    }),
    assign: useMutation({
      mutationFn: async (input: { transactionId: string; shiftTemplateId: string; month: string }) => {
        const { error } = await supabase.rpc('assign_salary_expense', {
          target_transaction_id: input.transactionId,
          target_shift_template_id: input.shiftTemplateId,
          target_month: `${input.month}-01`,
        })
        if (error) throw toServerError(error)
      },
      onSuccess,
    }),
  }
}
