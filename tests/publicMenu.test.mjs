import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSections,
  formatComponentAmount,
  formatMenuPrice,
  isVisibleByDefault,
  normalizeSearch,
} from '../src/features/public-menu/publicMenuModel.ts'

const item = (id, extra) => ({ id, kind: 'product', category_id: null, name: id, description: null, components: null, ...extra })
const menu = {
  organization: {},
  categories: [{ id: 'drinks', name: 'İçkilər' }, { id: 'empty', name: 'Boş' }],
  items: [
    item('COLA', { category_id: 'drinks' }),
    item('ELCEK'),
    item('SET', { kind: 'combo', components: [{ name: 'QƏLYAN', quantity: 1, minutes: null }] }),
  ],
}
const labels = { combos: 'Setlər', other: 'Digər' }

test('groups combos first, categories next, uncategorized last, without empty sections', () => {
  assert.deepEqual(buildSections(menu, '', labels).map((section) => section.key), ['combos', 'drinks', 'other'])
})

test('search ignores Azerbaijani letters, case and looks inside combos', () => {
  assert.equal(normalizeSearch(' QƏLYAN '), 'qelyan')
  assert.equal(normalizeSearch('ŞİRİN çay ı'), 'sirin cay i')
  assert.deepEqual(buildSections(menu, 'qelyan', labels).flatMap((section) => section.items.map((row) => row.id)), ['SET'])
  assert.deepEqual(buildSections(menu, 'ickiler', labels).map((section) => section.key), ['drinks'])
  assert.deepEqual(buildSections(menu, 'zzz', labels), [])
})

test('formats prices and combo contents', () => {
  assert.equal(formatMenuPrice(2, 'az'), '2')
  assert.equal(formatMenuPrice(1.7, 'az'), '1,70')
  assert.equal(formatMenuPrice(1.7, 'en'), '1.70')
  const units = { hours: 'saat', minutes: 'dəq' }
  assert.equal(formatComponentAmount({ quantity: 2, minutes: 60 }, units), '2 saat')
  assert.equal(formatComponentAmount({ quantity: 1, minutes: 90 }, units), '1 saat 30 dəq')
  assert.equal(formatComponentAmount({ quantity: 5, minutes: null }, units), '×5')
})

test('hides uncategorized products by default', () => {
  assert.equal(isVisibleByDefault('product', false), false)
  assert.equal(isVisibleByDefault('service', true), true)
  assert.equal(isVisibleByDefault('combo', false), true)
})
