import { getCurrentLocale } from '../../../lib/i18n/translator'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Copy, Edit3, KeyRound, Loader2, Save, Send, UserMinus, Users, X } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { supabase } from '../../../lib/supabase/client'
import type {
  OrganizationMembershipRow,
  OrganizationRow,
  ProfileRow,
} from '../../../lib/supabase/database.types'
import { getPlatformRoutePath } from '../../../lib/routing/appHost'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { toServerError } from '../../../lib/errors/serverErrors'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { inviteUser } from '../../auth/invite/inviteUser'
import {
  OrganizationMfaSettingCard,
  ResetUserMfaSection,
} from '../../auth/components/OrganizationMfaControls'

const organizationSelect =
  'id,name,slug,description,logo_path,status,default_locale,timezone,currency_code,created_by,created_at,updated_at,archived_at'

const membershipSelect =
  'id,organization_id,user_id,role,is_active,job_title,phone,notes,sort_order,deactivated_at,created_by,created_at,updated_at'

type MembershipWithProfile = OrganizationMembershipRow & {
  profile: Pick<ProfileRow, 'id' | 'email' | 'full_name' | 'is_active'> | null
}

const assignAdminSchema = z.object({
  email: z.string().trim().toLowerCase().email('Введите корректный email.'),
  full_name: z.string().trim().optional(),
})

type AssignAdminValues = z.infer<typeof assignAdminSchema>

const roleLabel: Record<OrganizationMembershipRow['role'], string> = {
  organization_admin: 'Администратор',
  employee: 'Сотрудник',
}

const formatDate = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))

export function PlatformOrganizationUsersPage() {
  const { organizationId } = useParams<{ organizationId: string }>()
  const queryClient = useQueryClient()
  const { t } = useI18n()
  const [inviteNotice, setInviteNotice] = useState<string | null>(null)
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null)
  const [editingMembership, setEditingMembership] = useState<MembershipWithProfile | null>(null)
  const [editFullName, setEditFullName] = useState('')
  const [editProfileError, setEditProfileError] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null)

  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setError,
  } = useForm<AssignAdminValues>({
    resolver: zodResolver(assignAdminSchema),
    defaultValues: {
      email: '', full_name: '',
    },
  })

  const organizationQuery = useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['platform', 'organizations', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('organizations')
        .select(organizationSelect)
        .eq('id', organizationId!)
        .single()

      if (error) {
        throw toServerError(error)
      }

      return data satisfies OrganizationRow
    },
  })

  const membershipsQuery = useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['platform', 'organizations', organizationId, 'memberships'],
    queryFn: async () => {
      const { data: memberships, error } = await supabase
        .from('organization_memberships')
        .select(membershipSelect)
        .eq('organization_id', organizationId!)
        .order('created_at', { ascending: false })

      if (error) {
        throw toServerError(error)
      }

      const userIds = memberships.map((item) => item.user_id)

      if (!userIds.length) {
        return [] satisfies MembershipWithProfile[]
      }

      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id,email,full_name,is_active')
        .in('id', userIds)

      if (profilesError) {
        throw toServerError(profilesError)
      }

      const profileById = new Map(profiles.map((profile) => [profile.id, profile]))

      return memberships.map((membership) => ({
        ...membership,
        profile: profileById.get(membership.user_id) ?? null,
      })) satisfies MembershipWithProfile[]
    },
  })

  const assignAdminMutation = useMutation({
    mutationFn: async (values: AssignAdminValues) => {
      const organization = organizationQuery.data
      if (!organization) throw new Error('Организация не выбрана.')
      const invitation = await inviteUser({
        email: values.email,
        fullName: values.full_name,
        organizationId: organization.id,
        organizationSlug: organization.slug,
      })
      const { error } = await supabase.rpc('assign_organization_admin', {
        target_organization_id: organization.id,
        target_user_id: invitation.userId,
      })

      if (error) {
        throw toServerError(error)
      }

      return { ...invitation, email: values.email }
    },
    onSuccess: async (result) => {
      reset()
      setInviteNotice(
        result.invited
          ? t('platformInvite.sent', { email: result.email })
          : t('platformInvite.existingAssigned', { email: result.email }),
      )
      await queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations', organizationId, 'memberships'],
      })
      await queryClient.invalidateQueries({ queryKey: ['platform', 'organization-memberships-count'] })
    },
  })

  const deactivateMutation = useMutation({
    mutationFn: async (membership: OrganizationMembershipRow) => {
      const confirmed = window.confirm('Отключить доступ пользователя к организации?')

      if (!confirmed) {
        return null
      }

      const { data, error } = await supabase
        .from('organization_memberships')
        .update({ is_active: false })
        .eq('id', membership.id)
        .select(membershipSelect)
        .single()

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations', organizationId, 'memberships'],
      })
      await queryClient.invalidateQueries({ queryKey: ['platform', 'organization-memberships-count'] })
    },
  })

  const updateProfileMutation = useMutation({
    mutationFn: async ({ fullName, userId }: { fullName: string; userId: string }) => {
      const { data, error } = await supabase
        .from('profiles')
        .update({ full_name: fullName.trim() || null })
        .eq('id', userId)
        .select('id,email,full_name,is_active')
        .single()

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: async () => {
      setEditingMembership(null)
      setEditFullName('')
      setEditProfileError(null)
      await queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations', organizationId, 'memberships'],
      })
    },
  })

  const updatePasswordMutation = useMutation({
    mutationFn: async ({ password, userId }: { password: string; userId: string }) => {
      const { data, error, response } = await supabase.functions.invoke('platform-update-user-password', {
        body: { target_user_id: userId, password },
      })

      if (error) {
        if (response && typeof response.json === 'function') {
          try {
            const payload = await response.json() as { error?: unknown }
            if (typeof payload.error === 'string') {
              throw new Error(payload.error)
            }
          } catch (responseError) {
            if (responseError instanceof Error && responseError.message !== 'Unexpected end of JSON input') throw responseError
          }
        }
        throw toServerError(error)
      }

      return data
    },
    onSuccess: () => {
      setNewPassword('')
      setConfirmPassword('')
      setPasswordMessage('Пароль успешно изменён.')
    },
  })

  const onAssignAdmin = handleSubmit(async (values) => {
    try {
      await assignAdminMutation.mutateAsync(values)
    } catch (error) {
      setInviteNotice(null)
      setError('email', {
        message: error instanceof Error ? error.message : 'Не удалось назначить администратора.',
      })
    }
  })

  const organization = organizationQuery.data
  const memberships = membershipsQuery.data ?? []

  const copyUserId = async (userId: string) => {
    await navigator.clipboard.writeText(userId)
    setCopiedUserId(userId)
    window.setTimeout(() => setCopiedUserId((current) => (current === userId ? null : current)), 1400)
  }

  const openEditProfile = (membership: MembershipWithProfile) => {
    setEditingMembership(membership)
    setEditFullName(membership.profile?.full_name ?? '')
    setEditProfileError(null)
    setNewPassword('')
    setConfirmPassword('')
    setPasswordMessage(null)
  }

  const closeEditProfile = () => {
    if (updateProfileMutation.isPending || updatePasswordMutation.isPending) return
    setEditingMembership(null)
    setEditFullName('')
    setEditProfileError(null)
    setNewPassword('')
    setConfirmPassword('')
    setPasswordMessage(null)
  }

  const saveProfileName = async () => {
    if (!editingMembership) return

    try {
      setEditProfileError(null)
      await updateProfileMutation.mutateAsync({
        fullName: editFullName,
        userId: editingMembership.user_id,
      })
    } catch (error) {
      setEditProfileError(error instanceof Error ? error.message : 'Не удалось обновить имя пользователя.')
    }
  }

  const saveUserPassword = async () => {
    if (!editingMembership) return

    setEditProfileError(null)
    setPasswordMessage(null)

    if (newPassword.length < 8 || newPassword.length > 72) {
      setEditProfileError('Пароль должен содержать от 8 до 72 символов.')
      return
    }

    if (newPassword !== confirmPassword) {
      setEditProfileError('Пароли не совпадают.')
      return
    }

    try {
      await updatePasswordMutation.mutateAsync({
        password: newPassword,
        userId: editingMembership.user_id,
      })
    } catch (error) {
      setEditProfileError(error instanceof Error ? error.message : 'Не удалось изменить пароль.')
    }
  }

  return (
    <section className="grid gap-5">
      <header className="grid gap-4">
        <Link
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950"
          to={getPlatformRoutePath('/organizations')}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Организации
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-2">
            <h2 className="text-2xl font-semibold tracking-normal text-slate-950 sm:text-3xl">
              Пользователи организации
            </h2>
            <p className="text-sm leading-6 text-slate-600 sm:text-base">
              {organization?.name ?? 'Загрузка организации'}
            </p>
          </div>
        </div>
      </header>

      {organizationId ? <OrganizationMfaSettingCard organizationId={organizationId} /> : null}

      <form
        className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
        noValidate
        onSubmit={onAssignAdmin}
      >
        <div className="grid gap-1">
          <h3 className="text-base font-semibold text-slate-950">{t('platformInvite.inviteAdminTitle')}</h3>
          <p className="text-sm leading-6 text-slate-600">{t('platformInvite.adminHint')}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Input
            autoComplete="off"
            error={errors.email?.message}
            id="invite_admin_email"
            inputMode="email"
            label={t('platformInvite.adminEmail')}
            placeholder="admin@company.com"
            type="email"
            {...register('email')}
          />
          <Input
            autoComplete="off"
            id="invite_admin_name"
            label={t('platformInvite.adminName')}
            {...register('full_name')}
          />
          <div className="flex items-end">
            <Button className="w-full md:w-auto" disabled={isSubmitting || assignAdminMutation.isPending || !organizationQuery.data} type="submit">
              {isSubmitting || assignAdminMutation.isPending ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Send aria-hidden="true" className="size-4" />
              )}
              {t('platformInvite.inviteAction')}
            </Button>
          </div>
        </div>
        {inviteNotice ? (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{inviteNotice}</p>
        ) : null}
      </form>

      {organizationQuery.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">
          {organizationQuery.error.message}
        </div>
      ) : null}

      {membershipsQuery.isLoading ? (
        <SkeletonList />
      ) : null}

      {!membershipsQuery.isLoading && !memberships.length ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
          <Users aria-hidden="true" className="mx-auto size-8 text-cyan-700" />
          <h3 className="mt-3 text-base font-semibold text-slate-950">Пользователи не назначены</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Назначьте существующего Auth-пользователя администратором организации.
          </p>
        </div>
      ) : null}

      {memberships.length ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="grid min-w-[980px] grid-cols-[1.2fr_2fr_0.75fr_0.7fr_auto] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold uppercase text-slate-500">
            <span>Пользователь</span>
            <span>UUID</span>
            <span>Роль</span>
            <span>Дата</span>
            <span className="text-right">Действие</span>
          </div>
          <div className="overflow-x-auto">
            {memberships.map((membership) => (
              <div
                className="grid min-w-[980px] grid-cols-[1.2fr_2fr_0.75fr_0.7fr_auto] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0"
                key={membership.id}
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-950">
                    {membership.profile?.full_name || membership.profile?.email || 'Без профиля'}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {membership.profile?.email ?? 'Email недоступен'}
                  </p>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <span className="break-all font-mono text-xs leading-5 text-slate-600">
                    {membership.user_id}
                  </span>
                  <Button
                    className="min-h-8 shrink-0 px-2 py-1 text-xs"
                    onClick={() => void copyUserId(membership.user_id)}
                    type="button"
                    variant="secondary"
                  >
                    {copiedUserId === membership.user_id ? (
                      <Check aria-hidden="true" className="size-3.5" />
                    ) : (
                      <Copy aria-hidden="true" className="size-3.5" />
                    )}
                    {copiedUserId === membership.user_id ? 'Скопировано' : 'Копировать'}
                  </Button>
                </div>
                <span className="text-slate-700">{roleLabel[membership.role]}</span>
                <span className="text-slate-600">{formatDate(membership.created_at)}</span>
                <div className="flex justify-end gap-2">
                  <Button onClick={() => openEditProfile(membership)} type="button" variant="secondary">
                    <Edit3 aria-hidden="true" className="size-4" />
                    Редактировать
                  </Button>
                  <Button
                    disabled={!membership.is_active || deactivateMutation.isPending}
                    onClick={() => deactivateMutation.mutate(membership)}
                    type="button"
                    variant="danger"
                  >
                    <UserMinus aria-hidden="true" className="size-4" />
                    {membership.is_active ? 'Отключить' : 'Отключен'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {editingMembership ? (
        <Modal onClose={closeEditProfile}>
          <section className="grid w-full max-w-md gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">Редактировать пользователя</h3>
                <p className="mt-1 break-all text-xs leading-5 text-slate-500">
                  {editingMembership.user_id}
                </p>
              </div>
              <ModalCloseButton
                aria-label="Закрыть"
                className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                onClick={closeEditProfile}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </ModalCloseButton>
            </div>

            <Input
              id="profile_full_name"
              label="Имя пользователя"
              onChange={(event) => setEditFullName(event.target.value)}
              placeholder={editingMembership.profile?.email ?? 'Имя'}
              value={editFullName}
            />

            <div className="grid gap-3 border-t border-slate-200 pt-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-950">Изменить пароль</h4>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Новый пароль начнёт действовать при следующем входе пользователя.
                </p>
              </div>
              <Input
                autoComplete="new-password"
                id="profile_new_password"
                label="Новый пароль"
                minLength={8}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="Минимум 8 символов"
                type="password"
                value={newPassword}
              />
              <Input
                autoComplete="new-password"
                id="profile_confirm_password"
                label="Повторите пароль"
                minLength={8}
                onChange={(event) => setConfirmPassword(event.target.value)}
                type="password"
                value={confirmPassword}
              />
              <Button
                className="w-full"
                disabled={updatePasswordMutation.isPending || !newPassword || !confirmPassword}
                onClick={() => void saveUserPassword()}
                type="button"
                variant="secondary"
              >
                {updatePasswordMutation.isPending ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <KeyRound aria-hidden="true" className="size-4" />
                )}
                Изменить пароль
              </Button>
            </div>

            <ResetUserMfaSection
              organizationId={editingMembership.organization_id}
              userId={editingMembership.user_id}
            />

            {editProfileError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
                {editProfileError}
              </div>
            ) : null}

            {passwordMessage ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm leading-6 text-emerald-800">
                {passwordMessage}
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                disabled={updateProfileMutation.isPending || updatePasswordMutation.isPending}
                onClick={closeEditProfile}
                type="button"
                variant="secondary"
              >
                Отмена
              </Button>
              <Button
                disabled={updateProfileMutation.isPending || updatePasswordMutation.isPending}
                onClick={saveProfileName}
                type="button"
              >
                {updateProfileMutation.isPending ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Save aria-hidden="true" className="size-4" />
                )}
                Сохранить
              </Button>
            </div>
          </section>
        </Modal>
      ) : null}
    </section>
  )
}
