/**
 * Расчёт оплачиваемого времени сессии — та же формула, что на сервере
 * (complete_timed_session). Без зависимостей, чтобы её можно было проверить тестами.
 */
export const BILLING_GRACE_MINUTES = 10

type BillableInput = {
  /** Сколько минут реально прошло (без пауз). */
  actualMinutes: number
  /** Минимум минут сессии. Для продолжения заказа сервер ставит его равным шагу. */
  minimum: number
  step: number
  /** Заранее заказанное время, если было. */
  plannedMinutes?: number | null | undefined
}

/**
 * Сколько минут оплачивается — та же формула, что на сервере (complete_timed_session):
 *  • заказанное заранее время, когда оно вышло, — ровно оно (но не меньше минимума);
 *  • до «минимум + 10 минут» — минимум;
 *  • дальше — шагами вверх, на каждый шаг 10 минут запаса.
 */
export const calculateBillableMinutes = ({ actualMinutes, minimum, step, plannedMinutes }: BillableInput) => {
  if (plannedMinutes && actualMinutes >= plannedMinutes) return Math.max(plannedMinutes, minimum)
  if (actualMinutes <= minimum + BILLING_GRACE_MINUTES) return minimum
  return minimum + Math.ceil((actualMinutes - minimum - BILLING_GRACE_MINUTES) / step) * step
}

export const calculateSessionPrice = (hourlyRate: number, billableMinutes: number) =>
  Math.round(((hourlyRate * billableMinutes) / 60) * 100) / 100

/* ───────────── Акции ───────────── */

export type PromotionDiscountType = 'percent' | 'fixed_rate'

/** Акция места — те же поля, что в таблице promotions. */
export type PromotionRule = {
  id: string
  discount_type: PromotionDiscountType
  discount_value: number
  /** «HH:MM» или «HH:MM:SS» по времени клуба. */
  start_time: string
  end_time: string
  /** 1 = понедельник … 7 = воскресенье. */
  days_of_week: number[]
  /** «YYYY-MM-DD» или null — без ограничения. */
  starts_on: string | null
  ends_on: string | null
  place_ids: string[]
  is_active: boolean
}

const timeToMinutes = (value: string) => {
  const [hours = '0', minutes = '0'] = value.split(':')
  return Number(hours) * 60 + Number(minutes)
}

const offsetCache = new Map<string, number>()

/** Смещение часового пояса клуба от UTC в минутах на данный момент. */
export const getTimeZoneOffsetMinutes = (timeZone: string, atMs: number) => {
  const hourKey = `${timeZone}|${Math.floor(atMs / 3_600_000)}`
  const cached = offsetCache.get(hourKey)
  if (cached !== undefined) return cached
  let offset = 0
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(atMs))
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
    const localAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'))
    offset = Math.round((localAsUtc - Math.floor(atMs / 60_000) * 60_000) / 60_000)
  } catch {
    offset = 0
  }
  offsetCache.set(hourKey, offset)
  return offset
}

type LocalMoment = { date: string; minuteOfDay: number; isoDay: number }

const toLocalMoment = (atMs: number, offsetMinutes: number): LocalMoment => {
  const local = new Date(atMs + offsetMinutes * 60_000)
  const day = local.getUTCDay()
  return {
    date: local.toISOString().slice(0, 10),
    minuteOfDay: local.getUTCHours() * 60 + local.getUTCMinutes(),
    isoDay: day === 0 ? 7 : day,
  }
}

/** Действует ли акция в этот момент (время клуба). Как promotion_hourly_rate на сервере. */
export const isPromotionActiveAt = (promotion: PromotionRule, moment: LocalMoment) => {
  if (!promotion.is_active) return false
  if (promotion.starts_on && moment.date < promotion.starts_on) return false
  if (promotion.ends_on && moment.date > promotion.ends_on) return false
  if (!promotion.days_of_week.includes(moment.isoDay)) return false
  const start = timeToMinutes(promotion.start_time)
  const end = timeToMinutes(promotion.end_time)
  return start < end
    ? moment.minuteOfDay >= start && moment.minuteOfDay < end
    : moment.minuteOfDay >= start || moment.minuteOfDay < end
}

export const getPromotionRate = (promotion: PromotionRule, baseRate: number) =>
  promotion.discount_type === 'percent'
    ? (baseRate * (100 - promotion.discount_value)) / 100
    : promotion.discount_value

/** Акции этого места (включённые). */
export const getPlacePromotions = (promotions: readonly PromotionRule[] | undefined, placeId: string) =>
  (promotions ?? []).filter((promotion) => promotion.is_active && promotion.place_ids.includes(placeId))

/** Цена часа в данный момент: самая низкая из подходящих акций или обычная. */
export const getHourlyRateAt = (
  placePromotions: readonly PromotionRule[],
  baseRate: number,
  atMs: number,
  timeZone: string,
) => {
  if (!placePromotions.length) return { rate: baseRate, promotion: null as PromotionRule | null }
  const moment = toLocalMoment(atMs, getTimeZoneOffsetMinutes(timeZone, atMs))
  let best: { rate: number; promotion: PromotionRule | null } = { rate: baseRate, promotion: null }
  let found = false
  for (const promotion of placePromotions) {
    if (!isPromotionActiveAt(promotion, moment)) continue
    const rate = getPromotionRate(promotion, baseRate)
    if (!found || rate < best.rate) best = { rate, promotion }
    found = true
  }
  return best
}

/**
 * Сумма за оплачиваемые минуты с учётом акций — как complete_timed_session:
 * минута i (от начала сессии) стоит по тарифу момента «начало + i минут».
 * Минуты, подаренные комбо, — первые (fromMinute).
 */
export const calculatePromotedAmount = ({
  baseRate,
  billableMinutes,
  fromMinute = 0,
  placePromotions,
  startedAtMs,
  timeZone,
}: {
  baseRate: number
  billableMinutes: number
  fromMinute?: number
  placePromotions: readonly PromotionRule[]
  startedAtMs: number
  timeZone: string
}) => {
  const chargeable = Math.max(0, billableMinutes - fromMinute)
  if (!placePromotions.length || chargeable === 0) return calculateSessionPrice(baseRate, chargeable)
  let total = 0
  for (let minute = fromMinute; minute < billableMinutes; minute += 1) {
    total += getHourlyRateAt(placePromotions, baseRate, startedAtMs + minute * 60_000, timeZone).rate
  }
  return Math.round((total / 60) * 100) / 100
}
