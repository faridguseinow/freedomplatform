import { HelpLink } from '../../help/components/HelpLink'
import { getCurrencySymbol } from '../../../lib/money/currency'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { ChevronRight, Eye, ReceiptText, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import type { OrderStatus } from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { orderStatusLabel } from '../../orders/employeeOrdersApi'
import { formatOrderDisplayNumber } from '../../orders/orderDisplay'
import type { AdminOrderRow } from '../../orders/ordersApi'
import { useAdminOrders } from '../../orders/ordersApi'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { FilterMenu } from '../../../components/ui/FilterMenu'

type StatusFilter = OrderStatus | 'all'

const statusFilters = ['all', 'open', 'waiting_payment', 'paid', 'unpaid', 'payment_refused', 'moved', 'cancelled'] as const
const isStatusFilter = (value: string | undefined): value is StatusFilter =>
  (statusFilters as readonly string[]).includes(value ?? '')

const formatMoney = (value: number | null | undefined) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 2 }).format(value ?? 0) + ' ' + getCurrencySymbol()

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return '-'
  return new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
  }).format(new Date(value))
}

const statusAccent: Record<OrderStatus, string> = {
  open: 'bg-cyan-500',
  waiting_payment: 'bg-amber-500',
  paid: 'bg-emerald-500',
  unpaid: 'bg-red-500',
  payment_refused: 'bg-red-500',
  moved: 'bg-blue-500',
  cancelled: 'bg-slate-300',
}

const statusClass: Record<OrderStatus, string> = {
  open: 'bg-cyan-50 text-cyan-800',
  waiting_payment: 'bg-amber-50 text-amber-800',
  paid: 'bg-success-50 text-success-800',
  unpaid: 'bg-red-50 text-red-700',
  payment_refused: 'bg-red-50 text-red-700',
  moved: 'bg-blue-50 text-blue-700',
  cancelled: 'bg-slate-100 text-slate-600',
}

export function AdminOrdersPage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  const [status, setStatus] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const ordersQuery = useAdminOrders(organizationId, status)
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data])
  const buildAdminPath = (path: string) =>
    getTenantRoutePath(path, currentOrganization?.slug)
  const visibleOrders = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return orders
    return orders.filter((order) =>
      [
        String(order.order_number),
        order.current_place_name_snapshot,
        order.customer_label,
        order.payment_refusal_comment,
        order.comment,
        order.items_preview.join(' '),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
    )
  }, [orders, search])
  const statusBadge = (orderStatus: OrderStatus) => (
    <span className={cn('inline-flex rounded-md px-2 py-1 text-xs font-semibold', statusClass[orderStatus])}>
      {t(orderStatusLabel[orderStatus] ?? orderStatus)}
    </span>
  )
  const orderPlace = (order: AdminOrderRow) => order.current_place_name_snapshot ?? t("ui.bez_mesta_da3a88d")
  const orderNote = (order: AdminOrderRow) => order.payment_refusal_comment ?? order.comment
  const itemsPreview = (order: AdminOrderRow) =>
    order.items_preview.length ? order.items_preview.join(', ') : t("ui.pozitsii_ne_ukazany_b87d5f2")

  return (
    <section className="grid gap-5">
      <header className="grid gap-2">
        <h2 className="text-2xl font-semibold text-slate-950 sm:text-3xl">{t("ui.zakazy_22ac845")}<HelpLink section="orders" /></h2>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          {t("ui.istoriya_prodazh_neoplachennye_zakazy_otkazy_ot_opla_0843ca8")}
        </p>
      </header>

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t("ui.poisk_6433b52")}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("ui.nomer_mesto_klient_022dfc8")}
            type="search"
            value={search}
          />
        </label>
        <FilterMenu
          groups={[{
            key: 'status',
            label: t("ui.status_f7f293b"),
            defaultValue: 'all',
            value: status,
            options: statusFilters.map((item) => ({
              value: item,
              label: item === 'all' ? t("ui.vse_fd08da7") : t(orderStatusLabel[item] ?? item),
            })),
          }]}
          onApply={(values) => {
            if (isStatusFilter(values.status)) setStatus(values.status)
          }}
        />
      </div>

      {ordersQuery.isLoading ? (
        <SkeletonList rows={8} />
      ) : null}

      <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm xl:block">
        <table className="w-full table-fixed divide-y divide-slate-200 text-sm">
          <thead className="whitespace-nowrap bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-28 px-3 py-2.5 text-left">{t("ui.zakaz_c7b64dd")}</th>
              <th className="w-[18%] px-3 py-2.5 text-left">{t("ui.mesto_klient_3ada2ee")}</th>
              <th className="px-3 py-2.5 text-left">{t("ui.sostav_c374072")}</th>
              <th className="w-24 px-3 py-2.5 text-right">{t("ui.itogo_d27a475")}</th>
              <th className="w-24 px-3 py-2.5 text-right">{t("ui.oplacheno_13d79e6")}</th>
              <th className="w-24 px-3 py-2.5 text-right">{t("ui.dolg_949c1d8")}</th>
              <th className="w-32 px-3 py-2.5 text-left">{t("ui.otkryt_v_c50a347")}</th>
              <th className="w-12 px-3 py-2.5"><span className="sr-only">{t("ui.detali_85a76a7")}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {visibleOrders.map((order) => (
              <tr className="align-top transition-colors hover:bg-slate-50" key={order.id}>
                <td className="px-3 py-2.5">
                  <div className="truncate font-semibold tabular-nums text-slate-950">{formatOrderDisplayNumber(order.order_number, order.customer_label)}</div>
                  <div className="mt-1">{statusBadge(order.status)}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="truncate font-medium text-slate-900" title={orderPlace(order)}>{orderPlace(order)}</div>
                  {order.status === 'moved' ? (
                    <div className="mt-1 truncate text-xs font-medium text-blue-700">
                      {t('orders.movedTo', {
                        number: order.moved_to_order_number_snapshot ?? '—',
                        place: order.moved_to_place_name_snapshot ?? t('adminOrderDetail.noPlace'),
                      })}
                    </div>
                  ) : null}
                  {orderNote(order) ? <div className="mt-1 truncate text-xs text-slate-500" title={orderNote(order) ?? undefined}>{orderNote(order)}</div> : null}
                </td>
                <td className="px-3 py-2.5">
                  <div className="truncate text-slate-700" title={itemsPreview(order)}>{itemsPreview(order)}</div>
                  <div className="mt-1 text-xs text-slate-500">{t("ui.pozitsiy_58206ed")}: {order.items_count}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-950">{formatMoney(order.total_amount)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-success-800">{formatMoney(order.paid_amount)}</td>
                <td className={cn('whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums', Number(order.unpaid_amount ?? 0) > 0 ? 'text-red-700' : 'text-slate-400')}>{formatMoney(order.unpaid_amount)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-slate-600">
                  <div>{formatDateTime(order.opened_at)}</div>
                  {order.closed_at ? <div className="mt-1 text-slate-400">→ {formatDateTime(order.closed_at)}</div> : null}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Link
                    aria-label={t("ui.otkryt_1259571")}
                    className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950"
                    title={t("ui.otkryt_1259571")}
                    to={buildAdminPath(`/admin/orders/${order.id}`)}
                  >
                    <Eye className="size-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-2 xl:hidden">
        {visibleOrders.map((order) => (
          <Link
            className="relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 overflow-hidden rounded-lg border border-slate-200 bg-white py-2.5 pl-4 pr-2 shadow-sm transition-colors hover:border-emerald-200 active:bg-slate-50"
            key={order.id}
            to={buildAdminPath(`/admin/orders/${order.id}`)}
          >
            <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', statusAccent[order.status])} />
            <div className="min-w-0">
              <h3 className="flex min-w-0 items-baseline gap-1.5 text-[15px] font-semibold text-slate-950">
                <span className="shrink-0 tabular-nums">{formatOrderDisplayNumber(order.order_number, order.customer_label)}</span>
                <span className="truncate font-medium text-slate-700">{orderPlace(order)}</span>
              </h3>
              <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
                <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold', statusClass[order.status])}>
                  {t(orderStatusLabel[order.status] ?? order.status)}
                </span>
                <span className="shrink-0 tabular-nums">{formatDateTime(order.opened_at)}</span>
                {order.status === 'moved' ? (
                  <span className="truncate font-medium text-blue-700">
                    → {t('orders.movedTo', {
                      number: order.moved_to_order_number_snapshot ?? '—',
                      place: order.moved_to_place_name_snapshot ?? t('adminOrderDetail.noPlace'),
                    })}
                  </span>
                ) : order.items_count ? (
                  <span className="truncate">· {itemsPreview(order)}</span>
                ) : null}
              </p>
            </div>
            <div className="text-right">
              <p className={cn(
                'whitespace-nowrap text-[15px] font-semibold tabular-nums',
                order.status === 'cancelled' ? 'text-slate-400 line-through' : 'text-slate-950',
              )}>
                {formatMoney(order.total_amount)}
              </p>
              {Number(order.unpaid_amount ?? 0) > 0 && order.status !== 'cancelled' ? (
                <p className="mt-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums text-red-700">
                  {t("ui.dolg_949c1d8")} {formatMoney(order.unpaid_amount)}
                </p>
              ) : null}
            </div>
            <ChevronRight aria-hidden="true" className="size-4 text-slate-400" />
          </Link>
        ))}
      </div>

      {!ordersQuery.isLoading && !visibleOrders.length ? (
        <div className="grid min-h-32 place-items-center rounded-lg border border-dashed border-slate-300 bg-white text-sm text-slate-600">
          <ReceiptText className="mb-2 size-6 text-slate-400" />
          {t("ui.zakazov_po_filtru_net_0a13454")}
        </div>
      ) : null}
    </section>
  )
}
