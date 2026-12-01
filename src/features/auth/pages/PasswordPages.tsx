import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, MailCheck, Send } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { LanguageSwitcher } from '../../../components/common/LanguageSwitcher'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { useAuth } from '../../../hooks/useAuth'
import { toServerError } from '../../../lib/errors/serverErrors'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { supabase } from '../../../lib/supabase/client'
import { getRoleHomePath } from '../../../types/roles'
import { getSetPasswordUrl } from '../invite/inviteUser'

const MIN_PASSWORD_LENGTH = 8

function AuthShell({ children }: { children: ReactNode }) {
  const { hostOrganization } = useAuth()
  const name = hostOrganization?.name ?? 'Freedom Platform'

  return (
    <main className="grid min-h-svh bg-slate-50 px-4 py-8 sm:px-6">
      <section className="mx-auto grid w-full max-w-md content-center gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {hostOrganization?.logo_path ? (
              <CatalogImage alt={name} className="size-12 rounded-xl" imagePath={hostOrganization.logo_path} />
            ) : (
              <img alt="Freedom Platform" className="size-12 rounded-xl object-cover" src="/pwa/logo-192.png" />
            )}
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold text-slate-950">{name}</p>
              {hostOrganization ? <p className="text-sm text-slate-500">Freedom Platform</p> : null}
            </div>
          </div>
          <LanguageSwitcher />
        </div>
        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">{children}</div>
      </section>
    </main>
  )
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">{children}</div>
  )
}

/** Reads what the email link put into the address once, before Supabase clears it. */
const readLinkState = () => {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  return {
    type: params.get('type') ?? query.get('type'),
    error: params.get('error_description') ?? query.get('error_description'),
  }
}

/** Opened from the invitation or password-reset email: the person chooses a password. */
export function SetPasswordPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { isLoading, profile, role, user } = useAuth()
  const [link] = useState(readLinkState)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDone, setIsDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isInvite = link.type === 'invite' || link.type === 'signup'
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH
  const mismatch = confirm.length > 0 && confirm !== password

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH || password !== confirm) return
    setIsSaving(true)
    setError(null)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setIsSaving(false)
    if (updateError) {
      setError(toServerError(updateError).message)
      return
    }
    setIsDone(true)
  }

  if (isLoading && !user) {
    return (
      <AuthShell>
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          {t('auth.password.checkingLink')}
        </div>
      </AuthShell>
    )
  }

  // Expired or already used link, or the page was opened directly.
  if (!user) {
    return (
      <AuthShell>
        <div className="grid gap-2">
          <h1 className="text-xl font-semibold text-slate-950">{t('auth.password.linkInvalidTitle')}</h1>
          <p className="text-sm leading-6 text-slate-600">{t('auth.password.linkInvalidText')}</p>
        </div>
        {link.error ? <ErrorNote>{link.error}</ErrorNote> : null}
        <Link
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800"
          to="/auth/forgot-password"
        >
          <Send aria-hidden="true" className="size-4" />
          {t('auth.password.requestNewLink')}
        </Link>
        <Link className="text-center text-sm font-medium text-slate-600 hover:text-slate-950" to="/login">
          {t('auth.password.backToLogin')}
        </Link>
      </AuthShell>
    )
  }

  if (isDone) {
    return (
      <AuthShell>
        <div className="grid justify-items-center gap-3 py-2 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 aria-hidden="true" className="size-6" />
          </span>
          <h1 className="text-xl font-semibold text-slate-950">{t('auth.password.doneTitle')}</h1>
          <p className="text-sm leading-6 text-slate-600">{t('auth.password.doneText')}</p>
        </div>
        <Button
          className="w-full"
          onClick={() => navigate(role ? getRoleHomePath(role) : '/login', { replace: true })}
          type="button"
        >
          {t('auth.password.continue')}
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell>
      <div className="grid gap-2">
        <span className="grid size-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
          <KeyRound aria-hidden="true" className="size-5" />
        </span>
        <h1 className="text-xl font-semibold text-slate-950">
          {isInvite ? t('auth.password.inviteTitle') : t('auth.password.resetTitle')}
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          {isInvite
            ? t('auth.password.inviteText', { name: profile?.full_name || user.email || '' })
            : t('auth.password.resetText', { email: user.email ?? '' })}
        </p>
      </div>

      <form className="grid gap-4" noValidate onSubmit={submit}>
        <input autoComplete="username" className="hidden" readOnly type="email" value={user.email ?? ''} />
        <div className="grid gap-1.5 text-sm font-medium text-slate-700">
          <label htmlFor="new-password">{t('auth.password.newPassword')}</label>
          <div className="relative">
            <input
              aria-invalid={tooShort}
              autoComplete="new-password"
              className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pr-12 text-sm text-slate-950 outline-none transition-colors focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 aria-[invalid=true]:border-red-300"
              id="new-password"
              onChange={(event) => setPassword(event.target.value)}
              type={showPassword ? 'text' : 'password'}
              value={password}
            />
            <button
              aria-label={showPassword ? t('auth.password.hide') : t('auth.password.show')}
              className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              onClick={() => setShowPassword((value) => !value)}
              type="button"
            >
              {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            </button>
          </div>
          <span className={tooShort ? 'text-xs font-normal text-red-700' : 'text-xs font-normal text-slate-500'}>
            {t('auth.password.minLength', { count: MIN_PASSWORD_LENGTH })}
          </span>
        </div>

        <Input
          autoComplete="new-password"
          error={mismatch ? t('auth.password.mismatch') : undefined}
          id="confirm-password"
          label={t('auth.password.confirmPassword')}
          onChange={(event) => setConfirm(event.target.value)}
          type={showPassword ? 'text' : 'password'}
          value={confirm}
        />

        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <Button
          className="w-full"
          disabled={isSaving || password.length < MIN_PASSWORD_LENGTH || password !== confirm}
          type="submit"
        >
          {isSaving ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <KeyRound aria-hidden="true" className="size-4" />}
          {t('auth.password.save')}
        </Button>
      </form>
    </AuthShell>
  )
}

/** "Forgot password": sends the reset link. The answer is the same whether the email exists or not. */
export function ForgotPasswordPage() {
  const { t } = useI18n()
  const [email, setEmail] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isValid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isValid) return
    setIsSending(true)
    setError(null)
    const target = email.trim().toLowerCase()
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(target, {
      redirectTo: getSetPasswordUrl(),
    })
    setIsSending(false)
    if (resetError) {
      setError(toServerError(resetError).message)
      return
    }
    setSentTo(target)
  }

  return (
    <AuthShell>
      {sentTo ? (
        <div className="grid justify-items-center gap-3 py-2 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-700">
            <MailCheck aria-hidden="true" className="size-6" />
          </span>
          <h1 className="text-xl font-semibold text-slate-950">{t('auth.password.sentTitle')}</h1>
          <p className="text-sm leading-6 text-slate-600">{t('auth.password.sentText', { email: sentTo })}</p>
        </div>
      ) : (
        <>
          <div className="grid gap-2">
            <h1 className="text-xl font-semibold text-slate-950">{t('auth.password.forgotTitle')}</h1>
            <p className="text-sm leading-6 text-slate-600">{t('auth.password.forgotText')}</p>
          </div>
          <form className="grid gap-4" noValidate onSubmit={submit}>
            <Input
              autoComplete="email"
              id="reset-email"
              inputMode="email"
              label="Email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              type="email"
              value={email}
            />
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Button className="w-full" disabled={isSending || !isValid} type="submit">
              {isSending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Send aria-hidden="true" className="size-4" />}
              {t('auth.password.sendLink')}
            </Button>
          </form>
        </>
      )}
      <Link
        className="inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950"
        to="/login"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t('auth.password.backToLogin')}
      </Link>
    </AuthShell>
  )
}
