import { getCurrentLocale } from '../../../lib/i18n/translator'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { formatNumericDate } from '../../../lib/i18n/dateTime'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase/client'
import type { AuditLogRow, FinanceAuditLogRow, ProfileRow } from '../../../lib/supabase/database.types'
import { toServerError } from '../../../lib/errors/serverErrors'

type RawMetadata = Record<string, unknown>

export type ActivityEvent = {
  id: string
  source: 'operations' | 'finance'
  organizationId: string | null
  actorUserId: string | null
  actorName: string
  action: string
  actionLabel: string
  area: ActivityArea
  category: ActivityCategory
  entityType: string
  entityId: string | null
  relatedOrderId: string | null
  details: ActivityDetail[]
  createdAt: string
}

export type ActivityArea = 'admin' | 'workspace'

export type ActivityCategory =
  | 'admin'
  | 'finance'
  | 'orders'
  | 'payments'
  | 'places'
  | 'sessions'
  | 'shifts'
  | 'other'

export type ActivityDetail = {
  key: string
  value?: string | number
  from?: string | number
  to?: string | number
  translateValue?: boolean
  /** Key facts (order number, amount) are shown more prominently. */
  emphasis?: boolean
}

/** Names for ids stored in the log, so details read "Order #512 · Table 4" instead of ids. */
type ActivityLookups = {
  places: Map<string, string>
  orders: Map<string, { number: number; placeId: string | null; placeName: string | null }>
  catalog: Map<string, string>
}

const emptyLookups: ActivityLookups = { places: new Map(), orders: new Map(), catalog: new Map() }

// organization_id is known from the filter and shift_id is unused: every byte counts on a slow link.
const auditSelect = 'id,actor_user_id,action,entity_type,entity_id,metadata,created_at'

type ActivityAuditRow = Pick<
  AuditLogRow,
  'id' | 'organization_id' | 'actor_user_id' | 'action' | 'entity_type' | 'entity_id' | 'metadata' | 'created_at'
>
// Only the after_data fields the log shows: the full before/after snapshots are ~1 KB per row.
const financeAuditSelect = [
  'id,organization_id,actor_user_id,action,entity_type,entity_id,reason,created_at',
  'amount:after_data->amount',
  'accrued_amount:after_data->accrued_amount',
  'paid_amount:after_data->paid_amount',
  'title:after_data->title',
  'status:after_data->status',
  'transaction_type:after_data->transaction_type',
].join(',')

type FinanceActivityRow = Pick<
  FinanceAuditLogRow,
  'id' | 'organization_id' | 'actor_user_id' | 'action' | 'entity_type' | 'entity_id' | 'reason' | 'created_at'
> & {
  after_data: Record<string, unknown>
}

type FinanceActivitySelectRow = Omit<FinanceActivityRow, 'after_data'> & {
  amount: unknown
  accrued_amount: unknown
  paid_amount: unknown
  title: unknown
  status: unknown
  transaction_type: unknown
}

const toFinanceActivityRow = ({
  accrued_amount,
  amount,
  paid_amount,
  status,
  title,
  transaction_type,
  ...row
}: FinanceActivitySelectRow): FinanceActivityRow => ({
  ...row,
  after_data: { accrued_amount, amount, paid_amount, status, title, transaction_type },
})

// Entries the log never shows (page views, automatic income sync): not worth downloading.
const hiddenAuditAction = 'admin.section_viewed'
const hiddenFinanceAction = 'finance.order_income_synced'

const sectionLabels: Record<string, string> = {
  '/admin': 'Обзор',
  '/admin/dashboard': 'Обзор',
  '/admin/employees': 'Сотрудники',
  '/admin/employees/salary': 'salary.title',
  '/admin/catalog': 'Каталог',
  '/admin/categories': 'Категории',
  '/admin/places': 'Места',
  '/admin/products': 'Товары',
  '/admin/services': 'Услуги',
  '/admin/inventory': 'Склад',
  '/admin/inventory/documents': 'Документы склада',
  '/admin/combos': 'Комбо',
  '/admin/promotions': 'promotions.nav',
  '/admin/online-menu': 'onlineMenu.nav',
  '/admin/orders': 'Заказы',
  '/admin/debts': 'Долги',
  '/admin/adjustment-requests': 'Исправления',
  '/admin/shifts': 'Смены',
  '/admin/shift-templates': 'Шаблоны смен',
  '/admin/operational-days': 'Операционные дни',
  '/admin/notification-settings': 'Уведомления',
  '/admin/finance': 'Финансы',
  '/admin/settings': 'Настройки',
  '/admin/activity': 'Журнал действий',
}

const actionLabels: Record<string, string> = {
  'admin.section_viewed': 'открыл раздел',
  'order.created': 'создал заказ',
  'order.item_added': 'добавил позицию в заказ',
  'order.moved': 'переместил заказ',
  'order.cancelled': 'activity.action.orderCancelled',
  'order.completed_empty': 'activity.action.emptyOrderCompleted',
  'order.transferred': 'activity.action.orderTransferred',
  'order.merged': 'activity.action.ordersMerged',
  'order.merged_into': 'activity.action.ordersMerged',
  'order.customer_label_updated': 'activity.action.customerNameUpdated',
  'adjustment.applied': 'изменил заказ',
  'adjustment.requested': 'создал запрос на исправление',
  'adjustment.approved': 'одобрил исправление',
  'adjustment.rejected': 'отклонил исправление',
  'session.started': 'запустил сессию',
  'session.completed': 'завершил сессию',
  'promotion.created': 'activity.action.promotionCreated',
  'promotion.updated': 'activity.action.promotionUpdated',
  'promotion.deleted': 'activity.action.promotionDeleted',
  'session.paused': 'activity.action.sessionPaused',
  'session.resumed': 'activity.action.sessionResumed',
  'session.plan_extended': 'activity.action.sessionPlanExtended',
  'payment.completed': 'activity.action.orderCompleted',
  'payment.items_paid': 'activity.action.itemsPaid',
  'payment.prepaid': 'принял предоплату',
  'payment.tip_recorded': 'записал чаевые',
  'payment.refused': 'оформил отказ от оплаты',
  'debt.created': 'activity.action.debtCreated',
  'debt.payment_received': 'activity.action.debtPaymentReceived',
  'debt.updated': 'activity.action.debtUpdated',
  'debt.deleted': 'activity.action.debtDeleted',
  'debt.archived': 'activity.action.debtArchived',
  'debt.unarchived': 'activity.action.debtUnarchived',
  'shift.opened': 'открыл смену',
  'shift.closed': 'закрыл смену',
  'shift.cash_shortage': 'зафиксировал недостачу',
  'shift.cash_overage': 'зафиксировал излишек',
  'shift.force_closed': 'принудительно закрыл смену',
  'shift.handover_created': 'создал передачу смены',
  'shift.permanently_deleted': 'activity.action.shiftDeleted',
  'operational_day.completed': 'закрыл операционный день',
  'finance.order_income_synced': 'синхронизировал доход по заказу',
  'finance.purchase_synced': 'синхронизировал закупку',
  'finance.purchase_cancelled': 'activity.action.purchaseCancelled',
  'finance.manual_income_created': 'создал ручной доход',
  'finance.expense_created': 'создал расход',
  'finance.expense_updated': 'изменил расход',
  'finance.expense_cancelled': 'удалил расход',
  'finance.expense_approved': 'одобрил расход',
  'finance.expense_rejected': 'отклонил расход',
  'finance.salary_rate_set': 'salary.activityRateSet',
  'finance.salary_expense_assigned': 'salary.activityAssigned',
  'finance.period_submitted': 'activity.action.periodClosed',
  'finance.period_closed': 'activity.action.periodClosed',
  'finance.period_reopened': 'activity.action.periodReopened',
  'finance.period_updated': 'изменил финансовый период',
  'finance.period_cancelled': 'удалил финансовый период',
  'finance.period_deleted': 'activity.action.periodDeleted',
  'finance.period_approved': 'одобрил финансовый период',
  'finance.period_rejected': 'отклонил финансовый период',
  'finance.period_clarification_requested': 'запросил уточнение по периоду',
  'finance.platform_share_rate_set': 'изменил оплату платформы',
  'finance.monthly_platform_fee_set': 'изменил ежемесячную оплату платформы',
  'finance.platform_share_payment_reported': 'сообщил об оплате платформы',
  'finance.platform_period_payment_recorded': 'сообщил об оплате платформы',
  'finance.platform_share_payment_confirmed': 'подтвердил оплату платформы',
  'finance.platform_share_payment_rejected': 'отклонил оплату платформы',
  'finance.expense_converted_to_platform_payment': 'activity.action.expenseConverted',
  'finance.pin_updated': 'financeAccess.activityPinUpdated',
  'catalog.product_deleted': 'удалил товар',
  'place.created': 'activity.action.placeCreated',
  'place.updated': 'activity.action.placeUpdated',
  'place.status_updated': 'activity.action.placeStatusUpdated',
  'place.session_settings_updated': 'activity.action.placeSessionSettingsUpdated',
  'place.vip_equipment_updated': 'activity.action.placeEquipmentUpdated',
  'maintenance.test_orders_reset': 'очистил тестовые заказы',
}

const entityLabels: Record<string, string> = {
  admin_page: 'страница админки',
  order: 'заказ',
  order_item: 'позиция заказа',
  order_adjustment_request: 'запрос исправления',
  customer_debt: 'долг клиента',
  timed_session: 'сессия',
  employee_shift: 'смена',
  shift_handover: 'передача смены',
  shift_template: 'salary.entity',
  operational_day: 'операционный день',
  finance_transaction: 'финансовая операция',
  financial_period: 'финансовый период',
  organization_platform_share_rate: 'настройка оплаты платформы',
  platform_share_payment: 'платёж платформе',
  product: 'товар',
  place: 'activity.entity.place',
  promotion: 'activity.entity.promotion',
  organization: 'организация',
}

function getActivityCategory(action: string, source: ActivityEvent['source']): ActivityCategory {
  if (source === 'finance' || action.startsWith('finance.')) return 'finance'
  if (action.startsWith('place.') || action.startsWith('promotion.')) return 'places'
  if (action.startsWith('order.') || action.startsWith('adjustment.')) return 'orders'
  if (action.startsWith('payment.') || action.startsWith('debt.')) return 'payments'
  if (action.startsWith('session.')) return 'sessions'
  if (action.startsWith('shift.') || action.startsWith('operational_day.')) return 'shifts'
  if (action.startsWith('admin.')) return 'admin'
  return 'other'
}

function getActivityArea(action: string, source: ActivityEvent['source']): ActivityArea {
  if (source === 'finance') return 'admin'
  if (
    action.startsWith('order.') ||
    action.startsWith('payment.') ||
    action.startsWith('debt.') ||
    action.startsWith('session.') ||
    action.startsWith('shift.')
  ) return 'workspace'
  return 'admin'
}

function asRecord(value: unknown): RawMetadata {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as RawMetadata) : {}
}

function formatMoney(value: unknown) {
  if (typeof value !== 'number') return null
  return `${new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2 }).format(value)} ${getCurrencySymbol()}`
}

function getProfileName(profile: Pick<ProfileRow, 'email' | 'full_name'> | undefined, actorUserId: string | null) {
  return profile?.full_name || profile?.email || (actorUserId ? `User ${actorUserId.slice(0, 8)}` : 'Система')
}

function getSectionLabel(path: unknown) {
  if (typeof path !== 'string') return null
  return sectionLabels[path] ?? path
}

const typeLabels: Record<string, string> = {
  product: 'activity.type.product',
  service: 'activity.type.service',
  combo: 'activity.type.combo',
  manual_item: 'activity.type.manualItem',
  timed_session: 'activity.type.timedSession',
  remove_order_item: 'activity.type.removeItem',
  change_quantity: 'activity.type.changeQuantity',
  cancel_order: 'activity.type.cancelOrder',
  change_payment_method: 'activity.type.changePaymentMethod',
  correct_session_time: 'activity.type.correctSessionTime',
  other: 'activity.type.other',
}

function buildDetails(metadata: RawMetadata, lookups: ActivityLookups, orderId: string | null) {
  const details: ActivityDetail[] = []
  const section = getSectionLabel(metadata.path)
  const amount = formatMoney(metadata.amount)
  const tipAmount = formatMoney(metadata.tip_amount)
  const totalAmount = formatMoney(metadata.total_amount)
  const paymentMethodLabels: Record<string, string> = {
    cash: 'Наличными',
    card_transfer: 'Перевод на карту',
  }

  const before = asRecord(metadata.before)
  const after = asRecord(metadata.after)
  const pushChange = (key: string, beforeValue: unknown, afterValue: unknown) => {
    if (beforeValue === afterValue) return
    const from = beforeValue === null ? '—' : beforeValue
    const to = afterValue === null ? '—' : afterValue
    if ((typeof from !== 'string' && typeof from !== 'number') ||
      (typeof to !== 'string' && typeof to !== 'number')) return
    details.push({ key, from, to })
  }

  const order = orderId ? lookups.orders.get(orderId) : undefined
  const placeName = (id: unknown) => (typeof id === 'string' ? lookups.places.get(id) ?? null : null)
  const orderNumber = typeof metadata.order_number === 'number' ? metadata.order_number : order?.number
  const place = typeof metadata.place_name === 'string'
    ? metadata.place_name
    : placeName(metadata.place_id) ?? placeName(order?.placeId) ?? order?.placeName ?? null
  const fromPlace = placeName(metadata.from_place_id)
  const toPlace = typeof metadata.to_place_name === 'string' ? metadata.to_place_name : placeName(metadata.to_place_id)
  const catalogName = [metadata.product_id, metadata.service_id, metadata.combo_id]
    .map((id) => (typeof id === 'string' ? lookups.catalog.get(id) : undefined))
    .find(Boolean)

  if (section) details.push({ key: 'activity.detail.section', value: section, translateValue: true })
  if (orderNumber !== undefined) details.push({ key: 'activity.detail.order', value: orderNumber, emphasis: true })
  if (typeof metadata.source_order_number === 'number') details.push({ key: 'activity.detail.fromOrder', value: metadata.source_order_number })
  if (typeof metadata.destination_order_number === 'number') details.push({ key: 'activity.detail.toOrder', value: metadata.destination_order_number })
  if (fromPlace && toPlace) details.push({ key: 'activity.detail.placeMove', from: fromPlace, to: toPlace })
  else if (toPlace) details.push({ key: 'activity.detail.toPlace', value: toPlace })
  else if (place) details.push({ key: 'activity.detail.place', value: place })
  if (catalogName) {
    details.push({
      key: 'activity.detail.item',
      value: typeof metadata.quantity === 'number' && metadata.quantity !== 1 ? `${catalogName} × ${metadata.quantity}` : catalogName,
    })
  } else if (typeof metadata.type === 'string') {
    details.push({ key: 'activity.detail.type', value: typeLabels[metadata.type] ?? metadata.type, translateValue: Boolean(typeLabels[metadata.type]) })
  }
  const customer = typeof metadata.customer_name === 'string' ? metadata.customer_name : metadata.customer_label
  if (typeof customer === 'string' && customer.trim()) details.push({ key: 'activity.detail.customer', value: customer.trim() })
  if (typeof metadata.method === 'string') details.push({ key: 'activity.detail.paymentMethod', value: paymentMethodLabels[metadata.method] ?? metadata.method, translateValue: true })
  if (amount && metadata.amount !== 0) details.push({ key: 'activity.detail.amount', value: amount, emphasis: true })
  if (tipAmount) details.push({ key: 'activity.detail.tip', value: tipAmount })
  if (totalAmount) details.push({ key: 'activity.detail.orderAmount', value: totalAmount })
  if (!catalogName && typeof metadata.quantity === 'number') details.push({ key: 'activity.detail.quantity', value: metadata.quantity })
  if (typeof metadata.items_count === 'number') details.push({ key: 'activity.detail.itemsCount', value: metadata.items_count })
  const remainingAmount = formatMoney(metadata.remaining)
  if (remainingAmount) details.push({ key: 'activity.detail.remainingAmount', value: remainingAmount })
  const refundedAmount = formatMoney(metadata.refunded_amount)
  if (refundedAmount) details.push({ key: 'activity.detail.refundedAmount', value: refundedAmount })
  if (typeof metadata.billable_minutes === 'number') details.push({ key: 'activity.detail.minutes', value: metadata.billable_minutes })
  if (typeof metadata.planned_minutes === 'number' && typeof metadata.added_minutes !== 'number') {
    details.push({ key: 'activity.detail.plannedMinutes', value: metadata.planned_minutes })
  }
  if (typeof metadata.added_minutes === 'number') details.push({ key: 'activity.detail.addedMinutes', value: metadata.added_minutes })
  if (typeof metadata.due_on === 'string') details.push({ key: 'activity.detail.dueOn', value: formatNumericDate(metadata.due_on) })
  const openingCash = formatMoney(metadata.opening_cash_amount)
  if (openingCash) details.push({ key: 'activity.detail.openingCash', value: openingCash })
  const revenue = formatMoney(metadata.paid_orders_total ?? metadata.total_revenue)
  if (revenue) details.push({ key: 'activity.detail.revenue', value: revenue, emphasis: true })
  const cashInDrawer = formatMoney(metadata.actual_cash_amount)
  if (cashInDrawer) details.push({ key: 'activity.detail.cashInDrawer', value: cashInDrawer })
  if (typeof metadata.cash_variance === 'number' && metadata.cash_variance !== 0) {
    const sign = metadata.cash_variance > 0 ? '+' : '−'
    details.push({ key: 'activity.detail.cashVariance', value: `${sign}${formatMoney(Math.abs(metadata.cash_variance))}`, emphasis: true })
  }
  if (typeof metadata.total_orders === 'number') details.push({ key: 'activity.detail.ordersCount', value: metadata.total_orders })
  if (typeof metadata.business_date === 'string') details.push({ key: 'activity.detail.businessDate', value: formatNumericDate(metadata.business_date) })
  if (typeof metadata.deleted_orders === 'number') details.push({ key: 'activity.detail.deletedOrders', value: metadata.deleted_orders })
  if (typeof metadata.reason === 'string') details.push({ key: 'activity.detail.reason', value: metadata.reason })
  if (typeof metadata.comment === 'string') details.push({ key: 'activity.detail.comment', value: metadata.comment })
  if (typeof metadata.name === 'string') details.push({ key: 'activity.detail.name', value: metadata.name })
  if (typeof metadata.sku === 'string') details.push({ key: 'activity.detail.sku', value: metadata.sku })
  if (typeof metadata.orders_deleted === 'number') details.push({ key: 'activity.detail.deletedOrders', value: metadata.orders_deleted })
  if (typeof metadata.payments_deleted === 'number') details.push({ key: 'activity.detail.deletedPayments', value: metadata.payments_deleted })
  if (typeof metadata.shifts_deleted === 'number') details.push({ key: 'activity.detail.deletedShifts', value: metadata.shifts_deleted })
  if (typeof metadata.affected_products === 'number') details.push({ key: 'activity.detail.recalculatedProducts', value: metadata.affected_products })
  if (typeof before.has_timer === 'boolean' && typeof after.has_timer === 'boolean' && before.has_timer !== after.has_timer) {
    details.push({ key: after.has_timer ? 'activity.detail.timerEnabled' : 'activity.detail.timerDisabled' })
  }
  pushChange('activity.detail.hourlyRateChanged', before.hourly_rate, after.hourly_rate)
  pushChange('activity.detail.minimumChanged', before.minimum_minutes, after.minimum_minutes)
  pushChange('activity.detail.billingStepChanged', before.billing_step_minutes, after.billing_step_minutes)
  if (typeof metadata.before_status === 'string' && typeof metadata.after_status === 'string') {
    details.push({ key: 'activity.detail.statusChanged', from: metadata.before_status, to: metadata.after_status })
  }

  return details
}

function buildFinanceDetails(log: FinanceActivityRow) {
  const details: ActivityDetail[] = []
  const afterData = asRecord(log.after_data)
  const amount = formatMoney(afterData.amount ?? afterData.accrued_amount ?? afterData.paid_amount)
  const statusLabels: Record<string, string> = {
    paid: 'Оплачено',
    unpaid: 'Не оплачено',
    pending: 'Ожидает оплату',
    approved: 'Одобрено',
    rejected: 'Отклонено',
    cancelled: 'Отменено',
    locked: 'Закрыт',
    draft: 'Черновик',
  }
  const transactionTypeLabels: Record<string, string> = {
    income: 'Доход',
    expense: 'Расход',
    purchase: 'Закупка',
    platform_share_payment: 'Оплата платформы',
  }

  if (amount) details.push({ key: 'activity.detail.amount', value: amount })
  if (typeof afterData.title === 'string') details.push({ key: 'activity.detail.name', value: afterData.title })
  if (typeof afterData.status === 'string') details.push({ key: 'activity.detail.status', value: statusLabels[afterData.status] ?? afterData.status, translateValue: true })
  if (typeof afterData.transaction_type === 'string') {
    details.push({ key: 'activity.detail.transactionType', value: transactionTypeLabels[afterData.transaction_type] ?? afterData.transaction_type, translateValue: true })
  }
  if (log.reason) details.push({ key: 'activity.detail.comment', value: log.reason })

  return details
}

function getRelatedOrderId(log: Pick<AuditLogRow, 'entity_id' | 'entity_type' | 'metadata'>) {
  const metadata = asRecord(log.metadata)
  if (typeof metadata.order_id === 'string') return metadata.order_id
  return log.entity_type === 'order' ? log.entity_id : null
}

function toActivityEvent(
  log: ActivityAuditRow,
  profiles: Map<string, Pick<ProfileRow, 'email' | 'full_name'>>,
  lookups: ActivityLookups = emptyLookups,
): ActivityEvent {
  const metadata = asRecord(log.metadata)
  const actionLabel = actionLabels[log.action] ?? log.action
  const entityLabel = entityLabels[log.entity_type] ?? log.entity_type
  const relatedOrderId = getRelatedOrderId(log)
  return {
    id: `audit-${log.id}`,
    source: 'operations',
    organizationId: log.organization_id,
    actorUserId: log.actor_user_id,
    actorName: getProfileName(log.actor_user_id ? profiles.get(log.actor_user_id) : undefined, log.actor_user_id),
    action: log.action,
    actionLabel,
    area: getActivityArea(log.action, 'operations'),
    category: getActivityCategory(log.action, 'operations'),
    entityType: entityLabel,
    entityId: log.entity_id,
    relatedOrderId,
    details: buildDetails(metadata, lookups, relatedOrderId),
    createdAt: log.created_at,
  }
}

function toFinanceActivityEvent(
  log: FinanceActivityRow,
  profiles: Map<string, Pick<ProfileRow, 'email' | 'full_name'>>,
): ActivityEvent {
  const actionLabel = actionLabels[log.action] ?? log.action
  const actorName = getProfileName(log.actor_user_id ? profiles.get(log.actor_user_id) : undefined, log.actor_user_id)

  return {
    id: `finance-${log.id}`,
    source: 'finance',
    organizationId: log.organization_id,
    actorUserId: log.actor_user_id,
    actorName,
    action: log.action,
    actionLabel,
    area: getActivityArea(log.action, 'finance'),
    category: getActivityCategory(log.action, 'finance'),
    entityType: entityLabels[log.entity_type] ?? log.entity_type,
    entityId: log.entity_id,
    relatedOrderId: null,
    details: buildFinanceDetails(log),
    createdAt: log.created_at,
  }
}

function compactActivityEvents(events: ActivityEvent[]) {
  const compacted = events.map((event) => ({ ...event, details: [...event.details] }))
  const completedPayments = compacted.filter((event) => event.action === 'payment.completed' && event.relatedOrderId)
  const findCompletedPayment = (event: ActivityEvent) => completedPayments.find((payment) =>
    payment.relatedOrderId === event.relatedOrderId &&
    Math.abs(new Date(payment.createdAt).getTime() - new Date(event.createdAt).getTime()) <= 5 * 60_000,
  )
  const hiddenIds = new Set<string>()

  for (const event of compacted) {
    if (event.action === 'admin.section_viewed' || event.action === 'finance.order_income_synced') {
      hiddenIds.add(event.id)
      continue
    }

    if (event.action === 'payment.tip_recorded' || event.action === 'session.completed') {
      const payment = findCompletedPayment(event)
      if (!payment) continue
      for (const detail of event.details) {
        if (!payment.details.some((candidate) => candidate.key === detail.key)) payment.details.push(detail)
      }
      hiddenIds.add(event.id)
    }
  }

  const seenMoves = new Set<string>()
  return compacted.filter((event) => {
    if (hiddenIds.has(event.id)) return false
    if (event.action !== 'order.moved' && event.action !== 'order.transferred') return true
    const key = `${event.actorUserId ?? 'system'}:${event.relatedOrderId ?? event.entityId}:${event.createdAt.slice(0, 19)}`
    if (seenMoves.has(key)) return false
    seenMoves.add(key)
    return true
  })
}

export async function logAdminSectionView({
  organizationId,
  path,
  title,
}: {
  organizationId: string
  path: string
  title: string
}) {
  const rpc = supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: { message: string } | null }>

  const { error } = await rpc('log_audit', {
    target_organization_id: organizationId,
    target_action: 'admin.section_viewed',
    target_entity_type: 'admin_page',
    target_entity_id: null,
    target_metadata: { path, title },
  })

  if (error) throw toServerError(error)
}

const LOOKUP_CHUNK = 100

async function loadNames<T>(
  ids: string[],
  query: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const rows: T[] = []
  for (let index = 0; index < ids.length; index += LOOKUP_CHUNK) {
    const { data, error } = await query(ids.slice(index, index + LOOKUP_CHUNK))
    if (error) throw toServerError(error)
    rows.push(...(data ?? []))
  }
  return rows
}

async function loadActivityLookups(organizationId: string, logs: ActivityAuditRow[]): Promise<ActivityLookups> {
  const orderIds = new Set<string>()
  const catalogIds = new Set<string>()
  for (const log of logs) {
    const orderId = getRelatedOrderId(log)
    if (orderId) orderIds.add(orderId)
    const metadata = asRecord(log.metadata)
    for (const key of ['product_id', 'service_id', 'combo_id']) {
      if (typeof metadata[key] === 'string') catalogIds.add(metadata[key] as string)
    }
  }
  const ids = (values: Set<string>) => [...values]

  const [placesResult, orders, products, services, combos] = await Promise.all([
    supabase.from('places').select('id,name').eq('organization_id', organizationId),
    loadNames<{ id: string; order_number: number; place_id: string | null; current_place_name_snapshot: string | null }>(
      ids(orderIds),
      (chunk) => supabase.from('orders').select('id,order_number,place_id,current_place_name_snapshot').in('id', chunk),
    ),
    loadNames<{ id: string; name: string }>(ids(catalogIds), (chunk) => supabase.from('products').select('id,name').in('id', chunk)),
    loadNames<{ id: string; name: string }>(ids(catalogIds), (chunk) => supabase.from('services').select('id,name').in('id', chunk)),
    loadNames<{ id: string; name: string }>(ids(catalogIds), (chunk) => supabase.from('combos').select('id,name').in('id', chunk)),
  ])

  if (placesResult.error) throw toServerError(placesResult.error)
  const places = (placesResult.data ?? []) as { id: string; name: string }[]

  return {
    places: new Map(places.map((place) => [place.id, place.name])),
    orders: new Map(orders.map((order) => [order.id, {
      number: order.order_number,
      placeId: order.place_id,
      placeName: order.current_place_name_snapshot,
    }])),
    catalog: new Map([...products, ...services, ...combos].map((item) => [item.id, item.name])),
  }
}

const FULL_LIMIT = 500
// About one network round trip: enough to fill the first screen while the rest loads.
const FIRST_PAGE_LIMIT = 60

async function fetchActivityEvents(organizationId: string, limit: number) {
  const [auditResult, financeResult] = await Promise.all([
    supabase
      .from('audit_logs')
      .select(auditSelect)
      .eq('organization_id', organizationId)
      .neq('action', hiddenAuditAction)
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('finance_audit_logs')
      .select(financeAuditSelect)
      .eq('organization_id', organizationId)
      .neq('action', hiddenFinanceAction)
      .order('created_at', { ascending: false })
      .limit(limit),
  ])

  if (auditResult.error) throw toServerError(auditResult.error)
  if (financeResult.error) throw toServerError(financeResult.error)

  const auditLogs = (auditResult.data as unknown as Omit<ActivityAuditRow, 'organization_id'>[])
    .map((log): ActivityAuditRow => ({ ...log, organization_id: organizationId }))
  const financeLogs = (financeResult.data as unknown as FinanceActivitySelectRow[]).map(toFinanceActivityRow)
  const actorIds = [
    ...new Set(
      [...auditLogs, ...financeLogs]
        .map((log) => log.actor_user_id)
        .filter((actorId): actorId is string => Boolean(actorId)),
    ),
  ]

  // Names are a nicety: if they fail to load, the log still shows without them.
  const lookupsPromise = loadActivityLookups(organizationId, auditLogs).catch(() => emptyLookups)
  const profiles = new Map<string, Pick<ProfileRow, 'email' | 'full_name'>>()
  if (actorIds.length) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,email,full_name')
      .in('id', actorIds)

    if (error) throw toServerError(error)

    for (const profile of data as Pick<ProfileRow, 'id' | 'email' | 'full_name'>[]) {
      profiles.set(profile.id, profile)
    }
  }

  const lookups = await lookupsPromise

  const events = compactActivityEvents([
    ...auditLogs.map((log) => toActivityEvent(log, profiles, lookups)),
    ...financeLogs.map((log) => toFinanceActivityEvent(log, profiles)),
  ].sort((left, right) => right.createdAt.localeCompare(left.createdAt)))
    .slice(0, Math.round(limit * 1.5))

  if (limit >= FULL_LIMIT) return events

  // First page: keep only the time range both sources cover, so the tail is not
  // just older finance entries while the newer audit ones are still loading.
  const cutoff = [auditLogs, financeLogs]
    .filter((logs) => logs.length === limit)
    .map((logs) => logs[logs.length - 1]?.created_at ?? '')
    .sort()
    .at(-1)
  return cutoff ? events.filter((event) => event.createdAt >= cutoff) : events
}

/**
 * Loads a short first page and the full list in parallel: the page shows the first
 * one almost at once and swaps in the full list when it arrives.
 */
export function useAdminActivityEvents(organizationId: string | null) {
  const enabled = Boolean(organizationId)
  const fullQuery = useQuery({
    enabled,
    queryKey: ['admin', 'activity', organizationId],
    queryFn: () => fetchActivityEvents(organizationId!, FULL_LIMIT),
  })
  const firstPageQuery = useQuery({
    enabled: enabled && !fullQuery.data,
    queryKey: ['admin', 'activity', organizationId, 'first-page'],
    queryFn: () => fetchActivityEvents(organizationId!, FIRST_PAGE_LIMIT),
  })
  const data = fullQuery.data ?? (fullQuery.isError ? undefined : firstPageQuery.data)

  return {
    data,
    error: fullQuery.error,
    isError: fullQuery.isError,
    isLoading: !data && !fullQuery.isError && enabled,
    /** The first page is shown and older entries are still loading. */
    isLoadingMore: !fullQuery.data && Boolean(data),
  }
}
