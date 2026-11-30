import { useQuery } from '@tanstack/react-query'
import { Crown, Loader2, Mail, Save, ShieldCheck, UserRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { useAuth } from '../../../hooks/useAuth'
import { toServerError } from '../../../lib/errors/serverErrors'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { supabase } from '../../../lib/supabase/client'

const getInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?'

/** The signed-in user's own name, shown in the side menu and in the activity log. */
export function PlatformProfileForm() {
  const { t } = useI18n()
  const { profile, refreshProfile, user } = useAuth()
  // null = not edited yet, so the field follows the saved profile name.
  const [draft, setDraft] = useState<string | null>(null)
  const name = draft ?? profile?.full_name ?? ''
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  const trimmed = name.trim()
  const isChanged = trimmed !== (profile?.full_name ?? '')

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!user || !isChanged || trimmed.length < 2) return
    setStatus('saving')
    setError(null)
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ full_name: trimmed })
      .eq('id', user.id)
    if (updateError) {
      setStatus('error')
      setError(toServerError(updateError).message)
      return
    }
    await refreshProfile()
    setDraft(null)
    setStatus('saved')
  }

  return (
    <form className="grid gap-4" onSubmit={save}>
      <div className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-emerald-700 text-base font-semibold text-white">
          {getInitials(trimmed || profile?.full_name || user?.email || '')}
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-slate-950">{trimmed || '—'}</p>
          <p className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
            <Mail aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{user?.email}</span>
          </p>
        </div>
      </div>

      <Input
        error={trimmed.length > 0 && trimmed.length < 2 ? t('platformProfile.nameTooShort') : undefined}
        id="platform-profile-name"
        label={t('platformProfile.fullName')}
        maxLength={80}
        onChange={(event) => {
          setDraft(event.target.value)
          setStatus('idle')
        }}
        value={name}
      />
      <p className="-mt-2 text-xs leading-5 text-slate-500">{t('platformProfile.fullNameHint')}</p>

      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {status === 'saved' && !isChanged ? (
          <span className="text-sm font-medium text-emerald-700">{t('platformProfile.saved')}</span>
        ) : null}
        <Button disabled={!isChanged || trimmed.length < 2 || status === 'saving'} type="submit">
          {status === 'saving' ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <Save aria-hidden="true" className="size-4" />
          )}
          {t('platformProfile.save')}
        </Button>
      </div>
    </form>
  )
}

type PlatformUser = {
  id: string
  email: string | null
  fullName: string | null
  createdAt: string
  isActive: boolean
}

/** People who can sign in to the platform panel itself (not to an organization). */
export function PlatformUsersList() {
  const { t } = useI18n()
  const { user } = useAuth()

  const usersQuery = useQuery({
    queryKey: ['platform', 'platform-users'],
    queryFn: async (): Promise<PlatformUser[]> => {
      const { data: roles, error } = await supabase
        .from('platform_user_roles')
        .select('user_id,created_at')
        .eq('role', 'platform_owner')
        .order('created_at')
      if (error) throw toServerError(error)
      if (!roles.length) return []

      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id,email,full_name,is_active')
        .in('id', roles.map((role) => role.user_id))
      if (profilesError) throw toServerError(profilesError)

      const byId = new Map(profiles.map((item) => [item.id, item]))
      return roles.map((role) => {
        const item = byId.get(role.user_id)
        return {
          createdAt: role.created_at,
          email: item?.email ?? null,
          fullName: item?.full_name ?? null,
          id: role.user_id,
          isActive: item?.is_active ?? false,
        }
      })
    },
  })

  if (usersQuery.isLoading) {
    return <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
  }

  if (usersQuery.isError) {
    return (
      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
        {usersQuery.error.message}
      </p>
    )
  }

  const users = usersQuery.data ?? []

  return (
    <div className="grid gap-3">
      <ul className="grid gap-2">
        {users.map((item, index) => {
          const name = item.fullName || item.email || '—'
          return (
            <li
              className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
              key={item.id}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-cyan-50 text-sm font-semibold text-cyan-700">
                {getInitials(name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-slate-950">{name}</span>
                  {item.id === user?.id ? (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {t('platformUsers.you')}
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {item.email} ·{' '}
                  {new Intl.DateTimeFormat(getCurrentLocale(), { dateStyle: 'medium' }).format(new Date(item.createdAt))}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">
                {index === 0 ? (
                  <Crown aria-hidden="true" className="size-3.5" />
                ) : (
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                )}
                <span className="hidden sm:inline">
                  {index === 0 ? t('platformUsers.mainOwner') : t('platformUsers.owner')}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="flex items-start gap-2 text-xs leading-5 text-slate-500">
        <UserRound aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        {t('platformUsers.hint')}
      </p>
    </div>
  )
}
