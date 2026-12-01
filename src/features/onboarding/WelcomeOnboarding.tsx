import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  LayoutGrid,
  ReceiptText,
  Share,
  Sparkles,
  SquarePlus,
  TrendingUp,
  UsersRound,
  X,
} from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { CatalogImage } from '../../components/common/CatalogImage'
import { Modal, ModalDismiss } from '../../components/ui/Modal'
import { useAuth } from '../../hooks/useAuth'
import { useI18n } from '../../lib/i18n/I18nContext'
import {
  canPromptInstall,
  isIosSafari,
  isRunningStandalone,
  promptInstall,
  setInstallPromptSuppressed,
  subscribeInstallPrompt,
} from '../../lib/pwa/installPrompt'
import { cn } from '../../lib/utils/cn'
import { USER_ROLES } from '../../types/roles'

const STORAGE_PREFIX = 'freedom-platform:welcome:v1'
const OPEN_DELAY_MS = 700
const STEP_COUNT = 3

function readSeen(key: string) {
  try {
    return window.localStorage.getItem(key) !== null
  } catch {
    return true
  }
}

function markSeen(key: string) {
  try {
    window.localStorage.setItem(key, new Date().toISOString())
  } catch {
    // ignore
  }
}

const firstName = (fullName: string | null | undefined) => fullName?.trim().split(/\s+/)[0] || null

/**
 * Приветствие владельца при первом входе в панель организации:
 * 1) знакомство с логотипом клуба, 2) что умеет система, 3) установка приложения и старт.
 * Показывается один раз на пользователя и организацию.
 */
export function WelcomeOnboarding() {
  const { currentOrganization, profile, role, user } = useAuth()

  const isDemoAccount = currentOrganization?.slug === 'demo' && user?.app_metadata.demo_account === true
  const storageKey =
    user && currentOrganization && role === USER_ROLES.organizationAdmin && !isDemoAccount
      ? `${STORAGE_PREFIX}:${user.id}:${currentOrganization.id}`
      : null

  const [openKey, setOpenKey] = useState<string | null>(null)

  const isOpen = Boolean(storageKey && openKey === storageKey)

  useEffect(() => {
    setInstallPromptSuppressed(isOpen)
    return () => setInstallPromptSuppressed(false)
  }, [isOpen])

  useEffect(() => {
    if (!storageKey || readSeen(storageKey)) return
    // Пока ждём открытия, карточка установки тоже не нужна.
    setInstallPromptSuppressed(true)
    // Даём странице появиться после заставки, затем мягко открываем приветствие.
    const timer = window.setTimeout(() => setOpenKey(storageKey), OPEN_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [storageKey])

  if (!storageKey || openKey !== storageKey || !currentOrganization) return null

  const close = () => {
    markSeen(storageKey)
    setOpenKey(null)
  }

  return (
    <Modal ariaLabel={currentOrganization.name} onClose={close} padding="default">
      <OnboardingPanel
        greetingName={firstName(profile?.full_name)}
        logoPath={currentOrganization.logo_path}
        organizationName={currentOrganization.name}
      />
    </Modal>
  )
}

function OnboardingPanel({
  greetingName,
  logoPath,
  organizationName,
}: {
  greetingName: string | null
  logoPath: string | null
  organizationName: string
}) {
  const { t } = useI18n()
  const [step, setStep] = useState(0)
  const canInstall = useSyncExternalStore(subscribeInstallPrompt, canPromptInstall, () => false)
  const [standalone] = useState(() => isRunningStandalone())
  const [iosSafari] = useState(() => isIosSafari())
  const isLast = step === STEP_COUNT - 1

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') setStep((value) => Math.min(STEP_COUNT - 1, value + 1))
      if (event.key === 'ArrowLeft') setStep((value) => Math.max(0, value - 1))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const features: Array<{ icon: ReactNode; title: string; text: string }> = [
    {
      icon: <LayoutGrid aria-hidden="true" className="size-5" />,
      title: t('onboarding.featurePlacesTitle'),
      text: t('onboarding.featurePlacesText'),
    },
    {
      icon: <ReceiptText aria-hidden="true" className="size-5" />,
      title: t('onboarding.featureOrdersTitle'),
      text: t('onboarding.featureOrdersText'),
    },
    {
      icon: <UsersRound aria-hidden="true" className="size-5" />,
      title: t('onboarding.featureShiftsTitle'),
      text: t('onboarding.featureShiftsText'),
    },
    {
      icon: <TrendingUp aria-hidden="true" className="size-5" />,
      title: t('onboarding.featureFinanceTitle'),
      text: t('onboarding.featureFinanceText'),
    },
  ]

  const logo = (
    <span className="relative inline-flex">
      <span aria-hidden="true" className="absolute -inset-3 rounded-[28px] bg-emerald-100 opacity-70 blur-xl" />
      {logoPath ? (
        <CatalogImage
          alt={organizationName}
          className="relative size-20 rounded-3xl border border-white bg-white shadow-lg"
          imagePath={logoPath}
        />
      ) : (
        <img
          alt=""
          className="relative size-20 rounded-3xl border border-white bg-white shadow-lg"
          height={80}
          src="/pwa/logo-192.png"
          width={80}
        />
      )}
    </span>
  )

  return (
    <section className="flex h-full w-full flex-col bg-white md:h-auto md:max-h-[min(720px,92svh)] md:max-w-[540px] md:rounded-3xl md:shadow-2xl">
      <header className="flex items-center justify-between gap-3 px-5 pt-[max(env(safe-area-inset-top),1.25rem)] md:pt-5">
        <div aria-hidden="true" className="flex gap-1.5">
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <span
              className={cn(
                'h-1.5 rounded-full transition-all duration-300',
                index === step ? 'w-7 bg-emerald-700' : 'w-1.5 bg-slate-400/40',
              )}
              key={index}
            />
          ))}
        </div>
        <ModalDismiss>
          {(close) => (
            <button
              aria-label={t('onboarding.skip')}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
              onClick={close}
              type="button"
            >
              <span className="text-sm font-medium">{t('onboarding.skip')}</span>
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </ModalDismiss>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-4 pt-6 sm:px-8" key={step}>
        {step === 0 ? (
          <div className="m-auto grid w-full max-w-md justify-items-center gap-5 py-6 text-center animate-enter">
            {logo}
            <div className="grid gap-2">
              <p className="inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-emerald-700">
                <Sparkles aria-hidden="true" className="size-4" />
                {organizationName}
              </p>
              <h2 className="text-2xl font-semibold leading-tight text-slate-950 sm:text-[28px]">
                {greetingName
                  ? t('onboarding.welcomeTitleNamed', { name: greetingName })
                  : t('onboarding.welcomeTitle')}
              </h2>
              <p className="text-base leading-6 text-slate-600">
                {t('onboarding.welcomeText', { organization: organizationName })}
              </p>
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="grid w-full gap-5 animate-enter">
            <div className="grid gap-1.5">
              <h2 className="text-xl font-semibold leading-tight text-slate-950 sm:text-2xl">
                {t('onboarding.featuresTitle')}
              </h2>
              <p className="text-sm leading-5 text-slate-600">{t('onboarding.featuresText')}</p>
            </div>
            <ul className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
              {features.map((feature, index) => (
                <li
                  className="flex min-w-0 items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 animate-enter sm:grid sm:content-start sm:gap-2 sm:p-4"
                  key={feature.title}
                  style={{ animationDelay: `${80 + index * 60}ms` }}
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    {feature.icon}
                  </span>
                  <div className="grid min-w-0 gap-0.5 sm:gap-1">
                    <p className="font-semibold leading-5 text-slate-950">{feature.title}</p>
                    <p className="text-sm leading-5 text-slate-600">{feature.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="m-auto grid w-full max-w-md justify-items-center gap-5 py-6 text-center animate-enter">
            <span className="inline-flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 aria-hidden="true" className="size-9" />
            </span>
            <div className="grid gap-2">
              <h2 className="text-2xl font-semibold leading-tight text-slate-950">{t('onboarding.readyTitle')}</h2>
              <p className="text-base leading-6 text-slate-600">
                {standalone
                  ? t('onboarding.readyTextInstalled')
                  : t('onboarding.readyTextInstall', { organization: organizationName })}
              </p>
            </div>
            {!standalone && canInstall ? (
              <button
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-700 px-5 font-medium text-emerald-700 transition-colors hover:bg-emerald-50"
                onClick={() => void promptInstall()}
                type="button"
              >
                <Download aria-hidden="true" className="size-4" />
                {t('pwa.installAction')}
              </button>
            ) : null}
            {!standalone && !canInstall && iosSafari ? (
              <ol className="grid w-full gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-sm leading-5 text-slate-700">
                <li className="flex items-center gap-2">
                  <Share aria-hidden="true" className="size-4 shrink-0 text-emerald-700" />
                  {t('pwa.iosStepShare')}
                </li>
                <li className="flex items-center gap-2">
                  <SquarePlus aria-hidden="true" className="size-4 shrink-0 text-emerald-700" />
                  {t('pwa.iosStepAdd')}
                </li>
              </ol>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer className="flex items-center gap-3 border-t border-slate-100 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-4 sm:px-8 md:pb-5">
        {step > 0 ? (
          <button
            aria-label={t('onboarding.back')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100"
            onClick={() => setStep((value) => value - 1)}
            type="button"
          >
            <ArrowLeft aria-hidden="true" className="size-5" />
          </button>
        ) : null}
        {isLast ? (
          <ModalDismiss>
            {(close) => (
              <button
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-semibold text-white transition-colors hover:bg-emerald-800"
                onClick={close}
                type="button"
              >
                {t('onboarding.start')}
                <ArrowRight aria-hidden="true" className="size-5" />
              </button>
            )}
          </ModalDismiss>
        ) : (
          <button
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-semibold text-white transition-colors hover:bg-emerald-800"
            onClick={() => setStep((value) => value + 1)}
            type="button"
          >
            {t('onboarding.next')}
            <ArrowRight aria-hidden="true" className="size-5" />
          </button>
        )}
      </footer>
    </section>
  )
}
