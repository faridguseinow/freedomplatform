import { Trophy } from 'lucide-react'
import { useI18n } from '../../../lib/i18n/I18nContext'
import type { ComboRow } from '../../../lib/supabase/database.types'
import type { ComboUsage } from '../catalog/comboApi'

const TOP_SIZE = 5

/** Популярность комбо за всё время, вместе с архивными: сколько раз продано и пятёрка лидеров. */
export function ComboUsageStats({ combos, usage }: { combos: ComboRow[]; usage: Map<string, ComboUsage> }) {
  const { t } = useI18n()
  const totals = [...usage.values()].reduce(
    (sum, item) => ({ total: sum.total + item.total, recent: sum.recent + item.recent }),
    { total: 0, recent: 0 },
  )
  const top = combos
    .map((combo) => ({ combo, total: usage.get(combo.id)?.total ?? 0 }))
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, TOP_SIZE)
  const best = top[0]?.total ?? 0

  if (!top.length) return null

  return (
    <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-6">
      <dl className="grid grid-cols-2 content-start gap-3 lg:grid-cols-1">
        <div>
          <dt className="text-xs text-slate-500">{t('combo.usageTotal')}</dt>
          <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-950">{totals.total}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t('combo.usageRecent')}</dt>
          <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-950">{totals.recent}</dd>
        </div>
      </dl>
      <div className="grid min-w-0 gap-2.5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
          <Trophy aria-hidden="true" className="size-4 text-amber-700" />
          {t('combo.usageTop')}
        </h3>
        <ol className="grid gap-2.5">
          {top.map(({ combo, total }) => (
            <li className="grid gap-1" key={combo.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-slate-700" title={combo.name}>
                  {combo.name}
                  {combo.status === 'archived' ? <span className="text-slate-500"> · {t('combo.usageArchived')}</span> : null}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-950">{total}</span>
              </div>
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${(total / best) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
