import { ImageIcon, Search, SearchX, UtensilsCrossed, WifiOff, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Modal, ModalCloseButton } from '../../components/ui/Modal'
import { publicMenuTexts, type PublicMenuTexts } from '../../lib/i18n/publicMenuTexts'
import {
  getStoredSystemLanguage,
  languageLabels,
  saveStoredSystemLanguage,
  supportedLanguages,
  type SystemLanguage,
} from '../../lib/i18n/translations'
import { CURRENCY_SYMBOLS } from '../../lib/money/currencySymbols'
import { cn } from '../../lib/utils/cn'
import { usePublicMenu } from './publicMenuApi'
import { buildSections, formatComponentAmount, formatMenuPrice, type PublicMenuItem } from './publicMenuModel'

type ViewContext = {
  currency: string
  images: Record<string, string>
  language: SystemLanguage
  texts: PublicMenuTexts
}

/** Высота липкой панели с поиском и категориями: раздел не должен прятаться под ней. */
const STICKY_OFFSET = 124

export function PublicMenuPage({ slug }: { slug: string }) {
  const [language, setLanguage] = useState<SystemLanguage>(getStoredSystemLanguage)
  const { retry, state } = usePublicMenu(slug)
  const texts = publicMenuTexts[language]
  const organizationName = state.status === 'ready' ? state.menu.organization.name : null

  useEffect(() => {
    document.documentElement.lang = language
    document.title = organizationName ? `${organizationName} · ${texts.menu}` : texts.menu
  }, [language, organizationName, texts])

  const changeLanguage = (next: SystemLanguage) => {
    saveStoredSystemLanguage(next)
    setLanguage(next)
  }

  if (state.status === 'loading') return <MenuSkeleton />

  if (state.status !== 'ready') {
    const isError = state.status === 'error'
    return (
      <main className="grid min-h-svh place-items-center bg-white px-6">
        <Message
          hint={isError ? texts.errorHint : texts.notFoundHint}
          icon={isError ? WifiOff : UtensilsCrossed}
          title={isError ? texts.error : texts.notFound}
        >
          {isError ? (
            <button
              className="mt-2 min-h-11 rounded-full bg-neutral-950 px-6 text-sm font-semibold text-white"
              onClick={retry}
              type="button"
            >
              {texts.retry}
            </button>
          ) : null}
        </Message>
      </main>
    )
  }

  return <MenuView language={language} onLanguageChange={changeLanguage} state={state} texts={texts} />
}

function MenuView({
  language,
  onLanguageChange,
  state,
  texts,
}: {
  language: SystemLanguage
  onLanguageChange: (language: SystemLanguage) => void
  state: Extract<ReturnType<typeof usePublicMenu>['state'], { status: 'ready' }>
  texts: PublicMenuTexts
}) {
  const { images, menu } = state
  const { organization } = menu
  const [search, setSearch] = useState('')
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const sections = useMemo(
    () => buildSections(menu, search, { combos: texts.combos, other: texts.other }),
    [menu, search, texts],
  )
  const { activeKey, scrollTo } = useActiveSection(sections.map((section) => section.key).join('|'))
  const context: ViewContext = {
    currency: CURRENCY_SYMBOLS[organization.currency_code] ?? organization.currency_code,
    images,
    language,
    texts,
  }
  const openItem = openItemId ? menu.items.find((item) => item.id === openItemId) : undefined
  const logo = organization.logo_path ? images[organization.logo_path] : undefined

  return (
    <div className="min-h-svh bg-white text-neutral-950">
      <header className="mx-auto flex max-w-6xl items-center gap-3.5 px-4 pb-3 pt-5 sm:px-6 sm:pt-8">
        <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-neutral-950 text-2xl font-bold text-white sm:size-20">
          {logo ? <img alt="" className="size-full object-cover" src={logo} /> : organization.name.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold tracking-tight sm:text-4xl">{organization.name}</h1>
          <p className="line-clamp-2 text-sm text-neutral-500 sm:text-base">{organization.tagline ?? texts.menu}</p>
        </div>
        <div aria-label={texts.language} className="flex shrink-0 self-start rounded-full bg-neutral-100 p-1" role="group">
          {supportedLanguages.map((code) => (
            <button
              aria-label={languageLabels[code]}
              aria-pressed={code === language}
              className={cn(
                'min-h-8 rounded-full px-2.5 text-xs font-semibold uppercase text-neutral-500 transition-colors',
                code === language && 'bg-white text-neutral-950 shadow-sm',
              )}
              key={code}
              onClick={() => onLanguageChange(code)}
              type="button"
            >
              {code}
            </button>
          ))}
        </div>
      </header>

      <div className="sticky top-0 z-20 border-b border-neutral-100 bg-white/95 backdrop-blur">
        <div className="mx-auto grid max-w-6xl gap-2.5 px-4 pb-2.5 pt-2 sm:px-6">
          <label className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-neutral-400" />
            <input
              aria-label={texts.search}
              className="min-h-12 w-full rounded-2xl border border-transparent bg-neutral-100 pl-12 pr-12 text-base outline-none transition-colors placeholder:text-neutral-500 focus:border-amber-400 focus:bg-white [&::-webkit-search-cancel-button]:hidden"
              enterKeyHint="search"
              onChange={(event) => setSearch(event.target.value)}
              placeholder={texts.search}
              type="search"
              value={search}
            />
            {search ? (
              <button
                aria-label={texts.clear}
                className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-neutral-500"
                onClick={() => setSearch('')}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </label>
          <CategoryTabs
            activeKey={activeKey}
            label={texts.categories}
            onSelect={scrollTo}
            sections={sections}
          />
        </div>
      </div>

      <main className="mx-auto grid max-w-6xl gap-9 px-4 pb-16 pt-6 sm:px-6">
        {sections.map((section) => (
          <section
            aria-labelledby={`title-${section.key}`}
            data-menu-section={section.key}
            key={section.key}
            style={{ scrollMarginTop: STICKY_OFFSET }}
          >
            <h2 className="mb-3.5 text-xl font-bold tracking-tight sm:text-2xl" id={`title-${section.key}`}>
              {section.name}
            </h2>
            <ul
              className={cn(
                'grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4',
                section.key !== 'combos' && 'xl:grid-cols-5',
              )}
            >
              {section.items.map((item) => (
                <li className="min-w-0" key={item.id}>
                  <ItemCard context={context} item={item} onOpen={() => setOpenItemId(item.id)} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        {sections.length === 0 ? (
          <div className="py-16">
            {menu.items.length ? (
              <Message hint={texts.noResultsHint} icon={SearchX} title={texts.noResults} />
            ) : (
              <Message icon={UtensilsCrossed} title={texts.empty} />
            )}
          </div>
        ) : null}
      </main>

      <footer className="border-t border-neutral-100 px-4 py-6 text-center text-xs text-neutral-500">Freedom Platform</footer>

      {openItem ? <ItemSheet context={context} item={openItem} onClose={() => setOpenItemId(null)} /> : null}
    </div>
  )
}

/** Подсвечивает категорию, которую сейчас видно, и прокручивает к выбранной. */
function useActiveSection(signature: string) {
  const [activeKey, setActiveKey] = useState<string | null>(null)

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-menu-section]'))
      const isAtEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      const passed = nodes.filter((node) => node.getBoundingClientRect().top <= STICKY_OFFSET + 40)
      const current = isAtEnd && window.scrollY > 0 ? nodes.at(-1) : (passed.at(-1) ?? nodes[0])
      setActiveKey(current?.dataset.menuSection ?? null)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [signature])

  const scrollTo = (key: string) =>
    document.querySelector(`[data-menu-section="${key}"]`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })

  return { activeKey, scrollTo }
}

function CategoryTabs({
  activeKey,
  label,
  onSelect,
  sections,
}: {
  activeKey: string | null
  label: string
  onSelect: (key: string) => void
  sections: Array<{ key: string; name: string }>
}) {
  const listRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]')
    // Только по горизонтали: scrollIntoView сбил бы прокрутку самой страницы.
    if (list && active) list.scrollTo({ behavior: 'smooth', left: active.offsetLeft - list.clientWidth / 2 + active.clientWidth / 2 })
  }, [activeKey])

  return (
    <nav aria-label={label} className="relative -mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6" ref={listRef}>
      {sections.map((section) => {
        const isActive = section.key === activeKey
        return (
          <button
            aria-current={isActive}
            className={cn(
              'min-h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors',
              isActive ? 'bg-neutral-950 text-amber-300' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200',
            )}
            key={section.key}
            onClick={() => onSelect(section.key)}
            type="button"
          >
            {section.name}
          </button>
        )
      })}
    </nav>
  )
}

function Price({ className, context, item }: { className?: string; context: ViewContext; item: PublicMenuItem }) {
  if (item.price === null) return null
  return (
    <p className={cn('font-bold tabular-nums', className)}>
      {formatMenuPrice(item.price, context.language)} {context.currency}
      {item.is_hourly ? <span className="text-sm font-medium text-neutral-500"> / {context.texts.perHour}</span> : null}
    </p>
  )
}

function ItemPhoto({
  className,
  context,
  isWhole = false,
  item,
}: {
  className?: string
  context: ViewContext
  /** Показать фото целиком: на постерах комбо по краям есть текст. */
  isWhole?: boolean
  item: PublicMenuItem
}) {
  const url = item.image_path ? context.images[item.image_path] : undefined
  return (
    <div className={cn('relative grid place-items-center overflow-hidden rounded-2xl bg-neutral-100', className)}>
      {url ? (
        <img
          alt=""
          className={cn('absolute inset-0 size-full', item.kind !== 'combo' ? 'object-contain p-2.5 mix-blend-multiply' : isWhole ? 'object-contain' : 'object-cover')}
          decoding="async"
          loading="lazy"
          src={url}
        />
      ) : (
        <ImageIcon aria-hidden="true" className="size-7 text-neutral-300" />
      )}
      {item.is_featured && item.in_stock ? (
        <span className="absolute left-2.5 top-2.5 rounded-full bg-amber-300 px-2.5 py-1 text-xs font-bold text-neutral-950">
          {context.texts.hit}
        </span>
      ) : null}
      {!item.in_stock ? (
        <span className="absolute bottom-2.5 left-2.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-neutral-700 shadow-sm">
          {context.texts.outOfStock}
        </span>
      ) : null}
    </div>
  )
}

function ItemCard({ context, item, onOpen }: { context: ViewContext; item: PublicMenuItem; onOpen: () => void }) {
  const isCombo = item.kind === 'combo'
  const note = isCombo ? (item.components ?? []).map((component) => component.name).join(' · ') : item.description

  return (
    <button
      aria-haspopup="dialog"
      className="group grid w-full content-start gap-2.5 rounded-2xl text-left outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-4"
      onClick={onOpen}
      type="button"
    >
      <ItemPhoto
        className={cn('transition-transform duration-200 group-active:scale-[0.98]', isCombo ? 'aspect-[4/5]' : 'aspect-square', !item.in_stock && 'opacity-60')}
        context={context}
        item={item}
      />
      <span className={cn('grid gap-1 px-0.5', !item.in_stock && 'opacity-60')}>
        <Price className="text-lg leading-tight" context={context} item={item} />
        <span className="line-clamp-2 text-sm font-medium leading-snug sm:text-[15px]">{item.name}</span>
        {note ? <span className="line-clamp-2 text-xs leading-snug text-neutral-500">{note}</span> : null}
      </span>
    </button>
  )
}

function ItemSheet({ context, item, onClose }: { context: ViewContext; item: PublicMenuItem; onClose: () => void }) {
  const components = item.components ?? []
  return (
    <Modal ariaLabel={item.name} onClose={onClose}>
      <article className="relative w-full overflow-y-auto bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-neutral-950 shadow-2xl md:max-h-[92svh] md:max-w-lg md:rounded-3xl md:p-5">
        <ModalCloseButton
          aria-label={context.texts.close}
          className="absolute right-6 top-6 z-10 grid size-10 place-items-center rounded-full bg-white text-neutral-950 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-amber-400 md:right-7 md:top-7"
        >
          <X aria-hidden="true" className="size-5" />
        </ModalCloseButton>
        <ItemPhoto className="h-[56svh] w-full md:h-[52svh]" context={context} isWhole item={item} />
        <h2 className="mt-4 text-xl font-bold leading-snug tracking-tight">{item.name}</h2>
        <Price className="mt-1 text-2xl" context={context} item={item} />
        {item.description ? <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-neutral-600">{item.description}</p> : null}
        {components.length ? (
          <>
            <h3 className="mt-5 text-sm font-semibold text-neutral-500">{context.texts.contents}</h3>
            <ul className="mt-1 divide-y divide-neutral-100">
              {components.map((component, index) => (
                <li className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]" key={`${component.name}-${index}`}>
                  <span className="min-w-0 font-medium">{component.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-neutral-500">
                    {formatComponentAmount(component, context.texts)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </article>
    </Modal>
  )
}

function Message({ children, hint, icon: Icon, title }: { children?: ReactNode; hint?: string; icon: LucideIcon; title: string }) {
  return (
    <div className="grid justify-items-center gap-2 text-center text-neutral-950">
      <Icon aria-hidden="true" className="mb-1 size-9 text-neutral-400" />
      <p className="text-lg font-bold">{title}</p>
      {hint ? <p className="text-sm text-neutral-500">{hint}</p> : null}
      {children}
    </div>
  )
}

function MenuSkeleton() {
  return (
    <main aria-busy="true" className="min-h-svh bg-white">
      <div className="mx-auto grid max-w-6xl gap-5 px-4 pt-5 sm:px-6 sm:pt-8">
        <div className="flex items-center gap-3.5">
          <div className="skeleton size-16 rounded-2xl sm:size-20" />
          <div className="skeleton h-8 w-40 rounded-lg" />
        </div>
        <div className="skeleton h-12 rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <div className="skeleton aspect-square rounded-2xl" key={index} />
          ))}
        </div>
      </div>
    </main>
  )
}
