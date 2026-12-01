import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase/client'
import type { PaymentMethod, PaymentRow, PlaceType } from '../../lib/supabase/database.types'
import { toServerError } from '../../lib/errors/serverErrors'

export function usePaymentMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidate = async (orderId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['employee', 'workspace', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'order-detail', orderId] }),
    ])
  }

  return {
    complete: useMutation({
      mutationFn: async ({ orderId, method }: { orderId: string; method: PaymentMethod }) => {
        const { data, error } = await supabase.rpc('complete_order_payment', {
          target_order_id: orderId,
          target_method: method,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    refuse: useMutation({
      mutationFn: async ({ orderId, comment }: { orderId: string; comment: string }) => {
        const { data, error } = await supabase.rpc('mark_order_payment_refused', {
          target_order_id: orderId,
          target_comment: comment,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
  }
}

export function usePaymentsForDate(organizationId: string | null, date: string) {
  return useQuery({
    enabled: Boolean(organizationId && date),
    queryKey: ['payments', 'by-date', organizationId, date],
    queryFn: async () => {
      const start = `${date}T00:00:00Z`
      const next = new Date(date)
      next.setDate(next.getDate() + 1)
      const nextStr = `${next.toISOString().slice(0, 10)}T00:00:00Z`

      const { data, error } = await supabase
        .from('payments')
        .select('*')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .gte('completed_at', start)
        .lt('completed_at', nextStr)

      if (error) throw toServerError(error)
      return data as PaymentRow[]
    },
  })
}

function getDateRange(dateStart: string, dateEnd = dateStart) {
  const next = new Date(dateEnd)
  next.setDate(next.getDate() + 1)

  return {
    start: `${dateStart}T00:00:00Z`,
    end: `${next.toISOString().slice(0, 10)}T00:00:00Z`,
  }
}

const minutesBetween = (startMs: number, endMs: number) => Math.max(0, (endMs - startMs) / 60_000)

const getTimeGroup = (type: PlaceType | string | null | undefined) => {
  if (type === 'playstation' || type === 'vip_room' || type === 'private_room') return 'playstation'
  if (type === 'billiard') return 'billiard'
  if (type === 'table') return 'tables'
  return null
}

export type UsageHoursBreakdown = {
  playstation: number
  billiard: number
  tables: number
  total: number
}

const emptyUsageHours: UsageHoursBreakdown = { billiard: 0, playstation: 0, tables: 0, total: 0 }

export function useUsageHoursBreakdown(
  organizationId: string | null,
  dateStart: string | null,
  dateEnd: string | null,
) {
  return useQuery({
    enabled: Boolean(organizationId && dateStart && dateEnd),
    queryKey: ['usage-hours-breakdown', organizationId, dateStart, dateEnd],
    queryFn: async () => {
      const range = getDateRange(dateStart!, dateEnd!)
      const rangeStartMs = new Date(range.start).getTime()
      const rangeEndMs = new Date(range.end).getTime()
      const nowMs = Date.now()
      const effectiveRangeEndMs = Math.min(rangeEndMs, nowMs)

      const [sessionsResult, ordersResult, placesResult] = await Promise.all([
        supabase
          .from('timed_sessions')
          .select('place_id,started_at,ended_at,status,actual_minutes')
          .eq('organization_id', organizationId!)
          .lt('started_at', range.end)
          .or(`ended_at.gte.${range.start},ended_at.is.null`)
          .limit(10000),
        supabase
          .from('orders')
          .select('place_id,opened_at,closed_at,status')
          .eq('organization_id', organizationId!)
          .lt('opened_at', range.end)
          .or(`closed_at.gte.${range.start},closed_at.is.null`)
          .limit(10000),
        supabase
          .from('places')
          .select('id,type')
          .eq('organization_id', organizationId!)
          .limit(10000),
      ])

      if (sessionsResult.error) throw toServerError(sessionsResult.error)
      if (ordersResult.error) throw toServerError(ordersResult.error)
      if (placesResult.error) throw toServerError(placesResult.error)

      const placeTypes = new Map((placesResult.data ?? []).map((place) => [place.id, place.type]))
      const result: UsageHoursBreakdown = { ...emptyUsageHours }

      for (const session of sessionsResult.data ?? []) {
        const group = getTimeGroup(placeTypes.get(session.place_id))
        if (group !== 'playstation' && group !== 'billiard') continue
        const startedMs = new Date(session.started_at).getTime()
        const endedMs = session.ended_at ? new Date(session.ended_at).getTime() : nowMs
        result[group] += minutesBetween(Math.max(startedMs, rangeStartMs), Math.min(endedMs, effectiveRangeEndMs)) / 60
      }

      for (const order of ordersResult.data ?? []) {
        if (!order.place_id || order.status === 'cancelled') continue
        const group = getTimeGroup(placeTypes.get(order.place_id))
        if (group !== 'tables') continue
        const openedMs = new Date(order.opened_at).getTime()
        const closedMs = order.closed_at ? new Date(order.closed_at).getTime() : nowMs
        result.tables += minutesBetween(Math.max(openedMs, rangeStartMs), Math.min(closedMs, effectiveRangeEndMs)) / 60
      }

      result.playstation = Number(result.playstation.toFixed(2))
      result.billiard = Number(result.billiard.toFixed(2))
      result.tables = Number(result.tables.toFixed(2))
      result.total = Number((result.playstation + result.billiard + result.tables).toFixed(2))
      return result
    },
  })
}

export function useUsageHoursBreakdownByShiftIds(organizationId: string | null, shiftIds: string[]) {
  const shiftKey = shiftIds.join(',')

  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['usage-hours-breakdown-by-shifts', organizationId, shiftKey],
    queryFn: async () => {
      if (!shiftIds.length) return { ...emptyUsageHours }

      const shiftFilter = `(${shiftIds.join(',')})`
      const [sessionsResult, ordersResult, placesResult] = await Promise.all([
        supabase
          .from('timed_sessions')
          .select('place_id,started_at,ended_at,status,started_shift_id,ended_shift_id')
          .eq('organization_id', organizationId!)
          .or(`started_shift_id.in.${shiftFilter},ended_shift_id.in.${shiftFilter}`)
          .limit(10000),
        supabase
          .from('orders')
          .select('place_id,opened_at,closed_at,status,opened_shift_id,closed_shift_id')
          .eq('organization_id', organizationId!)
          .or(`opened_shift_id.in.${shiftFilter},closed_shift_id.in.${shiftFilter}`)
          .limit(10000),
        supabase
          .from('places')
          .select('id,type')
          .eq('organization_id', organizationId!)
          .limit(10000),
      ])

      if (sessionsResult.error) throw toServerError(sessionsResult.error)
      if (ordersResult.error) throw toServerError(ordersResult.error)
      if (placesResult.error) throw toServerError(placesResult.error)

      const nowMs = Date.now()
      const placeTypes = new Map((placesResult.data ?? []).map((place) => [place.id, place.type]))
      const result: UsageHoursBreakdown = { ...emptyUsageHours }

      for (const session of sessionsResult.data ?? []) {
        const group = getTimeGroup(placeTypes.get(session.place_id))
        if (group !== 'playstation' && group !== 'billiard') continue
        const startedMs = new Date(session.started_at).getTime()
        const endedMs = session.ended_at ? new Date(session.ended_at).getTime() : nowMs
        result[group] += minutesBetween(startedMs, endedMs) / 60
      }

      for (const order of ordersResult.data ?? []) {
        if (!order.place_id || order.status === 'cancelled') continue
        const group = getTimeGroup(placeTypes.get(order.place_id))
        if (group !== 'tables') continue
        const openedMs = new Date(order.opened_at).getTime()
        const closedMs = order.closed_at ? new Date(order.closed_at).getTime() : nowMs
        result.tables += minutesBetween(openedMs, closedMs) / 60
      }

      result.playstation = Number(result.playstation.toFixed(2))
      result.billiard = Number(result.billiard.toFixed(2))
      result.tables = Number(result.tables.toFixed(2))
      result.total = Number((result.playstation + result.billiard + result.tables).toFixed(2))
      return result
    },
  })
}

export type PaymentMethodSummary = {
  cash: number
  card: number
  total: number
}

const emptyPaymentMethodSummary: PaymentMethodSummary = { card: 0, cash: 0, total: 0 }

export function usePaymentMethodSummary(
  organizationId: string | null,
  dateStart: string,
  dateEnd: string,
) {
  return useQuery({
    enabled: Boolean(organizationId && dateStart && dateEnd),
    queryKey: ['payments', 'method-summary', organizationId, dateStart, dateEnd],
    queryFn: async () => {
      const range = getDateRange(dateStart, dateEnd)
      const { data, error } = await supabase
        .from('payments')
        .select('amount,method')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .gte('completed_at', range.start)
        .lt('completed_at', range.end)
        .limit(10000)

      if (error) throw toServerError(error)

      return (data ?? []).reduce<PaymentMethodSummary>(
        (summary, payment) => {
          const amount = payment.amount ?? 0
          summary.total += amount
          if (payment.method === 'cash') summary.cash += amount
          if (payment.method === 'card_transfer') summary.card += amount
          return summary
        },
        { card: 0, cash: 0, total: 0 },
      )
    },
  })
}

export function usePaymentMethodSummaryByShiftIds(
  organizationId: string | null,
  shiftIds: string[],
) {
  const shiftKey = shiftIds.join(',')

  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['payments', 'method-summary-by-shifts', organizationId, shiftKey],
    queryFn: async () => {
      if (!shiftIds.length) return emptyPaymentMethodSummary

      const { data, error } = await supabase
        .from('payments')
        .select('amount,method')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .in('shift_id', shiftIds)
        .limit(10000)

      if (error) throw toServerError(error)

      return (data ?? []).reduce<PaymentMethodSummary>(
        (summary, payment) => {
          const amount = payment.amount ?? 0
          summary.total += amount
          if (payment.method === 'cash') summary.cash += amount
          if (payment.method === 'card_transfer') summary.card += amount
          return summary
        },
        { ...emptyPaymentMethodSummary },
      )
    },
  })
}

export type PaymentsByPlaceRow = {
  playstation: number
  billiard: number
  tables: number
  goods: number
  total: number
}

const RELATED_ROWS_CHUNK_SIZE = 100

function chunkValues<T>(values: T[], size = RELATED_ROWS_CHUNK_SIZE) {
  const chunks: T[][] = []
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size))
  }
  return chunks
}

async function buildRevenueBreakdown(paymentRows: PaymentRow[]) {
  const orderIds = Array.from(
    new Set(paymentRows.map((p) => p.order_id).filter((id): id is string => Boolean(id))),
  )

  const orders: { id: string; place_id: string | null }[] = []
  if (orderIds.length) {
    for (const chunk of chunkValues(orderIds)) {
      const { data: ordersData, error: ordersErr } = await supabase
        .from('orders')
        .select('id,place_id')
        .in('id', chunk)

      if (ordersErr) throw toServerError(ordersErr)
      orders.push(...(ordersData ?? []))
    }
  }

  const placeIds = Array.from(new Set(orders.map((o) => o.place_id).filter((id): id is string => Boolean(id))))

  const places: { id: string; type: string | null }[] = []
  if (placeIds.length) {
    for (const chunk of chunkValues(placeIds)) {
      const { data: placesData, error: placesErr } = await supabase
        .from('places')
        .select('id,type')
        .in('id', chunk)

      if (placesErr) throw toServerError(placesErr)
      places.push(...(placesData ?? []))
    }
  }

  const orderItems: {
    order_id: string
    item_type: string
    status: string
    timed_session_id: string | null
    total_price: number | null
    total_cost_snapshot: number | null
  }[] = []
  if (orderIds.length) {
    for (const chunk of chunkValues(orderIds)) {
      const { data: itemsData, error: itemsErr } = await supabase
        .from('order_items')
        .select('order_id,item_type,status,timed_session_id,total_price,total_cost_snapshot')
        .in('order_id', chunk)

      if (itemsErr) throw toServerError(itemsErr)
      orderItems.push(...(itemsData ?? []))
    }
  }

  const timedSessionIds = Array.from(new Set(
    orderItems
      .map((item) => item.timed_session_id)
      .filter((id): id is string => Boolean(id)),
  ))
  const timedSessionPlaceById = new Map<string, string>()
  for (const chunk of chunkValues(timedSessionIds)) {
    const { data: sessionsData, error: sessionsErr } = await supabase
      .from('timed_sessions')
      .select('id,place_id')
      .in('id', chunk)

    if (sessionsErr) throw toServerError(sessionsErr)
    for (const session of sessionsData ?? []) timedSessionPlaceById.set(session.id, session.place_id)
  }

  const allPlaceIds = new Set(placeIds)
  timedSessionPlaceById.forEach((placeId) => allPlaceIds.add(placeId))
  const missingPlaceIds = [...allPlaceIds].filter((id) => !placeIds.includes(id))
  for (const chunk of chunkValues(missingPlaceIds)) {
    const { data: placesData, error: placesErr } = await supabase
      .from('places')
      .select('id,type')
      .in('id', chunk)

    if (placesErr) throw toServerError(placesErr)
    places.push(...(placesData ?? []))
  }

  const placeTypeById = new Map(places.map((place) => [place.id, place.type]))

  const orderToPlaceType = new Map<string, string | null>()
  orders.forEach((o) => {
    const place = places.find((p) => p.id === o.place_id)
    orderToPlaceType.set(o.id, place?.type ?? null)
  })

  const result: PaymentsByPlaceRow = {
    billiard: 0,
    goods: 0,
    playstation: 0,
    tables: 0,
    total: paymentRows.reduce((sum, payment) => sum + (payment.amount ?? 0), 0),
  }

  const itemsByOrder = new Map<string, typeof orderItems>()
  for (const item of orderItems.filter((row) => row.status === 'active')) {
    const current = itemsByOrder.get(item.order_id) ?? []
    current.push(item)
    itemsByOrder.set(item.order_id, current)
  }

  for (const order of orders) {
    const placeType = orderToPlaceType.get(order.id) || null
    const orderRows = itemsByOrder.get(order.id) ?? []
    const paidAmount = paymentRows
      .filter((payment) => payment.order_id === order.id)
      .reduce((sum, payment) => sum + (payment.amount ?? 0), 0)

    // An order paid without items (or overpaid) goes to its place; without a place it is a sale at the counter.
    const addUnallocated = (amount: number) => {
      if (placeType === 'playstation') result.playstation += amount
      else if (placeType === 'billiard') result.billiard += amount
      else if (placeType === 'table' || placeType === 'vip_room') result.tables += amount
      else result.goods += amount
    }

    if (!orderRows.length) {
      addUnallocated(paidAmount)
      continue
    }

    let allocatedAmount = 0
    for (const item of orderRows) {
      const amount = item.total_price ?? 0
      const cost = item.total_cost_snapshot ?? 0
      const itemPlaceType = item.timed_session_id
        ? placeTypeById.get(timedSessionPlaceById.get(item.timed_session_id) ?? '') ?? placeType
        : placeType
      allocatedAmount += amount

      const isGoods = item.item_type === 'product' || item.item_type === 'service'
      if (isGoods) result.goods += amount - cost

      if (itemPlaceType === 'table' || itemPlaceType === 'vip_room') result.tables += amount
      else if (item.item_type === 'product') continue
      else if (itemPlaceType === 'playstation') result.playstation += amount
      else if (itemPlaceType === 'billiard') result.billiard += amount
      // Sold without a place (combos, tips): counted like goods, as profit after cost.
      else if (!isGoods) result.goods += amount - cost
    }

    if (paidAmount > allocatedAmount) {
      addUnallocated(paidAmount - allocatedAmount)
    }
  }

  return result
}

export function usePaymentsByPlace(organizationId: string | null, date: string) {
  return useRevenueBreakdown(organizationId, date, date)
}

export function useRevenueBreakdown(
  organizationId: string | null,
  dateStart: string | null,
  dateEnd: string | null,
) {
  return useQuery({
    enabled: Boolean(organizationId && dateStart && dateEnd),
    queryKey: ['payments', 'revenue-breakdown', organizationId, dateStart, dateEnd],
    queryFn: async () => {
      const range = getDateRange(dateStart!, dateEnd!)

      const { data: payments, error: paymentsErr } = await supabase
        .from('payments')
        .select('*')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .gte('completed_at', range.start)
        .lt('completed_at', range.end)
        .limit(10000)

      if (paymentsErr) throw toServerError(paymentsErr)
      return buildRevenueBreakdown((payments ?? []) as PaymentRow[])
    },
  })
}

export type ProductProfitRow = {
  productId: string
  itemType: 'product' | 'service'
  name: string
  imagePath: string | null
  quantity: number
  ordersCount: number
  revenue: number
  cost: number
  profit: number
}

const normalizeCatalogName = (value: string) => value
  .trim()
  .toLocaleUpperCase('az')
  .replace(/Ç/g, 'C')
  .replace(/İ/g, 'I')
  .replace(/Ə/g, 'E')
  .replace(/Ö/g, 'O')
  .replace(/Ü/g, 'U')
  .replace(/Ş/g, 'S')
  .replace(/Ğ/g, 'G')
  .replace(/[^A-Z0-9]+/g, ' ')
  .trim()

/** Заказы, которые считаются продажей: закрыты с оплатой или записаны в долг. */
const SOLD_ORDER_STATUSES = ['paid', 'unpaid'] as const
const PAGE_SIZE = 1000

/** Загружает все строки постранично: сервер отдаёт не больше 1000 строк за запрос. */
async function fetchAllPages<T>(
  buildQuery: () => { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> },
) {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1)
    if (error) throw toServerError(error)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) break
  }
  return rows
}

/** Выполняет задачи параллельно, но не больше `limit` одновременно. */
async function mapWithConcurrency<T, R>(values: T[], limit: number, task: (value: T) => Promise<R>) {
  const results: R[] = new Array(values.length)
  let next = 0
  const worker = async () => {
    while (next < values.length) {
      const index = next++
      results[index] = await task(values[index]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker))
  return results
}

const PARALLEL_REQUESTS = 3

const addDays = (date: string, days: number) => {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10)
}

/** Полночь даты `date` в часовом поясе организации, в формате ISO (UTC). */
const zonedMidnightIso = (date: string, timeZone: string) => {
  const guess = new Date(`${date}T00:00:00Z`)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(guess)
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0)
  const zonedAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'))
  return new Date(guess.getTime() - (zonedAsUtc - guess.getTime())).toISOString()
}

/** id проданных заказов за период рабочих дней (по смене закрытия заказа). */
async function fetchSoldOrderIds(
  organizationId: string,
  dateStart: string,
  dateEnd: string,
  timeZone: string,
) {
  // 1) Заказы, закрытые в сменах этих рабочих дней (смена после полуночи остаётся в своём дне).
  const shifts = await fetchAllPages<{ id: string }>(() =>
    supabase
      .from('admin_shift_reports')
      .select('id')
      .eq('organization_id', organizationId)
      .gte('business_date', dateStart)
      .lte('business_date', dateEnd)
      .order('id'),
  )
  const orderIds = new Set<string>()
  const ordersByShiftChunk = await mapWithConcurrency(chunkValues(shifts.map((shift) => shift.id)), PARALLEL_REQUESTS, (chunk) =>
    fetchAllPages<{ id: string }>(() =>
      supabase
        .from('orders')
        .select('id')
        .eq('organization_id', organizationId)
        .in('status', [...SOLD_ORDER_STATUSES])
        .in('closed_shift_id', chunk)
        .order('id'),
    ),
  )
  ordersByShiftChunk.flat().forEach((order) => orderIds.add(order.id))

  // 2) Заказы без смены закрытия: по дате закрытия во времени организации.
  const ordersWithoutShift = await fetchAllPages<{ id: string }>(() =>
    supabase
      .from('orders')
      .select('id')
      .eq('organization_id', organizationId)
      .in('status', [...SOLD_ORDER_STATUSES])
      .is('closed_shift_id', null)
      .gte('closed_at', zonedMidnightIso(dateStart, timeZone))
      .lt('closed_at', zonedMidnightIso(addDays(dateEnd, 1), timeZone))
      .order('id'),
  )
  ordersWithoutShift.forEach((order) => orderIds.add(order.id))

  return [...orderIds]
}

/**
 * Продажи товаров и услуг за период.
 * Считаются только закрытые заказы (оплаченные или в долг), по рабочему дню смены,
 * в которой заказ закрыли. Оплата старого долга не переносит заказ в текущий день.
 */
export function useProductProfitReport(
  organizationId: string | null,
  dateStart: string | null,
  dateEnd: string | null,
  timeZone = 'Asia/Baku',
) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['payments', 'product-profit-report', 'v2', organizationId, dateStart ?? 'all', dateEnd ?? 'all', timeZone],
    // Отчёт тяжёлый: держим результат 5 минут, повторное открытие — мгновенно.
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: services, error: servicesError } = await supabase
        .from('services')
        .select('id,name,image_path')
        .eq('organization_id', organizationId!)

      if (servicesError) throw toServerError(servicesError)
      const serviceById = new Map((services ?? []).map((service) => [service.id, service]))
      // Старые записи: товар с точно таким же названием, как у услуги, считаем этой услугой.
      const serviceByName = new Map((services ?? []).map((service) => [normalizeCatalogName(service.name), service]))

      type SoldItem = {
        order_id: string
        item_type: string
        product_id: string | null
        service_id: string | null
        name_snapshot: string
        image_path_snapshot: string | null
        quantity: number
        total_price: number
        total_cost_snapshot: number | null
      }
      const itemColumns =
        'order_id,item_type,product_id,service_id,name_snapshot,image_path_snapshot,quantity,total_price,total_cost_snapshot'
      let items: SoldItem[]
      if (!dateStart || !dateEnd) {
        // Всё время: статус заказа проверяется на сервере. Страницы берутся по курсору id
        // («следующие 1000 после последнего»), а не по смещению: так база не пересчитывает
        // все предыдущие строки и не упирается в таймаут.
        items = []
        let lastId: string | null = null
        for (;;) {
          let query = supabase
            .from('order_items')
            .select(`id,${itemColumns},orders!inner(status)`)
            .eq('organization_id', organizationId!)
            .in('item_type', ['product', 'service'])
            .eq('status', 'active')
            .in('orders.status', [...SOLD_ORDER_STATUSES])
            .order('id')
            .limit(PAGE_SIZE)
          if (lastId) query = query.gt('id', lastId)
          const { data, error } = await query
          if (error) throw toServerError(error)
          const page = (data ?? []) as unknown as Array<SoldItem & { id: string }>
          items.push(...page)
          if (page.length < PAGE_SIZE) break
          lastId = page[page.length - 1]!.id
        }
      } else {
        const orderIds = await fetchSoldOrderIds(organizationId!, dateStart, dateEnd, timeZone)
        if (!orderIds.length) return [] as ProductProfitRow[]
        const chunks = await mapWithConcurrency(chunkValues(orderIds), PARALLEL_REQUESTS, (chunk) =>
          fetchAllPages<SoldItem>(() =>
            supabase
              .from('order_items')
              .select(itemColumns)
              .eq('organization_id', organizationId!)
              .in('item_type', ['product', 'service'])
              .eq('status', 'active')
              .in('order_id', chunk)
              .order('id'),
          ),
        )
        items = chunks.flat()
      }

      const rows = new Map<string, ProductProfitRow & { orderIds: Set<string> }>()
      for (const item of items) {
        const matchedService = item.item_type === 'service'
          ? (item.service_id ? serviceById.get(item.service_id) : undefined)
          : serviceByName.get(normalizeCatalogName(item.name_snapshot))
        const isService = item.item_type === 'service' || Boolean(matchedService)
        const productId = matchedService
          ? `service:${matchedService.id}`
          : isService
            ? `service-snapshot:${normalizeCatalogName(item.name_snapshot)}`
            : item.product_id
              ? `product:${item.product_id}`
              : `product-snapshot:${normalizeCatalogName(item.name_snapshot)}`
        const current = rows.get(productId) ?? {
          productId,
          itemType: isService ? 'service' : 'product',
          name: matchedService?.name ?? item.name_snapshot,
          imagePath: matchedService?.image_path ?? item.image_path_snapshot,
          quantity: 0,
          ordersCount: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          orderIds: new Set<string>(),
        }
        current.quantity += Number(item.quantity)
        current.revenue += Number(item.total_price)
        current.cost += isService ? 0 : Number(item.total_cost_snapshot ?? 0)
        current.profit = current.revenue - current.cost
        current.orderIds.add(item.order_id)
        current.ordersCount = current.orderIds.size
        rows.set(productId, current)
      }

      return [...rows.values()]
        .map((row): ProductProfitRow => ({
          productId: row.productId,
          itemType: row.itemType,
          name: row.name,
          imagePath: row.imagePath,
          quantity: row.quantity,
          ordersCount: row.ordersCount,
          revenue: row.revenue,
          cost: row.cost,
          profit: row.profit,
        }))
        .sort((first, second) => second.profit - first.profit)
    },
  })
}

export function useRevenueBreakdownByShiftIds(organizationId: string | null, shiftIds: string[]) {
  const shiftKey = shiftIds.join(',')

  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['payments', 'revenue-breakdown-by-shifts', organizationId, shiftKey],
    queryFn: async () => {
      if (!shiftIds.length) {
        return {
          billiard: 0,
          goods: 0,
          playstation: 0,
          tables: 0,
          total: 0,
        } satisfies PaymentsByPlaceRow
      }

      const { data: payments, error } = await supabase
        .from('payments')
        .select('*')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .in('shift_id', shiftIds)
        .limit(10000)

      if (error) throw toServerError(error)
      return buildRevenueBreakdown((payments ?? []) as PaymentRow[])
    },
  })
}

export type HourlyPaymentPoint = {
  hour: number
  amount: number
  count: number
  trafficScore: number
}

export type PaymentTrafficAnalytics = {
  points: HourlyPaymentPoint[]
  peakHour: HourlyPaymentPoint | null
  peakMinute: number | null
  totalAmount: number
  totalCount: number
}

export function usePaymentTrafficAnalytics(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['payments', 'traffic-analytics', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payments')
        .select('amount,completed_at')
        .eq('organization_id', organizationId!)
        .eq('status', 'completed')
        .not('completed_at', 'is', null)
        .lte('completed_at', new Date().toISOString())
        .limit(10000)

      if (error) throw toServerError(error)

      const points = Array.from({ length: 24 }, (_, hour) => ({
        amount: 0,
        count: 0,
        hour,
        trafficScore: 0,
      }))
      const minuteCounts = Array.from({ length: 60 }, () => 0)

      for (const payment of data ?? []) {
        if (!payment.completed_at) continue

        const completedAt = new Date(payment.completed_at)
        const point = points[completedAt.getHours()]
        if (!point) continue
        point.amount += payment.amount ?? 0
        point.count += 1
        const minute = completedAt.getMinutes()
        minuteCounts[minute] = (minuteCounts[minute] ?? 0) + 1
      }

      const maxCount = Math.max(...points.map((point) => point.count), 0)
      for (const point of points) {
        point.trafficScore = maxCount > 0 && point.count > 0 ? Math.ceil((point.count / maxCount) * 10) : 0
      }

      const peakHour = points.reduce<HourlyPaymentPoint | null>((current, point) => {
        if (!current) return point.count > 0 ? point : null
        if (point.count > current.count) return point
        if (point.count === current.count && point.amount > current.amount) return point
        return current
      }, null)
      const peakMinuteCount = Math.max(...minuteCounts)
      const peakMinute = peakMinuteCount > 0 ? minuteCounts.findIndex((count) => count === peakMinuteCount) : null

      return {
        peakHour,
        peakMinute,
        points,
        totalAmount: points.reduce((sum, point) => sum + point.amount, 0),
        totalCount: points.reduce((sum, point) => sum + point.count, 0),
      } satisfies PaymentTrafficAnalytics
    },
  })
}
