import { HelpLink } from '../../help/components/HelpLink'
import { BackLink } from '../../../components/ui/BackLink'
import { inviteUser } from '../../auth/invite/inviteUser'
import { FilterMenu } from '../../../components/ui/FilterMenu'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BriefcaseBusiness,
  CheckCircle2,
  Edit3,
  Infinity as InfinityIcon,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  Search,
  Send,
  ShieldCheck,
  UserMinus,
  UserRoundCheck,
  Wallet,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { EmptyState } from '../../../components/common/EmptyState'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import { ResetUserMfaSection } from '../../auth/components/OrganizationMfaControls'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { getTenantRoutePath } from '../../../lib/routing/appHost'
import { supabase } from '../../../lib/supabase/client'
import type {
  AvailableUserSearchResult,
  OrganizationMembershipWithProfile,
  ProfileRow,
} from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import { SkeletonList } from '../../../components/ui/Skeleton'
import { toServerError } from '../../../lib/errors/serverErrors'

const membershipSelect =
  'id,organization_id,user_id,role,is_active,job_title,phone,notes,sort_order,deactivated_at,created_by,created_at,updated_at'

const addEmployeeSchema = z.object({
  email: z.string().trim().email('Введите корректный email.'),
  full_name: z.string().trim().optional(),
  job_title: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  notes: z.string().trim().optional(),
})

const editEmployeeSchema = z.object({
  full_name: z.string().trim().optional(),
  job_title: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  sort_order: z.number().int().min(0, 'Порядок не может быть отрицательным.'),
})

type AddEmployeeValues = z.infer<typeof addEmployeeSchema>
type EditEmployeeValues = z.infer<typeof editEmployeeSchema>
/**
 * Maximum number of active employees for the organization's package. `null` = unlimited.
 * Packages with limits come later; every organization is unlimited for now.
 */
const EMPLOYEE_LIMIT: number | null = null

type EmployeeFilter = 'all' | 'active' | 'inactive'

type EmployeeLockState = {
  membership_id: string
  has_pin: boolean
  pin_set_at: string | null
  has_pending_pin_change: boolean
  pending_pin_change_requested_at: string | null
}

const filterLabels: Record<EmployeeFilter, string> = {
  all: 'Все',
  active: 'Активные',
  inactive: 'Отключенные',
}

const formatDate = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))

const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat(getCurrentLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))

const getDisplayName = (employee: OrganizationMembershipWithProfile) =>
  employee.profile?.full_name || employee.profile?.email || 'Без имени'

const getInitial = (profile: Pick<ProfileRow, 'full_name' | 'email'> | null) =>
  (profile?.full_name?.[0] ?? profile?.email?.[0] ?? '?').toUpperCase()

const normalizeSearch = (value: string) => value.trim().toLowerCase()
const normalizePin = (value: string) => value.replace(/\D/g, '').slice(0, 4)
const isPinValid = (value: string) => /^\d{4}$/.test(value)

export function AdminEmployeesPage() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { currentOrganization, organizationId, refreshAccessContext } = useAuth()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<EmployeeFilter>('active')
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [selectedUser, setSelectedUser] = useState<AvailableUserSearchResult | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  // No account with this email yet: the employee will get an invitation email.
  const [inviteEmail, setInviteEmail] = useState<string | null>(null)
  const [employeePin, setEmployeePin] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [selectedEmployee, setSelectedEmployee] =
    useState<OrganizationMembershipWithProfile | null>(null)
  const selectedUserIsOrganizationAdmin = selectedUser?.membership_role === 'organization_admin'

  const addForm = useForm<AddEmployeeValues>({
    resolver: zodResolver(addEmployeeSchema),
    defaultValues: {
      email: '',
      full_name: '',
      job_title: '',
      phone: '',
      notes: '',
    },
  })

  const editForm = useForm<EditEmployeeValues>({
    resolver: zodResolver(editEmployeeSchema),
    defaultValues: {
      full_name: '',
      job_title: '',
      phone: '',
      notes: '',
      sort_order: 0,
    },
  })

  const employeesQuery = useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'employees', organizationId],
    queryFn: async () => {
      const { data: memberships, error } = await supabase
        .from('organization_memberships')
        .select(membershipSelect)
        .eq('organization_id', organizationId!)
        .eq('role', 'employee')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })

      if (error) {
        throw toServerError(error)
      }

      const userIds = memberships.map((item) => item.user_id)

      if (!userIds.length) {
        return [] satisfies OrganizationMembershipWithProfile[]
      }

      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id,email,full_name,avatar_path,preferred_locale,is_active')
        .in('id', userIds)

      if (profilesError) {
        throw toServerError(profilesError)
      }

      const profileById = new Map(profiles.map((profile) => [profile.id, profile]))

      return memberships.map((membership) => ({
        ...membership,
        profile: profileById.get(membership.user_id) ?? null,
      })) satisfies OrganizationMembershipWithProfile[]
    },
  })

  const employeeLockStatesQuery = useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'employee-lock-states', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_organization_employee_lock_states', {
        target_organization_id: organizationId!,
      })

      if (error) {
        throw toServerError(error)
      }

      return data as EmployeeLockState[]
    },
  })

  const findUserMutation = useMutation({
    mutationFn: async (email: string) => {
      if (!organizationId) {
        throw new Error('Организация не выбрана.')
      }

      const { data, error } = await supabase.rpc('find_available_user_by_email', {
        target_email: email,
        target_organization_id: organizationId,
      })

      if (error) {
        throw toServerError(error)
      }

      return data[0] ?? null
    },
    onSuccess: (user, email) => {
      setSelectedUser(user)
      setInviteEmail(user ? null : email.trim().toLowerCase())
      addForm.setValue('full_name', user?.full_name ?? '')
      setSearchError(null)
    },
    onError: (error) => {
      setSelectedUser(null)
      setInviteEmail(null)
      setSearchError(error instanceof Error ? error.message : 'Не удалось найти пользователя.')
    },
  })

  const addEmployeeMutation = useMutation({
    mutationFn: async (values: AddEmployeeValues) => {
      if (!organizationId || !currentOrganization || (!selectedUser && !inviteEmail)) {
        throw new Error('Сначала найдите существующего пользователя.')
      }

      const targetUserId = selectedUser
        ? selectedUser.user_id
        : (
            await inviteUser({
              email: inviteEmail ?? values.email,
              fullName: values.full_name,
              organizationId,
              organizationSlug: currentOrganization.slug,
            })
          ).userId

      const { data, error } = await supabase.rpc('assign_organization_employee', {
        target_organization_id: organizationId,
        target_user_id: targetUserId,
        target_full_name: values.full_name || null,
        target_job_title: values.job_title || null,
        target_phone: values.phone || null,
        target_notes: values.notes || null,
      })

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employees', organizationId] })
      setIsAddOpen(false)
      setSelectedUser(null)
      setInviteEmail(null)
      setSearchError(null)
      addForm.reset()
    },
    onError: (error) => {
      setSearchError(error instanceof Error ? error.message : 'Не удалось добавить сотрудника.')
    },
  })

  const updateEmployeeMutation = useMutation({
    mutationFn: async (values: EditEmployeeValues) => {
      if (!selectedEmployee) {
        throw new Error('Сотрудник не выбран.')
      }

      const { data, error } = await supabase.rpc('update_organization_employee', {
        target_membership_id: selectedEmployee.id,
        target_full_name: values.full_name || null,
        target_job_title: values.job_title || null,
        target_phone: values.phone || null,
        target_notes: values.notes || null,
        target_sort_order: values.sort_order,
      })

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employees', organizationId] })
      setSelectedEmployee(null)
    },
  })

  const setActiveMutation = useMutation({
    mutationFn: async ({
      employee,
      isActive,
    }: {
      employee: OrganizationMembershipWithProfile
      isActive: boolean
    }) => {
      if (!isActive) {
        const confirmed = window.confirm(
          'Сотрудник больше не сможет войти в рабочий интерфейс этой организации. История его действий и операций сохранится.',
        )

        if (!confirmed) {
          return null
        }
      }

      const { data, error } = await supabase.rpc('set_organization_employee_active', {
        target_membership_id: employee.id,
        target_is_active: isActive,
      })

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employees', organizationId] })

      if (selectedEmployee?.id === variables.employee.id) {
        setSelectedEmployee(null)
      }

      await refreshAccessContext()
    },
  })

  const setEmployeePinMutation = useMutation({
    mutationFn: async ({ employee, pin }: { employee: OrganizationMembershipWithProfile; pin: string }) => {
      const { error } = await supabase.rpc('set_employee_lock_pin', {
        target_membership_id: employee.id,
        target_pin: pin,
      })

      if (error) {
        throw toServerError(error)
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employee-lock-states', organizationId] })
      setEmployeePin('')
      setPinError(null)
    },
    onError: (error) => {
      setPinError(error instanceof Error ? error.message : 'Не удалось сохранить PIN.')
    },
  })

  const approveEmployeePinMutation = useMutation({
    mutationFn: async (employee: OrganizationMembershipWithProfile) => {
      const { error } = await supabase.rpc('approve_employee_lock_pin_change', {
        target_membership_id: employee.id,
      })

      if (error) {
        throw toServerError(error)
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employee-lock-states', organizationId] })
      setPinError(null)
    },
    onError: (error) => {
      setPinError(error instanceof Error ? error.message : 'Не удалось одобрить PIN.')
    },
  })

  const rejectEmployeePinMutation = useMutation({
    mutationFn: async (employee: OrganizationMembershipWithProfile) => {
      const { error } = await supabase.rpc('reject_employee_lock_pin_change', {
        target_membership_id: employee.id,
      })

      if (error) {
        throw toServerError(error)
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'employee-lock-states', organizationId] })
      setPinError(null)
    },
    onError: (error) => {
      setPinError(error instanceof Error ? error.message : 'Не удалось отклонить заявку.')
    },
  })

  const employees = useMemo(() => employeesQuery.data ?? [], [employeesQuery.data])
  const visibleEmployees = useMemo(() => {
    const normalizedSearch = normalizeSearch(search)

    return employees.filter((employee) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'active' && employee.is_active) ||
        (filter === 'inactive' && !employee.is_active)

      if (!matchesFilter) {
        return false
      }

      if (!normalizedSearch) {
        return true
      }

      const searchable = [
        employee.profile?.full_name,
        employee.profile?.email,
        employee.job_title,
        employee.phone,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return searchable.includes(normalizedSearch)
    })
  }, [employees, filter, search])
  const lockStateByMembershipId = useMemo(
    () =>
      new Map(
        (employeeLockStatesQuery.data ?? []).map((state) => [state.membership_id, state]),
      ),
    [employeeLockStatesQuery.data],
  )

  const activeCount = employees.filter((employee) => employee.is_active).length
  const inactiveCount = employees.length - activeCount
  const selectedEmployeeLockState = selectedEmployee
    ? lockStateByMembershipId.get(selectedEmployee.id)
    : null

  const openAddModal = () => {
    setSelectedUser(null)
    setSearchError(null)
    addForm.reset({
      email: '',
      full_name: '',
      job_title: '',
      phone: '',
      notes: '',
    })
    setIsAddOpen(true)
  }

  const openEditModal = (employee: OrganizationMembershipWithProfile) => {
    setSelectedEmployee(employee)
    setEmployeePin('')
    setPinError(null)
    editForm.reset({
      full_name: employee.profile?.full_name ?? '',
      job_title: employee.job_title ?? '',
      phone: employee.phone ?? '',
      notes: employee.notes ?? '',
      sort_order: employee.sort_order,
    })
  }

  const handleFindUser = addForm.handleSubmit(async (values) => {
    setSearchError(null)
    setSelectedUser(null)
    setInviteEmail(null)
    await findUserMutation.mutateAsync(values.email)
  })

  const handleAddEmployee = addForm.handleSubmit(async (values) => {
    if (selectedUserIsOrganizationAdmin) {
      setSearchError('Администратор уже может работать через раздел "Рабочее место".')
      return
    }

    await addEmployeeMutation.mutateAsync(values)
  })

  const handleUpdateEmployee = editForm.handleSubmit(async (values) => {
    await updateEmployeeMutation.mutateAsync(values)
  })

  const handleSetEmployeePin = (employee: OrganizationMembershipWithProfile) => {
    if (!isPinValid(employeePin)) {
      setPinError('PIN должен состоять из 4 цифр.')
      return
    }

    setEmployeePinMutation.mutate({ employee, pin: employeePin })
  }

  if (!organizationId || !currentOrganization) {
    return (
      <EmptyState
        description="Активная организация не выбрана или доступ был приостановлен."
        icon={BriefcaseBusiness}
        title="Сотрудники недоступны"
      />
    )
  }

  return (
    <section className="grid gap-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="grid gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BackLink mobileOnly to="/admin/settings" />
            <h2 className="min-w-0 text-2xl font-semibold tracking-normal text-slate-950 sm:text-3xl">
              Сотрудники
            <HelpLink section="employees" /></h2>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
            Управление сотрудниками и их доступом к организации.
          </p>
          <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600">
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
              Всего: {employees.length}
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
              Активные: {activeCount}
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
              Отключенные: {inactiveCount}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800"
              title={t('employees.limitHint')}
            >
              <InfinityIcon aria-hidden="true" className="size-3.5" />
              {EMPLOYEE_LIMIT === null
                ? t('employees.limitUnlimited')
                : t('employees.limitUsed', { used: activeCount, limit: EMPLOYEE_LIMIT })}
            </span>
          </div>
        </div>

        <div className="grid shrink-0 gap-2 sm:grid-cols-2 lg:flex">
          <Link
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2"
            to={getTenantRoutePath('/admin/employees/salary', currentOrganization.slug)}
          >
            <Wallet aria-hidden="true" className="size-4" />
            {t('salary.title')}
          </Link>
          <Button onClick={openAddModal} type="button">
            <Plus aria-hidden="true" className="size-4" />
            Добавить сотрудника
          </Button>
        </div>
      </header>

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Поиск</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 pl-10 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Имя, email, должность или телефон"
            type="search"
            value={search}
          />
        </label>
        <FilterMenu
          groups={[{
            key: 'status',
            label: 'Статус',
            defaultValue: 'active',
            value: filter,
            options: (['all', 'active', 'inactive'] satisfies EmployeeFilter[]).map((item) => ({
              value: item,
              label: filterLabels[item],
            })),
          }]}
          onApply={(values) => setFilter((values.status ?? 'active') as EmployeeFilter)}
        />
      </div>

      {employeesQuery.isLoading ? (
        <SkeletonList />
      ) : null}

      {employeesQuery.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">
          {employeesQuery.error.message}
        </div>
      ) : null}

      {!employeesQuery.isLoading && !employees.length ? (
        <EmptyState
          description="Добавьте существующего Supabase Auth пользователя как employee этой организации."
          icon={BriefcaseBusiness}
          title="Сотрудники пока не добавлены"
        />
      ) : null}

      {!employeesQuery.isLoading && employees.length > 0 && !visibleEmployees.length ? (
        <EmptyState
          description="Измените поиск или фильтр, чтобы увидеть сотрудников."
          icon={Search}
          title="Ничего не найдено"
        />
      ) : null}

      {visibleEmployees.length ? (
        <ul className="grid gap-2">
          {visibleEmployees.map((employee) => {
            const lockState = lockStateByMembershipId.get(employee.id)
            const pinBadge = lockState?.has_pending_pin_change
              ? { className: 'bg-amber-50 text-amber-800', label: 'Заявка' }
              : lockState?.has_pin
                ? { className: 'bg-emerald-50 text-emerald-800', label: 'Задан' }
                : { className: 'bg-slate-100 text-slate-600', label: 'Не задан' }
            const contact = [employee.profile?.email, employee.phone].filter(Boolean).join(' · ')
            return (
              <li
                className={cn(
                  'flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-colors hover:border-emerald-200',
                  !employee.is_active && 'opacity-70',
                )}
                key={employee.id}
              >
                <button
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  onClick={() => openEditModal(employee)}
                  type="button"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-cyan-50 !text-base font-semibold text-cyan-700">
                    {getInitial(employee.profile)}
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-4">
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate !text-[15px] font-semibold text-slate-950">{getDisplayName(employee)}</span>
                        {employee.job_title ? (
                          <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 !text-[11px] font-medium text-slate-600 sm:inline">{employee.job_title}</span>
                        ) : null}
                      </span>
                      <span className="block truncate !text-xs text-slate-500">{contact || '-'}</span>
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5 !text-[11px]">
                      <span className={cn('rounded px-1.5 py-0.5 font-medium', employee.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600')}>
                        {employee.is_active ? 'Активен' : 'Отключен'}
                      </span>
                      <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium', pinBadge.className)}>
                        <KeyRound aria-hidden="true" className="size-3" />
                        <span>PIN</span>
                        <span>{pinBadge.label}</span>
                      </span>
                    </span>
                    <span className="hidden whitespace-nowrap !text-xs tabular-nums text-slate-500 lg:block">{formatDate(employee.created_at)}</span>
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    aria-label="Открыть"
                    className="inline-flex size-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950"
                    onClick={() => openEditModal(employee)}
                    title="Открыть"
                    type="button"
                  >
                    <Edit3 aria-hidden="true" className="size-4" />
                  </button>
                  <button
                    aria-label={employee.is_active ? 'Отключить' : 'Восстановить'}
                    className={cn(
                      'hidden size-9 items-center justify-center rounded-md transition-colors disabled:opacity-50 sm:inline-flex',
                      employee.is_active ? 'text-red-700 hover:bg-red-50' : 'text-emerald-700 hover:bg-emerald-50',
                    )}
                    disabled={setActiveMutation.isPending}
                    onClick={() => setActiveMutation.mutate({ employee, isActive: !employee.is_active })}
                    title={employee.is_active ? 'Отключить' : 'Восстановить'}
                    type="button"
                  >
                    {employee.is_active
                      ? <UserMinus aria-hidden="true" className="size-4" />
                      : <CheckCircle2 aria-hidden="true" className="size-4" />}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {isAddOpen ? (
        <Modal onClose={() => setIsAddOpen(false)}>
          <section className="grid max-h-[calc(100svh-3rem)] w-full max-w-2xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">Добавить сотрудника</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  {t('employeeInvite.modalHint')}
                </p>
              </div>
              <ModalCloseButton
                aria-label="Закрыть"
                className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                onClick={() => setIsAddOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </ModalCloseButton>
            </div>

            <form className="grid gap-3 sm:grid-cols-[1fr_auto]" noValidate onSubmit={handleFindUser}>
              <Input
                error={addForm.formState.errors.email?.message}
                id="employee_email"
                label="Email"
                placeholder="name@company.com"
                type="email"
                {...addForm.register('email')}
              />
              <div className="flex items-end">
                <Button disabled={findUserMutation.isPending} type="submit" variant="secondary">
                  {findUserMutation.isPending ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <Search aria-hidden="true" className="size-4" />
                  )}
                  Найти
                </Button>
              </div>
            </form>

            {searchError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
                {searchError}
              </div>
            ) : null}

            {inviteEmail && !selectedUser ? (
              <div className="grid gap-4 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-start gap-3">
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800">
                    <Mail aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-950">{inviteEmail}</p>
                    <p className="mt-1 text-sm leading-6 text-slate-600">{t('employeeInvite.newAccount')}</p>
                  </div>
                </div>
                <form className="grid gap-4" noValidate onSubmit={handleAddEmployee}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      id="invite_employee_full_name"
                      label="Имя"
                      placeholder="Имя сотрудника"
                      {...addForm.register('full_name')}
                    />
                    <Input id="invite_employee_job_title" label="Должность" {...addForm.register('job_title')} />
                    <Input id="invite_employee_phone" label="Телефон" {...addForm.register('phone')} />
                  </div>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button onClick={() => setIsAddOpen(false)} type="button" variant="secondary">
                      Отмена
                    </Button>
                    <Button disabled={addEmployeeMutation.isPending} type="submit">
                      {addEmployeeMutation.isPending ? (
                        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                      ) : (
                        <Send aria-hidden="true" className="size-4" />
                      )}
                      {t('employeeInvite.sendAction')}
                    </Button>
                  </div>
                </form>
              </div>
            ) : null}

            {selectedUser ? (
              <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start gap-3">
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-cyan-50 text-base font-semibold text-cyan-700">
                    {getInitial(selectedUser)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-950">
                      {selectedUser.full_name || selectedUser.email}
                    </p>
                    <p className="truncate text-sm text-slate-600">{selectedUser.email}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {selectedUserIsOrganizationAdmin
                        ? 'Это администратор организации.'
                        : selectedUser.membership_id
                          ? selectedUser.membership_is_active
                            ? 'У пользователя уже есть активный доступ.'
                            : 'Доступ найден, но отключен. Можно восстановить.'
                          : 'Доступа к этой организации пока нет.'}
                    </p>
                  </div>
                </div>

                {selectedUserIsOrganizationAdmin ? (
                  <div className="grid gap-4">
                    <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm leading-6 text-emerald-900">
                      Администратор уже имеет доступ к рабочему месту. Откройте раздел "Рабочее место" в левом меню: там он сможет открыть смену, создавать заказы и принимать оплату.
                    </div>
                    <div className="flex justify-end">
                      <Button onClick={() => setIsAddOpen(false)} type="button" variant="secondary">
                        Отмена
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form className="grid gap-4" noValidate onSubmit={handleAddEmployee}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      id="employee_full_name"
                      label="Имя"
                      placeholder="Имя сотрудника"
                      {...addForm.register('full_name')}
                    />
                    <Input id="employee_job_title" label="Должность" {...addForm.register('job_title')} />
                    <Input id="employee_phone" label="Телефон" {...addForm.register('phone')} />
                    <label className="grid gap-1.5 text-sm font-medium text-slate-700 sm:col-span-2">
                      <span>Комментарий</span>
                      <textarea
                        className="min-h-24 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                        {...addForm.register('notes')}
                      />
                    </label>
                  </div>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button onClick={() => setIsAddOpen(false)} type="button" variant="secondary">
                      Отмена
                    </Button>
                    <Button
                      disabled={
                        addEmployeeMutation.isPending ||
                        (selectedUser.membership_is_active === true &&
                          selectedUser.membership_role === 'employee')
                      }
                      type="submit"
                    >
                      {addEmployeeMutation.isPending ? (
                        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                      ) : selectedUser.membership_is_active ? (
                        <UserRoundCheck aria-hidden="true" className="size-4" />
                      ) : (
                        <Plus aria-hidden="true" className="size-4" />
                      )}
                      {selectedUser.membership_id ? 'Восстановить доступ' : 'Добавить сотрудника'}
                    </Button>
                  </div>
                  </form>
                )}
              </div>
            ) : null}
          </section>
        </Modal>
      ) : null}

      {selectedEmployee ? (
        <Modal onClose={() => setSelectedEmployee(null)}>
          <form
            className="grid max-h-[calc(100svh-3rem)] w-full max-w-2xl gap-4 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-xl"
            noValidate
            onSubmit={handleUpdateEmployee}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-md bg-cyan-50 text-lg font-semibold text-cyan-700">
                  {getInitial(selectedEmployee.profile)}
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold text-slate-950">
                    {getDisplayName(selectedEmployee)}
                  </h3>
                  <p className="truncate text-sm text-slate-600">
                    {selectedEmployee.profile?.email ?? 'Email недоступен'}
                  </p>
                </div>
              </div>
              <ModalCloseButton
                aria-label="Закрыть"
                className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                onClick={() => setSelectedEmployee(null)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </ModalCloseButton>
            </div>

            <dl className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium uppercase text-slate-500">Роль</dt>
                <dd className="mt-1 text-slate-900">employee</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase text-slate-500">Статус</dt>
                <dd className="mt-1 text-slate-900">
                  {selectedEmployee.is_active ? 'Активен' : 'Отключен'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase text-slate-500">Дата добавления</dt>
                <dd className="mt-1 text-slate-900">{formatDate(selectedEmployee.created_at)}</dd>
              </div>
              <div className="sm:col-span-3">
                <dt className="text-xs font-medium uppercase text-slate-500">UUID</dt>
                <dd className="mt-1 break-all font-mono text-xs text-slate-700">
                  {selectedEmployee.user_id}
                </dd>
              </div>
            </dl>

            <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-slate-950">PIN блокировки сайта</h4>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    {employeeLockStatesQuery.isLoading
                      ? 'Загрузка статуса PIN...'
                      : selectedEmployeeLockState?.has_pending_pin_change
                        ? t('employeeShift.pinChangeRequested', {
                            date: selectedEmployeeLockState.pending_pin_change_requested_at
                              ? ` ${formatDateTime(selectedEmployeeLockState.pending_pin_change_requested_at)}`
                              : '',
                          })
                        : selectedEmployeeLockState?.has_pin
                          ? 'PIN задан и может использоваться для блокировки рабочего экрана.'
                          : 'PIN ещё не задан.'}
                  </p>
                </div>
                <span
                  className={cn(
                    'w-fit rounded-md px-2 py-1 text-xs font-medium',
                    selectedEmployeeLockState?.has_pending_pin_change
                      ? 'bg-orange-50 text-orange-800'
                      : selectedEmployeeLockState?.has_pin
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {selectedEmployeeLockState?.has_pending_pin_change
                    ? 'Нужна проверка'
                    : selectedEmployeeLockState?.has_pin
                      ? 'Активен'
                      : 'Не задан'}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                  <span>Новый PIN</span>
                  <input
                    className="min-h-11 rounded-md border border-slate-200 bg-white px-3 text-center text-lg font-semibold tracking-[0.35em] text-slate-950 outline-none transition-colors placeholder:tracking-normal placeholder:text-sm placeholder:font-normal focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                    inputMode="numeric"
                    maxLength={4}
                    onChange={(event) => {
                      setPinError(null)
                      setEmployeePin(normalizePin(event.target.value))
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        handleSetEmployeePin(selectedEmployee)
                      }
                    }}
                    placeholder="0000"
                    type="password"
                    value={employeePin}
                  />
                </label>
                <div className="flex items-end">
                  <Button
                    disabled={setEmployeePinMutation.isPending}
                    onClick={() => handleSetEmployeePin(selectedEmployee)}
                    type="button"
                    variant="secondary"
                  >
                    {setEmployeePinMutation.isPending ? (
                      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                    ) : (
                      <KeyRound aria-hidden="true" className="size-4" />
                    )}
                    Задать PIN
                  </Button>
                </div>
              </div>

              {selectedEmployeeLockState?.has_pending_pin_change ? (
                <div className="flex flex-col gap-2 rounded-md border border-orange-100 bg-orange-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-orange-900">Одобрите заявку, чтобы новый PIN начал работать.</p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      disabled={approveEmployeePinMutation.isPending || rejectEmployeePinMutation.isPending}
                      onClick={() => approveEmployeePinMutation.mutate(selectedEmployee)}
                      type="button"
                    >
                      {approveEmployeePinMutation.isPending ? (
                        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                      ) : (
                        <ShieldCheck aria-hidden="true" className="size-4" />
                      )}
                      Одобрить
                    </Button>
                    <Button
                      disabled={approveEmployeePinMutation.isPending || rejectEmployeePinMutation.isPending}
                      onClick={() => rejectEmployeePinMutation.mutate(selectedEmployee)}
                      type="button"
                      variant="secondary"
                    >
                      Отклонить
                    </Button>
                  </div>
                </div>
              ) : null}

              {pinError ? (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
                  {pinError}
                </div>
              ) : null}
            </section>

            {selectedEmployee.role === 'employee' ? (
              <ResetUserMfaSection organizationId={organizationId} userId={selectedEmployee.user_id} />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                error={editForm.formState.errors.full_name?.message}
                id="edit_full_name"
                label="Имя"
                placeholder="Имя сотрудника"
                {...editForm.register('full_name')}
              />
              <Input
                error={editForm.formState.errors.job_title?.message}
                id="edit_job_title"
                label="Должность"
                {...editForm.register('job_title')}
              />
              <Input
                error={editForm.formState.errors.phone?.message}
                id="edit_phone"
                label="Телефон"
                {...editForm.register('phone')}
              />
              <Input
                error={editForm.formState.errors.sort_order?.message}
                id="edit_sort_order"
                label="Порядок"
                min={0}
                type="number"
                {...editForm.register('sort_order', { valueAsNumber: true })}
              />
              <label className="grid gap-1.5 text-sm font-medium text-slate-700 sm:col-span-2">
                <span>Комментарий</span>
                <textarea
                  className="min-h-24 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                  {...editForm.register('notes')}
                />
              </label>
            </div>

            {updateEmployeeMutation.isError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
                {updateEmployeeMutation.error.message}
              </div>
            ) : null}

            {setActiveMutation.isError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
                {setActiveMutation.error.message}
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button
                disabled={setActiveMutation.isPending}
                onClick={() =>
                  setActiveMutation.mutate({
                    employee: selectedEmployee,
                    isActive: !selectedEmployee.is_active,
                  })
                }
                type="button"
                variant={selectedEmployee.is_active ? 'danger' : 'secondary'}
              >
                {selectedEmployee.is_active ? (
                  <UserMinus aria-hidden="true" className="size-4" />
                ) : (
                  <CheckCircle2 aria-hidden="true" className="size-4" />
                )}
                {selectedEmployee.is_active ? 'Отключить доступ' : 'Восстановить доступ'}
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button onClick={() => setSelectedEmployee(null)} type="button" variant="secondary">
                  Отмена
                </Button>
                <Button disabled={updateEmployeeMutation.isPending} type="submit">
                  {updateEmployeeMutation.isPending ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <Edit3 aria-hidden="true" className="size-4" />
                  )}
                  Сохранить
                </Button>
              </div>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  )
}
