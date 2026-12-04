import { BadgePercent, CalendarDays, Clock3, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getCurrencySymbol } from '../../../lib/money/currency'
import type { PlaceRow } from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { usePlaces } from '../catalog/catalogApi'
import {
  getHourlyRateAt,
  getPromotionRate,
  type PromotionDiscountType,
} from '../../employee/workspace/billing'
import { formatAzn } from '../../employee/workspace/sessionTiming'
import {
  type PromotionInput,
  type PromotionRow,
  usePromotionMutations,
  usePromotions,
} from '../promotions/promotionsApi'

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]

type FormState = {
  id: string | null
  name: string
  discountType: PromotionDiscountType
  discountValue: string
  startTime: string
  endTime: string
  days: number[]
  hasDates: boolean
  startsOn: string
  endsOn: string
  placeIds: string[]
  isActive: boolean
}

const emptyForm = (): FormState => ({
  id: null,
  name: '',
  discountType: 'percent',
  discountValue: '50',
  startTime: '10:00',
  endTime: '17:00',
  days: ALL_DAYS,
  hasDates: false,
  startsOn: '',
  endsOn: '',
  placeIds: [],
  isActive: true,
})

const toForm = (promotion: PromotionRow): FormState => ({
  id: promotion.id,
  name: promotion.name,
  discountType: promotion.discount_type,
  discountValue: String(promotion.discount_value),
  startTime: promotion.start_time.slice(0, 5),
  endTime: promotion.end_time.slice(0, 5),
  days: promotion.days_of_week,
  hasDates: Boolean(promotion.starts_on || promotion.ends_on),
  startsOn: promotion.starts_on ?? '',
  endsOn: promotion.ends_on ?? '',
  placeIds: promotion.place_ids,
  isActive: promotion.is_active,
})

const formatDate = (value: string) => {
  const [year, month, day] = value.split('-')
  return `${day}.${month}.${year}`
}

const todayInTimeZone = (timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

type PromotionState = 'running' | 'scheduled' | 'finished' | 'off'

export function AdminPromotionsPage() {
  const { t } = useI18n()
  const { currentOrganization, organizationId } = useAuth()
  const timeZone = currentOrganization?.timezone || 'Asia/Baku'
  const promotionsQuery = usePromotions(organizationId)
  const placesQuery = usePlaces({ organizationId })
  const mutations = usePromotionMutations(organizationId)
  const [form, setForm] = useState<FormState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pageOpenedAt] = useState(() => Date.now())

  const timedPlaces = useMemo(
    () =>
      (placesQuery.data ?? []).filter(
        (place) => place.has_timer && place.status !== 'archived' && Number(place.hourly_rate) > 0,
      ),
    [placesQuery.data],
  )
  const placesById = useMemo(() => new Map(timedPlaces.map((place) => [place.id, place])), [timedPlaces])

  const dayShort = (day: number) => t(`promotions.dayShort${day}`)

  const describeDays = (days: number[]) =>
    days.length === 7 ? t('promotions.everyDay') : [...days].sort().map(dayShort).join(', ')

  const describeDiscount = (type: PromotionDiscountType, value: number) =>
    type === 'percent'
      ? t('promotions.discountPercentShort', { value })
      : t('promotions.discountRateShort', { price: formatAzn(value) })

  const getState = (promotion: PromotionRow): PromotionState => {
    if (!promotion.is_active) return 'off'
    const today = todayInTimeZone(timeZone)
    if (promotion.ends_on && today > promotion.ends_on) return 'finished'
    const nowMatches = getHourlyRateAt([promotion], 100, pageOpenedAt, timeZone).promotion
    return nowMatches ? 'running' : 'scheduled'
  }

  const stateStyles: Record<PromotionState, string> = {
    running: 'bg-emerald-100 text-emerald-800',
    scheduled: 'bg-sky-100 text-sky-800',
    finished: 'bg-slate-100 text-slate-600',
    off: 'bg-slate-100 text-slate-500',
  }

  const validate = (state: FormState) => {
    const value = Number(state.discountValue.replace(',', '.'))
    if (!state.name.trim()) return t('promotions.errorName')
    if (!Number.isFinite(value) || value < 0) return t('promotions.errorValue')
    if (state.discountType === 'percent' && (value < 1 || value > 100)) return t('promotions.errorPercent')
    if (!state.startTime || !state.endTime) return t('promotions.errorTime')
    if (!state.days.length) return t('promotions.errorDays')
    if (state.hasDates && (!state.startsOn || !state.endsOn)) return t('promotions.errorDates')
    if (state.hasDates && state.endsOn < state.startsOn) return t('promotions.errorDatesOrder')
    if (!state.placeIds.length) return t('promotions.errorPlaces')
    return null
  }

  const submit = async () => {
    if (!form || !organizationId) return
    const validationError = validate(form)
    if (validationError) {
      setError(validationError)
      return
    }
    setError(null)
    const input: PromotionInput = {
      organization_id: organizationId,
      name: form.name.trim(),
      discount_type: form.discountType,
      discount_value: Number(form.discountValue.replace(',', '.')),
      start_time: form.startTime,
      end_time: form.endTime,
      days_of_week: [...form.days].sort(),
      starts_on: form.hasDates ? form.startsOn : null,
      ends_on: form.hasDates ? form.endsOn : null,
      place_ids: form.placeIds.filter((id) => placesById.has(id)),
      is_active: form.isActive,
    }
    try {
      await mutations.save.mutateAsync({ id: form.id, input })
      setForm(null)
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : t('promotions.errorSave'))
    }
  }

  const remove = async (promotion: PromotionRow) => {
    if (!window.confirm(t('promotions.confirmDelete', { name: promotion.name }))) return
    setError(null)
    try {
      await mutations.remove.mutateAsync(promotion.id)
      if (form?.id === promotion.id) setForm(null)
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : t('promotions.errorSave'))
    }
  }

  const promotions = promotionsQuery.data ?? []
  const previewValue = form ? Number(form.discountValue.replace(',', '.')) : 0
  const previewRate = (place: PlaceRow) =>
    form && Number.isFinite(previewValue)
      ? Math.max(
          0,
          getPromotionRate(
            {
              id: '',
              discount_type: form.discountType,
              discount_value: previewValue,
              start_time: '00:00',
              end_time: '00:00',
              days_of_week: ALL_DAYS,
              starts_on: null,
              ends_on: null,
              place_ids: [],
              is_active: true,
            },
            Number(place.hourly_rate),
          ),
        )
      : Number(place.hourly_rate)

  return (
    <section className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-2">
          <h2 className="text-2xl font-semibold text-slate-950 sm:text-3xl">{t('promotions.title')}</h2>
          <p className="max-w-3xl text-sm leading-6 text-slate-600">{t('promotions.subtitle')}</p>
        </div>
        {!form ? (
          <Button onClick={() => { setError(null); setForm(emptyForm()) }} type="button">
            <Plus className="size-4" />
            {t('promotions.add')}
          </Button>
        ) : null}
      </header>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      ) : null}

      {form ? (
        <form
          className="grid gap-5 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-slate-950">
              {form.id ? t('promotions.editTitle') : t('promotions.newTitle')}
            </h3>
            <button
              aria-label={t('promotions.cancel')}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
              onClick={() => setForm(null)}
              type="button"
            >
              <X className="size-5" />
            </button>
          </div>

          <Input
            id="promotion_name"
            label={t('promotions.name')}
            maxLength={120}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder={t('promotions.namePlaceholder')}
            value={form.name}
          />

          <fieldset className="grid gap-3">
            <legend className="mb-1.5 text-sm font-medium text-slate-700">{t('promotions.discountKind')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['percent', 'fixed_rate'] as const).map((type) => (
                <button
                  className={cn(
                    'min-h-11 rounded-md border px-3 text-sm font-semibold transition-colors',
                    form.discountType === type
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                  key={type}
                  onClick={() =>
                    setForm({
                      ...form,
                      discountType: type,
                      discountValue: type === 'percent' ? '50' : '',
                    })
                  }
                  type="button"
                >
                  {type === 'percent' ? t('promotions.kindPercent') : t('promotions.kindRate')}
                </button>
              ))}
            </div>
            <div className="max-w-xs">
              <Input
                id="promotion_value"
                inputMode="decimal"
                label={form.discountType === 'percent' ? t('promotions.valuePercent') : t('promotions.valueRate')}
                onChange={(event) => setForm({ ...form, discountValue: event.target.value })}
                suffix={form.discountType === 'percent' ? '%' : t('promotions.perHourSuffix', { currency: getCurrencySymbol() })}
                value={form.discountValue}
              />
            </div>
          </fieldset>

          <fieldset className="grid gap-3">
            <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Clock3 className="size-4 text-slate-500" />
              {t('promotions.hours')}
            </legend>
            <div className="grid max-w-md grid-cols-2 gap-3">
              <Input
                id="promotion_start"
                label={t('promotions.from')}
                onChange={(event) => setForm({ ...form, startTime: event.target.value })}
                type="time"
                value={form.startTime}
              />
              <Input
                id="promotion_end"
                label={t('promotions.to')}
                onChange={(event) => setForm({ ...form, endTime: event.target.value })}
                type="time"
                value={form.endTime}
              />
            </div>
            <p className="text-xs leading-5 text-slate-500">{t('promotions.hoursHint')}</p>

            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-slate-700">{t('promotions.days')}</span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_DAYS.map((day) => {
                  const selected = form.days.includes(day)
                  return (
                    <button
                      aria-pressed={selected}
                      className={cn(
                        'min-h-10 min-w-11 rounded-md border px-2 text-sm font-semibold transition-colors',
                        selected
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                      key={day}
                      onClick={() =>
                        setForm({
                          ...form,
                          days: selected ? form.days.filter((value) => value !== day) : [...form.days, day],
                        })
                      }
                      type="button"
                    >
                      {dayShort(day)}
                    </button>
                  )
                })}
              </div>
            </div>
          </fieldset>

          <fieldset className="grid gap-3">
            <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <CalendarDays className="size-4 text-slate-500" />
              {t('promotions.period')}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {[false, true].map((hasDates) => (
                <label
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm',
                    form.hasDates === hasDates ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-200',
                  )}
                  key={String(hasDates)}
                >
                  <input
                    checked={form.hasDates === hasDates}
                    className="accent-emerald-700"
                    name="promotion_period"
                    onChange={() => setForm({ ...form, hasDates })}
                    type="radio"
                  />
                  {hasDates ? t('promotions.periodDates') : t('promotions.periodRepeat')}
                </label>
              ))}
            </div>
            {form.hasDates ? (
              <div className="grid max-w-md grid-cols-2 gap-3">
                <Input
                  id="promotion_starts_on"
                  label={t('promotions.dateFrom')}
                  onChange={(event) => setForm({ ...form, startsOn: event.target.value })}
                  type="date"
                  value={form.startsOn}
                />
                <Input
                  id="promotion_ends_on"
                  label={t('promotions.dateTo')}
                  min={form.startsOn || undefined}
                  onChange={(event) => setForm({ ...form, endsOn: event.target.value })}
                  type="date"
                  value={form.endsOn}
                />
              </div>
            ) : null}
          </fieldset>

          <fieldset className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="text-sm font-medium text-slate-700">{t('promotions.places')}</legend>
              {timedPlaces.length ? (
                <button
                  className="text-sm font-semibold text-emerald-800 hover:underline"
                  onClick={() =>
                    setForm({
                      ...form,
                      placeIds:
                        form.placeIds.length === timedPlaces.length ? [] : timedPlaces.map((place) => place.id),
                    })
                  }
                  type="button"
                >
                  {form.placeIds.length === timedPlaces.length ? t('promotions.clearAll') : t('promotions.selectAll')}
                </button>
              ) : null}
            </div>
            <p className="text-xs leading-5 text-slate-500">{t('promotions.placesHint')}</p>
            {placesQuery.isLoading ? <SkeletonList rows={3} /> : null}
            {!placesQuery.isLoading && !timedPlaces.length ? (
              <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-600">
                {t('promotions.noTimedPlaces')}
              </p>
            ) : null}
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {timedPlaces.map((place) => {
                const checked = form.placeIds.includes(place.id)
                return (
                  <label
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm',
                      checked ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50',
                    )}
                    key={place.id}
                  >
                    <input
                      checked={checked}
                      className="size-4 accent-emerald-700"
                      onChange={() =>
                        setForm({
                          ...form,
                          placeIds: checked
                            ? form.placeIds.filter((id) => id !== place.id)
                            : [...form.placeIds, place.id],
                        })
                      }
                      type="checkbox"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{place.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-slate-500">
                      <span className={checked ? 'line-through' : undefined}>{formatAzn(Number(place.hourly_rate))}</span>
                      {checked ? (
                        <span className="ml-1 font-semibold text-emerald-800">{formatAzn(previewRate(place))}</span>
                      ) : null}
                      {t('promotions.perHourShort')}
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="grid gap-1.5 rounded-md bg-slate-50 p-3 text-[13px] leading-5 text-slate-700">
            <p className="font-semibold text-slate-900">{t('promotions.howTitle')}</p>
            <p>{t('promotions.howMinutes')}</p>
            <p>{t('promotions.howExample')}</p>
            <p>{t('promotions.howOverlap')}</p>
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              checked={form.isActive}
              className="size-4 accent-emerald-700"
              onChange={(event) => setForm({ ...form, isActive: event.target.checked })}
              type="checkbox"
            />
            {t('promotions.enabled')}
          </label>

          <div className="flex flex-wrap gap-2">
            <Button disabled={mutations.save.isPending} type="submit">
              {mutations.save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {t('promotions.save')}
            </Button>
            <Button onClick={() => setForm(null)} type="button" variant="secondary">
              {t('promotions.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="grid gap-3">
        {promotionsQuery.isLoading ? <SkeletonList rows={3} /> : null}
        {promotions.map((promotion) => {
          const state = getState(promotion)
          const placeNames = promotion.place_ids
            .map((id) => placesById.get(id)?.name)
            .filter((name): name is string => Boolean(name))
          return (
            <article className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm" key={promotion.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <BadgePercent className="size-5 shrink-0 text-fuchsia-700" />
                    <h3 className="min-w-0 break-words font-semibold text-slate-950">{promotion.name}</h3>
                    <span className={cn('rounded px-2 py-0.5 text-xs font-semibold', stateStyles[state])}>
                      {t(`promotions.state_${state}`)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-fuchsia-800">
                    {describeDiscount(promotion.discount_type, promotion.discount_value)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => { setError(null); setForm(toForm(promotion)) }}
                    type="button"
                    variant="secondary"
                  >
                    <Pencil className="size-4" />
                    {t('promotions.edit')}
                  </Button>
                  <Button
                    disabled={mutations.toggle.isPending}
                    onClick={() => mutations.toggle.mutate({ id: promotion.id, isActive: !promotion.is_active })}
                    type="button"
                    variant="secondary"
                  >
                    {promotion.is_active ? t('promotions.turnOff') : t('promotions.turnOn')}
                  </Button>
                  <Button
                    aria-label={t('promotions.delete')}
                    disabled={mutations.remove.isPending}
                    onClick={() => void remove(promotion)}
                    type="button"
                    variant="secondary"
                  >
                    <Trash2 className="size-4 text-red-700" />
                  </Button>
                </div>
              </div>
              <dl className="grid gap-1 text-sm text-slate-700 sm:grid-cols-[auto_1fr] sm:gap-x-4">
                <dt className="text-slate-500">{t('promotions.hours')}</dt>
                <dd>
                  {promotion.start_time.slice(0, 5)}–{promotion.end_time.slice(0, 5)} · {describeDays(promotion.days_of_week)}
                </dd>
                <dt className="text-slate-500">{t('promotions.period')}</dt>
                <dd>
                  {promotion.starts_on || promotion.ends_on
                    ? t('promotions.periodRange', {
                        from: promotion.starts_on ? formatDate(promotion.starts_on) : '…',
                        to: promotion.ends_on ? formatDate(promotion.ends_on) : '…',
                      })
                    : t('promotions.periodRepeat')}
                </dd>
                <dt className="text-slate-500">{t('promotions.places')}</dt>
                <dd className="break-words">{placeNames.length ? placeNames.join(', ') : '—'}</dd>
              </dl>
            </article>
          )
        })}
        {!promotionsQuery.isLoading && !promotions.length && !form ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            <BadgePercent className="mb-2 size-5 text-slate-400" />
            {t('promotions.empty')}
          </div>
        ) : null}
      </div>
    </section>
  )
}
