import { Link } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { PaymentMonthFields } from '../../finance/components/PaymentMonthFields'
import type { SalaryPicker } from '../salaryApi'

/** Смена и месяц зарплаты с остатком. allowOneOff — можно записать разовую выплату без смены. */
export function SalaryShiftFields({ allowOneOff = false, picker }: { allowOneOff?: boolean; picker: SalaryPicker }) {
  const { currentOrganization } = useAuth()
  const { t } = useI18n()

  if (!picker.isReady) return null
  if (!picker.shifts.length) {
    return (
      <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 md:col-span-2">
        {t('salary.notConfiguredHint')}{' '}
        <Link
          className="font-medium text-emerald-700 hover:underline"
          to={getTenantRoutePath('/admin/employees/salary', currentOrganization?.slug)}
        >
          {t('salary.openSettings')}
        </Link>
      </p>
    )
  }

  return (
    <>
      <label className="grid gap-1.5 text-sm font-medium text-slate-700">
        <span>{t('salary.shift')}</span>
        <select
          className="min-h-11 w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm"
          onChange={(event) => picker.setTemplateId(event.target.value)}
          value={picker.templateId}
        >
          {picker.shifts.map((shift) => (
            <option key={shift.id} value={shift.id}>{shift.name}</option>
          ))}
          {allowOneOff ? <option value="">{t('salary.oneOff')}</option> : null}
        </select>
      </label>
      {picker.templateId ? (
        <PaymentMonthFields
          fee={picker.fee}
          month={picker.month}
          onMonthChange={picker.setMonth}
          option={picker.option}
          options={picker.options}
          t={t}
        />
      ) : null}
    </>
  )
}
