import { Calculator } from 'lucide-react'
import { useI18n } from '../../../lib/i18n/I18nContext'
import {
  BILLING_GRACE_MINUTES,
  calculateBillableMinutes,
  calculateSessionPrice,
  formatAzn,
} from '../../employee/workspace/sessionTiming'

type TariffExplainerProps = {
  hourlyRate: number
  minimumMinutes: number
  stepMinutes: number
}

const isPositive = (value: number) => Number.isFinite(value) && value > 0

/**
 * Пояснение к тарифу в форме места: правила простыми словами и примеры
 * с теми же цифрами, что ввёл администратор. Формула — та же, что на сервере.
 */
export function TariffExplainer({ hourlyRate, minimumMinutes, stepMinutes }: TariffExplainerProps) {
  const { t } = useI18n()

  if (!isPositive(hourlyRate) || !isPositive(minimumMinutes) || !isPositive(stepMinutes)) {
    return <p className="text-xs leading-5 text-slate-500">{t('tariff.fillToSeeExamples')}</p>
  }

  const price = (minutes: number) => formatAzn(calculateSessionPrice(hourlyRate, minutes))
  const billed = (actualMinutes: number, plannedMinutes?: number) =>
    calculateBillableMinutes({ actualMinutes, minimum: minimumMinutes, step: stepMinutes, plannedMinutes })
  // Продолжение того же заказа новой сессией: сервер ставит минимум равным шагу.
  const continuationMinimum = Math.min(minimumMinutes, stepMinutes)
  const billedContinuation = (actualMinutes: number) =>
    calculateBillableMinutes({ actualMinutes, minimum: continuationMinimum, step: stepMinutes, plannedMinutes: actualMinutes })

  const shortPlay = Math.max(1, Math.min(15, minimumMinutes - 1))
  const firstHour = billed(60, 60)
  const addedHalf = billedContinuation(30)
  const examples = [
    { label: t('tariff.examplePlayed', { minutes: shortPlay }), minutes: billed(shortPlay) },
    { label: t('tariff.examplePlanned', { minutes: 60 }), minutes: firstHour },
    { label: t('tariff.examplePlayed', { minutes: 65 }), minutes: billed(65) },
    { label: t('tariff.examplePlayed', { minutes: 80 }), minutes: billed(80) },
    { label: t('tariff.examplePlanned', { minutes: 90 }), minutes: billed(90, 90) },
  ]

  return (
    <div className="grid gap-3 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
      <p className="flex items-center gap-2 font-semibold text-slate-900">
        <Calculator aria-hidden="true" className="size-4 text-emerald-700" />
        {t('tariff.title')}
      </p>

      <ol className="grid list-decimal gap-1.5 pl-5 text-[13px] leading-5">
        <li>{t('tariff.ruleMinimum', { minutes: minimumMinutes, price: price(minimumMinutes) })}</li>
        <li>{t('tariff.ruleStep', { minutes: stepMinutes, price: price(stepMinutes) })}</li>
        <li>{t('tariff.ruleGrace', { minutes: BILLING_GRACE_MINUTES })}</li>
        <li>{t('tariff.rulePlanned')}</li>
        <li>{t('tariff.ruleContinuation')}</li>
      </ol>

      <div className="grid gap-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('tariff.examplesTitle')}</p>
        <ul className="grid gap-1 text-[13px]">
          {examples.map((example) => (
            <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded bg-white px-2.5 py-1.5" key={example.label}>
              <span>{example.label}</span>
              <span className="text-slate-500">
                {t('tariff.billedAs', { minutes: example.minutes })} ·{' '}
                <span className="font-semibold text-slate-900">{price(example.minutes)}</span>
              </span>
            </li>
          ))}
          <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5">
            <span>{t('tariff.exampleContinuation')}</span>
            <span className="text-slate-600">
              {price(firstHour)} + {price(addedHalf)} ={' '}
              <span className="font-semibold text-slate-900">
                {formatAzn(calculateSessionPrice(hourlyRate, firstHour) + calculateSessionPrice(hourlyRate, addedHalf))}
              </span>
            </span>
          </li>
        </ul>
      </div>
    </div>
  )
}
