import { formatPaymentMonth, money, type PaymentMonthOption } from '../paymentMonths'

/** Выбор месяца оплаты с остатком: сколько в месяц, сколько оплачено, сколько осталось. */
export function PaymentMonthFields({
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
  option: PaymentMonthOption | null
  options: PaymentMonthOption[]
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
              {formatPaymentMonth(item.month, t)}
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
