import { useState } from 'react'
import { BackLink } from '../../../components/ui/BackLink'
import { FilterMenu } from '../../../components/ui/FilterMenu'
import {
  Activity,
  CalendarClock,
  Landmark,
  LayoutDashboard,
  Loader2,
  MapPin,
  MonitorSmartphone,
  ReceiptText,
  Settings2,
  Timer,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { EmptyState } from '../../../components/common/EmptyState'
import { useAuth } from '../../../hooks/useAuth'
import { formatNumericDateTime, formatNumericTime } from '../../../lib/i18n/dateTime'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { cn } from '../../../lib/utils/cn'
import type { ActivityArea, ActivityCategory, ActivityDetail, ActivityEvent } from '../activity/activityApi'
import { useAdminActivityEvents } from '../activity/activityApi'
import { SkeletonList } from '../../../components/ui/Skeleton'

const categoryOrder: Array<ActivityCategory | 'all'> = [
  'all',
  'places',
  'orders',
  'sessions',
  'payments',
  'shifts',
  'finance',
  'admin',
  'other',
]

const categoryLabels: Record<ActivityCategory | 'all', string> = {
  all: 'activity.category.all',
  places: 'activity.category.places',
  orders: 'activity.category.orders',
  sessions: 'activity.category.sessions',
  payments: 'activity.category.payments',
  shifts: 'activity.category.shifts',
  finance: 'activity.category.finance',
  admin: 'activity.category.admin',
  other: 'activity.category.other',
}

const categoryIcons: Record<ActivityCategory, LucideIcon> = {
  places: MapPin,
  orders: ReceiptText,
  sessions: Timer,
  payments: Wallet,
  shifts: CalendarClock,
  finance: Landmark,
  admin: Settings2,
  other: Activity,
}

/** Day key in the viewer's local time, so the groups match the times shown. */
const localDayKey = (value: string) => {
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function groupByDay(events: ActivityEvent[]) {
  const groups: { day: string; events: ActivityEvent[] }[] = []
  for (const event of events) {
    const day = localDayKey(event.createdAt)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.events.push(event)
    else groups.push({ day, events: [event] })
  }
  return groups
}

function formatDayLabel(day: string, t: (key: string) => string) {
  const [year, month, date] = day.split('-')
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const numeric = `${date}.${month}.${year}`
  if (day === localDayKey(today.toISOString())) return `${t('activity.today')} · ${numeric}`
  if (day === localDayKey(yesterday.toISOString())) return `${t('activity.yesterday')} · ${numeric}`
  return numeric
}

export function AdminActivityPage() {
  const { currentOrganization, organizationId } = useAuth()
  const { t } = useI18n()
  const activityQuery = useAdminActivityEvents(organizationId)
  const events = activityQuery.data ?? []
  const [category, setCategory] = useState<ActivityCategory | 'all'>('all')
  const [area, setArea] = useState<ActivityArea | 'all'>('all')
  const [actor, setActor] = useState('all')

  const categoryCounts = new Map<ActivityCategory, number>()
  for (const event of events) categoryCounts.set(event.category, (categoryCounts.get(event.category) ?? 0) + 1)

  const availableCategories = categoryOrder.filter((item) => item === 'all' || categoryCounts.has(item))
  const actors = [...new Map(events.map((event) => [event.actorUserId ?? `system:${event.actorName}`, event.actorName])).entries()]
    .sort((left, right) => left[1].localeCompare(right[1], getCurrentLocale()))
  const filteredEvents = events.filter((event) =>
    (category === 'all' || event.category === category) &&
    (area === 'all' || event.area === area) &&
    (actor === 'all' || (event.actorUserId ?? `system:${event.actorName}`) === actor),
  )
  const detailLabel = (detail: ActivityDetail) => t(detail.key, {
    from: detail.from,
    to: detail.to,
    value: detail.translateValue && detail.value !== undefined ? t(String(detail.value)) : detail.value,
  })

  if (!currentOrganization) {
    return (
      <EmptyState
        description={t('ui.aktivnaya_organizatsiya_ne_vybrana_ili_dostup_byl_pr_4d9ff46')}
        icon={Activity}
        title={t('ui.zhurnal_deystviy_nedostupen_4357bdb')}
      />
    )
  }

  return (
    <section className="grid gap-4">
      <header className="grid gap-1">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <BackLink mobileOnly to="/admin/settings" />
          <h2 className="min-w-0 text-2xl font-semibold tracking-normal text-slate-950 sm:text-3xl">
            {t('activity.title')}
          </h2>
        </div>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          {t('activity.description')}
        </p>
      </header>

      {events.length ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-500">{t('activity.resultCount', { count: filteredEvents.length })}</p>
          <FilterMenu
            groups={[
              {
                key: 'category',
                label: t('activity.operationFilter'),
                defaultValue: 'all',
                value: category,
                display: 'select',
                options: availableCategories.map((item) => ({
                  value: item,
                  label: t(categoryLabels[item]),
                  count: item === 'all' ? events.length : categoryCounts.get(item as ActivityCategory),
                })),
              },
              {
                key: 'area',
                label: t('activity.areaLabel'),
                defaultValue: 'all',
                value: area,
                options: (['all', 'admin', 'workspace'] as const).map((item) => ({
                  value: item,
                  label: t(`activity.area.${item}`),
                })),
              },
              {
                key: 'actor',
                label: t('activity.authorFilter'),
                defaultValue: 'all',
                value: actor,
                display: 'select',
                options: [
                  { value: 'all', label: t('activity.authorAll') },
                  ...actors.map(([id, name]) => ({ value: id, label: name })),
                ],
              },
            ]}
            onApply={(values) => {
              setCategory((values.category ?? 'all') as ActivityCategory | 'all')
              setArea((values.area ?? 'all') as ActivityArea | 'all')
              setActor(values.actor ?? 'all')
            }}
          />
        </div>
      ) : null}

      {activityQuery.isLoading ? (
        <SkeletonList rows={8} />
      ) : null}

      {!activityQuery.isLoading && !events.length ? (
        <EmptyState
          description={t('activity.emptyDescription')}
          icon={Activity}
          title={t('ui.deystviy_poka_net_0ce75fe')}
        />
      ) : null}

      {!activityQuery.isLoading && events.length && !filteredEvents.length ? (
        <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
          {t('activity.filterEmpty')}
        </p>
      ) : null}

      {filteredEvents.length ? (
        <div className="grid gap-5">
          {groupByDay(filteredEvents).map((group) => (
            <section aria-label={formatDayLabel(group.day, t)} className="grid gap-2" key={group.day}>
              <div className="flex items-baseline justify-between gap-3 px-1">
                <h3 className="text-sm font-semibold text-slate-950">{formatDayLabel(group.day, t)}</h3>
                <span className="text-xs text-slate-500">{t('activity.dayCount', { count: group.events.length })}</span>
              </div>
              <ol className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                {group.events.map((event) => {
                  const Icon = categoryIcons[event.category]
                  const AreaIcon = event.area === 'workspace' ? MonitorSmartphone : LayoutDashboard
                  return (
                    <li className="flex min-w-0 gap-3 border-t border-slate-100 px-3 py-3 first:border-t-0 sm:px-4" key={event.id}>
                      <span
                        aria-hidden="true"
                        className={cn('activity-tone mt-0.5 grid size-9 shrink-0 place-items-center rounded-full', `activity-tone--${event.category}`)}
                      >
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <p className="min-w-0 break-words text-sm leading-5 text-slate-700">
                            <span className="font-semibold text-slate-950">{event.actorName}</span>{' '}
                            {t(event.actionLabel)}
                          </p>
                          <time
                            className="shrink-0 pt-0.5 text-xs font-medium tabular-nums text-slate-500"
                            dateTime={event.createdAt}
                            title={formatNumericDateTime(event.createdAt)}
                          >
                            {formatNumericTime(event.createdAt)}
                          </time>
                        </div>
                        {event.details.length ? (
                          <ul className="mt-1.5 flex flex-wrap gap-1.5">
                            {event.details.map((detail, index) => (
                              <li
                                className={cn(
                                  'max-w-full break-words rounded-md border border-slate-200 px-2 py-0.5 text-xs leading-5',
                                  detail.emphasis ? 'font-semibold text-slate-950' : 'text-slate-600',
                                )}
                                key={`${detail.key}-${index}`}
                              >
                                {detailLabel(detail)}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className={cn('activity-tone-text font-medium', `activity-tone--${event.category}`)}>
                            {t(categoryLabels[event.category])}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <AreaIcon aria-hidden="true" className="size-3.5" />
                            {t(`activity.area.${event.area}`)}
                          </span>
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </div>
      ) : null}

      {activityQuery.isLoadingMore ? (
        <p className="flex items-center justify-center gap-2 py-2 text-sm text-slate-500" role="status">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          {t('activity.loadingMore')}
        </p>
      ) : null}
    </section>
  )
}
