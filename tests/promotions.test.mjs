import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculatePromotedAmount,
  getHourlyRateAt,
  getTimeZoneOffsetMinutes,
} from '../src/features/employee/workspace/billing.ts'

const TZ = 'Asia/Baku' // UTC+4
const PLACE = 'place-1'
// Время клуба → миллисекунды UTC.
const bakuMs = (date, time) => Date.parse(`${date}T${time}:00+04:00`)

const promo = (overrides = {}) => ({
  id: 'p1',
  discount_type: 'percent',
  discount_value: 50,
  start_time: '10:00:00',
  end_time: '17:00:00',
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  starts_on: null,
  ends_on: null,
  place_ids: [PLACE],
  is_active: true,
  ...overrides,
})

test('Baku offset is +4 hours', () => {
  assert.equal(getTimeZoneOffsetMinutes(TZ, bakuMs('2026-12-10', '12:00')), 240)
})

test('50% off applies only inside 10:00–17:00', () => {
  const rules = [promo()]
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '09:59'), TZ).rate, 4)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '10:00'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '16:59'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '17:00'), TZ).rate, 4)
})

test('date range 10–31 December is inclusive', () => {
  const rules = [promo({ starts_on: '2026-12-10', ends_on: '2026-12-31' })]
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-09', '12:00'), TZ).rate, 4)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '12:00'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-31', '12:00'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2027-01-01', '12:00'), TZ).rate, 4)
})

test('a window past midnight (22:00–02:00) works', () => {
  const rules = [promo({ start_time: '22:00', end_time: '02:00' })]
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '23:30'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-11', '01:30'), TZ).rate, 2)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-11', '02:00'), TZ).rate, 4)
})

test('days of week: weekdays only', () => {
  // 2026-12-12 — суббота, 2026-12-14 — понедельник.
  const rules = [promo({ days_of_week: [1, 2, 3, 4, 5] })]
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-12', '12:00'), TZ).rate, 4)
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-14', '12:00'), TZ).rate, 2)
})

test('custom hourly price and the lowest of overlapping promotions', () => {
  const rules = [promo(), promo({ id: 'p2', discount_type: 'fixed_rate', discount_value: 1.5 })]
  assert.equal(getHourlyRateAt(rules, 4, bakuMs('2026-12-10', '12:00'), TZ).rate, 1.5)
})

test('switched-off promotion does nothing', () => {
  assert.equal(getHourlyRateAt([promo({ is_active: false })], 4, bakuMs('2026-12-10', '12:00'), TZ).rate, 4)
})

test('session 16:00–18:00 at 4 ₼/h with 50% until 17:00 costs 2 + 4 = 6', () => {
  const amount = calculatePromotedAmount({
    baseRate: 4,
    billableMinutes: 120,
    placePromotions: [promo()],
    startedAtMs: bakuMs('2026-12-10', '16:00'),
    timeZone: TZ,
  })
  assert.equal(amount, 6)
})

test('whole session inside the promotion: 1 hour at 3 ₼/h costs 1.50', () => {
  const amount = calculatePromotedAmount({
    baseRate: 3,
    billableMinutes: 60,
    placePromotions: [promo()],
    startedAtMs: bakuMs('2026-12-10', '12:00'),
    timeZone: TZ,
  })
  assert.equal(amount, 1.5)
})

test('combo gift minutes are the first ones and are not charged', () => {
  const amount = calculatePromotedAmount({
    baseRate: 4,
    billableMinutes: 120,
    fromMinute: 60,
    placePromotions: [promo()],
    startedAtMs: bakuMs('2026-12-10', '16:00'),
    timeZone: TZ,
  })
  assert.equal(amount, 4)
})
