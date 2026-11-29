import { Check, Loader2, Palette, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '../../lib/i18n/I18nContext'
import { ACCENT_COLORS, ACCENT_SWATCH, type AccentColor, applyAccent, getStoredAccent } from '../../lib/theme/accent'
import { saveAccentToAccount, useSaveAccent } from '../../lib/theme/accentApi'
import { useTheme } from '../../lib/theme/ThemeContext'
import { cn } from '../../lib/utils/cn'
import { Button } from '../ui/Button'

const accentLabelKey: Record<AccentColor, string> = {
  emerald: 'accent.emerald',
  amber: 'accent.amber',
  blue: 'accent.blue',
  violet: 'accent.violet',
}

/**
 * Выбор цвета интерфейса для настроек: выбранный цвет сразу показывается
 * как предпросмотр, «Сохранить» запоминает его в аккаунте.
 * Если уйти без сохранения — возвращается прежний цвет.
 */
export function AccentColorPicker() {
  const { t } = useI18n()
  const { accent } = useTheme()
  const [draft, setDraft] = useState<AccentColor>(accent)
  const [message, setMessage] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null)
  const saveAccent = useSaveAccent()

  // Предпросмотр: применяем выбранный цвет, при уходе со страницы возвращаем сохранённый.
  useEffect(() => {
    applyAccent(draft)
  }, [draft])
  useEffect(() => () => applyAccent(getStoredAccent()), [])

  const save = async () => {
    setMessage(null)
    try {
      const result = await saveAccent.mutateAsync(draft)
      setMessage(
        result.savedToAccount
          ? { tone: 'success', text: t('accent.saved') }
          : { tone: 'info', text: t('accent.savedOnDevice') },
      )
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : t('accent.saveFailed') })
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <Palette aria-hidden="true" className="size-4 text-emerald-700" />
        {t('accent.title')}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={t('accent.title')}>
        {ACCENT_COLORS.map((item) => {
          const isSelected = draft === item
          return (
            <button
              aria-checked={isSelected}
              className={cn(
                'flex min-h-12 items-center gap-2.5 rounded-lg border px-3 text-left transition-colors',
                isSelected ? 'border-2 bg-slate-50' : 'border-slate-200 hover:bg-slate-50',
              )}
              key={item}
              onClick={() => {
                setDraft(item)
                setMessage(null)
              }}
              role="radio"
              style={isSelected ? { borderColor: ACCENT_SWATCH[item].swatch } : undefined}
              type="button"
            >
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full"
                style={{ backgroundColor: ACCENT_SWATCH[item].swatch }}
              >
                {isSelected ? <Check className="size-4 text-white" /> : null}
              </span>
              <span className="min-w-0 truncate text-sm font-medium text-slate-800">{t(accentLabelKey[item])}</span>
            </button>
          )
        })}
      </div>
      <p className="text-xs leading-5 text-slate-500">{t('accent.hint')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={saveAccent.isPending || draft === accent} onClick={save} type="button">
          {saveAccent.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {t('accent.save')}
        </Button>
        {message ? (
          <span
            className={cn(
              'text-sm',
              message.tone === 'success' && 'text-success-700',
              message.tone === 'info' && 'text-amber-700',
              message.tone === 'error' && 'text-red-700',
            )}
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** Компактный выбор цвета для меню сотрудника: сохраняется сразу по нажатию. */
export function AccentColorDots() {
  const { t } = useI18n()
  const { accent, setAccent } = useTheme()

  return (
    <div className="flex min-h-10 min-w-0 items-center justify-between gap-2 px-1.5">
      <span className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-slate-700">
        <Palette aria-hidden="true" className="size-4 text-slate-500" />
        {t('accent.titleShort')}
      </span>
      <div className="flex shrink-0 items-center gap-1.5" role="radiogroup" aria-label={t('accent.title')}>
        {ACCENT_COLORS.map((item) => (
          <button
            aria-checked={accent === item}
            aria-label={t(accentLabelKey[item])}
            className={cn(
              'grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-[var(--theme-surface,#fff)] transition-shadow',
              accent === item ? 'ring-2 ring-slate-400' : 'hover:ring-2 hover:ring-slate-200',
            )}
            key={item}
            onClick={() => {
              setAccent(item)
              void saveAccentToAccount(item).catch(() => {})
            }}
            role="radio"
            style={{ backgroundColor: ACCENT_SWATCH[item].swatch }}
            title={t(accentLabelKey[item])}
            type="button"
          >
            {accent === item ? <Check aria-hidden="true" className="size-3.5 text-white" /> : null}
          </button>
        ))}
      </div>
    </div>
  )
}
