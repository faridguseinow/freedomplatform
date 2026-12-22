import { Clock, Package, X } from 'lucide-react'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { cn } from '../../../lib/utils/cn'
import { formatAzn } from './helpers/format'

export type ComboComponentView = {
  name: string
  type: 'product' | 'service' | null
  quantity: number | null
  includedMinutes: number | null
}

export type ComboDetails = {
  name: string
  price: number | null
  imagePath: string | null
  description: string | null
  components: ComboComponentView[]
  stockLabel: string | null
  stockClassName: string | null
}

const formatNumber = (value: number) =>
  new Intl.NumberFormat(getCurrentLocale(), { maximumFractionDigits: 3 }).format(value)

/**
 * Карточка комбо в меню сотрудника: крупное фото слева, состав справа.
 * На телефоне — во весь экран: фото сверху, состав под ним.
 */
export function ComboDetailsModal({ combo, onClose }: { combo: ComboDetails; onClose: () => void }) {
  const { t } = useI18n()

  return (
    <Modal ariaLabel={combo.name} onClose={onClose}>
      <article className="relative grid h-full w-full max-w-5xl grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-white shadow-2xl md:h-auto md:max-h-[min(88svh,46rem)] md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:grid-rows-none md:rounded-xl md:border md:border-slate-200">
        <ModalCloseButton
          aria-label={t('Закрыть')}
          className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full bg-slate-950/55 text-white backdrop-blur-sm transition hover:bg-slate-950/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white md:bg-slate-100 md:text-slate-600 md:backdrop-blur-none md:hover:bg-slate-200 md:hover:text-slate-950"
          type="button"
        >
          <X aria-hidden="true" className="size-5" />
        </ModalCloseButton>

        <div className="relative grid h-[44svh] min-h-0 place-items-center bg-slate-950 p-3 md:h-auto md:min-h-[28rem] md:p-5">
          <CatalogImage
            alt={combo.name}
            className="size-full max-h-full rounded-lg border-0 bg-transparent object-contain md:max-h-[min(80svh,42rem)]"
            imagePath={combo.imagePath}
          />
          <span className="absolute left-3 top-3 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 md:left-5 md:top-5">
            {t('ui.kombo_8cb8ded')}
          </span>
        </div>

        <div className="grid min-h-0 content-start gap-5 overflow-y-auto p-5 md:p-6">
          <header className="grid gap-3 pr-10">
            <h2 className="text-xl font-semibold leading-snug text-slate-950 md:text-2xl">{combo.name}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl font-bold leading-none tabular-nums text-emerald-700">{formatAzn(combo.price)}</span>
              {combo.stockLabel ? (
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums',
                    combo.stockClassName,
                  )}
                >
                  {combo.stockLabel}
                </span>
              ) : null}
            </div>
            {combo.description ? <p className="text-sm leading-6 text-slate-600">{combo.description}</p> : null}
          </header>

          <section className="grid gap-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t('menu.comboContents')}</h3>
              <span className="rounded-full border border-slate-200 px-2 py-0.5 text-xs tabular-nums text-slate-500">
                {combo.components.length}
              </span>
            </div>

            {combo.components.length ? (
              <ul className="grid gap-1.5">
                {combo.components.map((component, index) => {
                  const isService = component.type === 'service'
                  const Icon = isService ? Clock : Package
                  return (
                    <li
                      className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                      key={`${component.name}-${index}`}
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700">
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-950" title={component.name}>
                          {component.name}
                        </span>
                        {component.includedMinutes ? (
                          <span className="block text-xs text-slate-500">
                            {t('menu.comboMinutes', { count: component.includedMinutes })}
                          </span>
                        ) : null}
                      </span>
                      {component.quantity ? (
                        <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-sm font-semibold tabular-nums text-slate-950 shadow-sm">
                          ×{formatNumber(component.quantity)}
                        </span>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">{t('menu.comboNoContents')}</p>
            )}
          </section>
        </div>
      </article>
    </Modal>
  )
}
