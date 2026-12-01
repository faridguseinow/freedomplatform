import { Download, Share, SquarePlus, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { OrganizationLogo } from '../../components/common/OrganizationLogo'
import { useAuth } from '../../hooks/useAuth'
import { USER_ROLES } from '../../types/roles'
import { useI18n } from '../i18n/I18nContext'
import {
  canPromptInstall,
  INSTALL_DISMISS_KEY,
  isInstallPromptSuppressed,
  isIosSafari,
  isRunningStandalone,
  promptInstall,
  subscribeInstallPrompt,
} from './installPrompt'
import { useBrandOrganization } from './useBrandOrganization'

const DISMISS_KEY = INSTALL_DISMISS_KEY
const DISMISS_FOR_MS = 14 * 24 * 60 * 60 * 1000
const SHOW_DELAY_MS = 3500

function wasRecentlyDismissed() {
  try {
    const value = Number(window.localStorage.getItem(DISMISS_KEY))
    return Number.isFinite(value) && Date.now() - value < DISMISS_FOR_MS
  } catch {
    return false
  }
}

function rememberDismiss() {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()))
  } catch {
    // Нет доступа к хранилищу — просто скрываем до перезагрузки.
  }
}

/**
 * Ненавязчивое предложение установить приложение — только в браузере и только пока оно не установлено.
 * В клубе предлагается приложение клуба (его логотип и название), приложение Freedom Platform —
 * только владельцу платформы. Закрыли — снова покажем не раньше чем через 14 дней.
 * На телефоне — карточка сверху (внизу живёт мобильная навигация), на планшете и компьютере — справа снизу.
 */
export function InstallAppPrompt() {
  const { t } = useI18n()
  const { role } = useAuth()
  const brandOrganization = useBrandOrganization()
  const isPlatformOwner = role === USER_ROLES.platformOwner
  const appName = brandOrganization?.name ?? 'Freedom Platform'
  const canInstall = useSyncExternalStore(subscribeInstallPrompt, canPromptInstall, () => false)
  const suppressed = useSyncExternalStore(subscribeInstallPrompt, isInstallPromptSuppressed, () => false)
  const [ready, setReady] = useState(false)
  const [dismissed, setDismissed] = useState(() => wasRecentlyDismissed())
  const [standalone] = useState(() => isRunningStandalone())
  const [iosSafari] = useState(() => isIosSafari())

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), SHOW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const hasAudience = Boolean(brandOrganization) || isPlatformOwner
  const visible =
    ready && hasAudience && !dismissed && !suppressed && !standalone && (canInstall || iosSafari)
  if (!visible) return null

  const close = () => {
    rememberDismiss()
    setDismissed(true)
  }

  const install = async () => {
    const outcome = await promptInstall()
    if (outcome !== 'accepted') rememberDismiss()
    setDismissed(true)
  }

  return (
    <aside
      aria-live="polite"
      className="fixed inset-x-4 top-[max(env(safe-area-inset-top),0.75rem)] z-[60] animate-fade-in md:inset-x-auto md:top-auto md:right-6 md:bottom-6 md:w-[380px]"
      role="dialog"
      aria-label={t('pwa.installTitleNamed', { name: appName })}
    >
      <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_18px_50px_rgba(15,23,42,0.18)]">
        {brandOrganization ? (
          <OrganizationLogo className="size-12 shrink-0 rounded-xl text-lg" organization={brandOrganization} />
        ) : (
          <img
            alt=""
            className="size-12 shrink-0 rounded-xl border border-slate-100"
            height={48}
            src="/pwa/logo-192.png"
            width={48}
          />
        )}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="text-[15px] font-semibold leading-5 text-slate-950">
            {t('pwa.installTitleNamed', { name: appName })}
          </p>
          {canInstall ? (
            <>
              <p className="text-sm leading-5 text-slate-600">{t('pwa.installDescription')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                  onClick={() => void install()}
                  type="button"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {t('pwa.installAction')}
                </button>
                <button
                  className="inline-flex min-h-10 items-center rounded-lg px-3 font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                  onClick={close}
                  type="button"
                >
                  {t('pwa.installLater')}
                </button>
              </div>
            </>
          ) : (
            <ol className="mt-1 grid gap-1.5 text-sm leading-5 text-slate-600">
              <li className="flex items-center gap-2">
                <Share aria-hidden="true" className="size-4 shrink-0 text-emerald-700" />
                <span>{t('pwa.iosStepShare')}</span>
              </li>
              <li className="flex items-center gap-2">
                <SquarePlus aria-hidden="true" className="size-4 shrink-0 text-emerald-700" />
                <span>{t('pwa.iosStepAdd')}</span>
              </li>
            </ol>
          )}
        </div>
        <button
          aria-label={t('pwa.installClose')}
          className="-mr-1 -mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          onClick={close}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
    </aside>
  )
}
