import { getCurrentLocale } from '../../lib/i18n/translator'
import { getCurrencySymbol } from '../../lib/money/currency'

/** Месяцы, за которые платят частями: оплата платформы и зарплата по сменам. */
export const PAYMENT_PAST_MONTHS = 3
export const PAYMENT_PREPAY_MONTHS = 3

function parseMonth(month: string) {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number)
  return [year, monthIndex] as const
}

export function monthBounds(month: string) {
  const [year, monthIndex] = parseMonth(month)
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate()
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` }
}

export function shiftMonth(month: string, delta: number) {
  const [year, monthIndex] = parseMonth(month)
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export type PaymentMonthOption = { month: string; paid: number; remaining: number; full: boolean }

export function formatPaymentMonth(month: string, t: (key: string) => string) {
  const [year, monthIndex] = parseMonth(month)
  return `${t(`finance.month.${String(monthIndex).padStart(2, '0')}`)} ${year}`
}

const formatPlainMoney = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(
    value ?? 0,
  )

export const money = (value: number | null | undefined) => `${formatPlainMoney(value)} ${getCurrencySymbol()}`
