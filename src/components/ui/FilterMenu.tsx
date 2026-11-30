import { Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../../lib/i18n/I18nContext'
import { cn } from '../../lib/utils/cn'

export type FilterOption = {
  value: string
  label: string
  /** Optional number shown next to the option (e.g. how many rows match). */
  count?: number | undefined
}

export type FilterGroup = {
  key: string
  label: string
  options: FilterOption[]
  value: string
  /** Value that means "not filtered"; groups with another value count in the badge. */
  defaultValue: string
  /** Chips by default; long lists (more than 8 options) switch to a dropdown automatically. */
  display?: 'chips' | 'select' | undefined
}

type FilterMenuProps = {
  groups: FilterGroup[]
  onApply: (values: Record<string, string>) => void
  className?: string
}

const PANEL_WIDTH = 320
const DESKTOP_QUERY = '(min-width: 640px)'

const valuesOf = (groups: FilterGroup[]) =>
  Object.fromEntries(groups.map((group) => [group.key, group.value]))

/**
 * Filter icon button with a counter of active filters (like on shopping sites).
 * The choice is made in a draft and takes effect only after "Apply".
 * Desktop: a dropdown under the button. Phone: a sheet from the bottom of the screen.
 */
export function FilterMenu({ className, groups, onApply }: FilterMenuProps) {
  const { t } = useI18n()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>(() => valuesOf(groups))
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(DESKTOP_QUERY).matches)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const activeCount = groups.filter((group) => group.value !== group.defaultValue).length
  const draftActiveCount = groups.filter((group) => (draft[group.key] ?? group.value) !== group.defaultValue).length

  const close = useCallback(() => {
    setIsOpen(false)
    buttonRef.current?.focus({ preventScroll: true })
  }, [])

  const open = () => {
    setDraft(valuesOf(groups))
    setIsOpen(true)
  }

  const apply = () => {
    onApply(draft)
    close()
  }

  const reset = () => {
    setDraft(Object.fromEntries(groups.map((group) => [group.key, group.defaultValue])))
  }

  useEffect(() => {
    const query = window.matchMedia(DESKTOP_QUERY)
    const update = () => setIsDesktop(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    if (!isOpen || !isDesktop) return
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) return
      const left = Math.min(
        Math.max(8, rect.right - PANEL_WIDTH),
        window.innerWidth - PANEL_WIDTH - 8,
      )
      setPosition({ top: rect.bottom + 8, left: Math.max(8, left) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [isDesktop, isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      close()
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener('pointerdown', handlePointer)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('pointerdown', handlePointer)
    }
  }, [close, isOpen])

  useEffect(() => {
    if (!isOpen || isDesktop) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [isDesktop, isOpen])

  const panel = (
    <div
      aria-label={t('filters.title')}
      className={cn(
        'z-[80] flex flex-col overflow-hidden border border-slate-200 bg-white text-slate-950 shadow-xl',
        isDesktop
          ? 'fixed max-h-[min(70svh,32rem)] rounded-lg animate-[fp-pop-down_160ms_ease-out]'
          : 'fixed inset-x-0 bottom-0 max-h-[85svh] rounded-t-2xl pb-[env(safe-area-inset-bottom)] animate-[fp-sheet-in_220ms_ease-out]',
      )}
      ref={panelRef}
      role="dialog"
      style={isDesktop && position ? { left: position.left, top: position.top, width: PANEL_WIDTH } : undefined}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <h3 className="inline-flex items-center gap-2 text-base font-semibold">
          <SlidersHorizontal aria-hidden="true" className="size-4 text-slate-500" />
          {t('filters.title')}
        </h3>
        <button
          aria-label={t('filters.close')}
          className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
          onClick={close}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 py-4">
        {groups.map((group) => {
          const current = draft[group.key] ?? group.value
          const asSelect = group.display === 'select' || (group.display !== 'chips' && group.options.length > 8)
          return (
            <fieldset className="grid min-w-0 gap-2" key={group.key}>
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{group.label}</legend>
              {asSelect ? (
                <select
                  className="min-h-11 w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                  onChange={(event) => setDraft((previous) => ({ ...previous, [group.key]: event.target.value }))}
                  value={current}
                >
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.count === undefined ? option.label : `${option.label} (${option.count})`}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {group.options.map((option) => {
                    const selected = current === option.value
                    return (
                      <button
                        aria-pressed={selected}
                        className={cn(
                          'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 !text-sm font-medium transition-colors',
                          selected
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                        )}
                        key={option.value}
                        onClick={() => setDraft((previous) => ({ ...previous, [group.key]: option.value }))}
                        type="button"
                      >
                        {selected ? <Check aria-hidden="true" className="size-3.5" /> : null}
                        {option.label}
                        {option.count !== undefined ? (
                          <span className={cn('text-xs tabular-nums', selected ? 'text-emerald-700' : 'text-slate-400')}>
                            {option.count}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
            </fieldset>
          )
        })}
      </div>

      <div className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2 border-t border-slate-100 px-4 py-3">
        <button
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 !text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          disabled={draftActiveCount === 0}
          onClick={reset}
          type="button"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t('filters.reset')}
        </button>
        <button
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 !text-sm font-semibold text-white hover:bg-emerald-800"
          onClick={apply}
          type="button"
        >
          {t('filters.apply')}
        </button>
      </div>
    </div>
  )

  return (
    <>
      <button
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={activeCount ? t('filters.buttonActive', { count: activeCount }) : t('filters.title')}
        className={cn(
          'relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border px-3 !text-sm font-medium transition-colors',
          activeCount
            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
          className,
        )}
        onClick={() => (isOpen ? close() : open())}
        ref={buttonRef}
        title={t('filters.title')}
        type="button"
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        <span className="hidden sm:inline">{t('filters.title')}</span>
        {activeCount ? (
          <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-emerald-700 px-1 text-[11px] font-bold leading-5 text-white ring-2 ring-white">
            {activeCount}
          </span>
        ) : null}
      </button>
      {isOpen
        ? createPortal(
          <>
            {!isDesktop ? (
              <div aria-hidden="true" className="fixed inset-0 z-[79] bg-slate-950/40 animate-[fp-fade-in_160ms_ease-out]" />
            ) : null}
            {panel}
          </>,
          document.body,
        )
        : null}
    </>
  )
}
