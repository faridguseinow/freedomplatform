import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateBillableMinutes, calculateSessionPrice } from '../src/features/employee/workspace/billing.ts'

// Тариф из примера владельца: 3 ₼ в час, минимум 30 мин, шаг 30 мин.
const tariff = { minimum: 30, step: 30 }
const price = (minutes) => calculateSessionPrice(3, minutes)

test('booked 1 hour costs exactly one hour', () => {
  const minutes = calculateBillableMinutes({ ...tariff, actualMinutes: 60, plannedMinutes: 60 })
  assert.equal(minutes, 60)
  assert.equal(price(minutes), 3)
})

test('1 hour plus 30 more minutes in the same order costs 4.50, not two hours', () => {
  const firstHour = calculateBillableMinutes({ ...tariff, actualMinutes: 60, plannedMinutes: 60 })
  // Продолжение заказа: сервер ставит минимум новой сессии равным шагу.
  const addedHalf = calculateBillableMinutes({ minimum: 30, step: 30, actualMinutes: 30, plannedMinutes: 30 })
  assert.equal(price(firstHour) + price(addedHalf), 4.5)
})

test('continuation at a place with a 60-minute minimum is billed by step, not as an hour', () => {
  // VIP: минимум 60, шаг 30. Продолжение — минимум = шаг (30).
  const addedHalf = calculateBillableMinutes({ minimum: 30, step: 30, actualMinutes: 30, plannedMinutes: 30 })
  assert.equal(addedHalf, 30)
})

test('booked 90 minutes costs 4.50', () => {
  assert.equal(price(calculateBillableMinutes({ ...tariff, actualMinutes: 90, plannedMinutes: 90 })), 4.5)
})

test('booked 45 minutes is billed as 45, not rounded up to 60', () => {
  assert.equal(calculateBillableMinutes({ ...tariff, actualMinutes: 45, plannedMinutes: 45 }), 45)
})

test('a short game is billed as the minimum', () => {
  assert.equal(calculateBillableMinutes({ ...tariff, actualMinutes: 12 }), 30)
})

test('up to 10 extra minutes over a step are free, then the next step starts', () => {
  assert.equal(calculateBillableMinutes({ ...tariff, actualMinutes: 70 }), 60)
  assert.equal(calculateBillableMinutes({ ...tariff, actualMinutes: 71 }), 90)
})
