import type { Session } from '@supabase/supabase-js'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react'
import { queryClient } from '../../lib/query/client'
import { supabase } from '../../lib/supabase/client'
import type {
  AppRole,
  OrganizationMembershipRow,
  OrganizationRow,
  ProfileRow,
} from '../../lib/supabase/database.types'
import { getCurrentAppHost, getRouteOrganizationSlug } from '../../lib/routing/appHost'
import { USER_ROLES } from '../../types/roles'
import {
  AuthContext,
  MFA_REQUIRED,
  type AuthContextValue,
  type DemoRole,
  type HostOrganizationState,
  type MfaStatus,
  type OrganizationLoginBrand,
  type SignInCredentials,
  type SignInResult,
} from './AuthContext'
import { toServerError } from '../../lib/errors/serverErrors'
import { resolveMfaStatus } from './mfaApi'
import { syncAccentFromAccount } from '../../lib/theme/accentApi'

const profileSelect =
  'id,email,full_name,avatar_path,preferred_locale,is_active,created_at,updated_at'

const membershipSelect =
  'id,organization_id,user_id,role,is_active,job_title,phone,notes,sort_order,deactivated_at,created_by,created_at,updated_at'

const organizationSelect =
  'id,name,slug,description,logo_path,status,default_locale,timezone,currency_code,created_by,created_at,updated_at,archived_at'
const appHost = getCurrentAppHost()

type AccessContext = {
  profile: ProfileRow
  role: AppRole
  organizationId: string | null
  currentOrganization: OrganizationRow | null
  memberships: OrganizationMembershipRow[]
  availableOrganizations: OrganizationRow[]
}

const pickMembership = (memberships: OrganizationMembershipRow[]) =>
  [...memberships].sort((first, second) => {
    if (first.role === second.role) {
      return first.created_at.localeCompare(second.created_at)
    }

    return first.role === 'organization_admin' ? -1 : 1
  })[0] ?? null

const getOrganizationSlugFromLocation = () => {
  if (typeof window === 'undefined') return null

  const hostnameSlug = getRouteOrganizationSlug(null)
  if (hostnameSlug) return hostnameSlug

  const [firstSegment, secondSegment] = window.location.pathname.split('/').filter(Boolean)

  if (!firstSegment || ['platform', 'login', 'access-not-configured'].includes(firstSegment)) {
    return null
  }

  if (['admin', 'employee'].includes(firstSegment)) {
    return null
  }

  if (!secondSegment || ['admin', 'employee'].includes(secondSegment)) {
    return firstSegment
  }

  return null
}

/** Повторы загрузки доступа при временном сбое: сразу, через 1,5 с, 4 с и 8 с. */
const ACCESS_RETRY_DELAYS_MS = [0, 1500, 4000, 8000]

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<ProfileRow | null>(null)
  const [role, setRole] = useState<AppRole | null>(null)
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const [currentOrganization, setCurrentOrganization] = useState<OrganizationRow | null>(null)
  const [memberships, setMemberships] = useState<OrganizationMembershipRow[]>([])
  const [availableOrganizations, setAvailableOrganizations] = useState<OrganizationRow[]>([])
  const [hostOrganization, setHostOrganization] = useState<OrganizationLoginBrand | null>(null)
  const [hostOrganizationState, setHostOrganizationState] = useState<HostOrganizationState>(
    appHost.mode === 'tenant' ? 'loading' : 'not-applicable',
  )
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [mfaStatus, setMfaStatus] = useState<MfaStatus>('not-required')
  const mfaStatusRef = useRef<MfaStatus>('not-required')
  const currentUserIdRef = useRef<string | null>(null)
  const demoSignInRef = useRef(false)
  // Сбой сети или сервера при загрузке доступа — не причина выкидывать человека из системы.
  const transientAccessErrorRef = useRef(false)
  const lastAccessRef = useRef<{ userId: string; context: AccessContext } | null>(null)

  useEffect(() => {
    currentUserIdRef.current = session?.user.id ?? null
  }, [session?.user.id])

  const clearAccess = useCallback(() => {
    mfaStatusRef.current = 'not-required'
    setMfaStatus('not-required')
    setProfile(null)
    setRole(null)
    setOrganizationId(null)
    setCurrentOrganization(null)
    setMemberships([])
    setAvailableOrganizations([])
  }, [])

  const applyAccessContext = useCallback((context: AccessContext | null) => {
    if (context?.profile) {
      lastAccessRef.current = { userId: context.profile.id, context }
    }
    if (!context) {
      setProfile(null)
      setRole(null)
      setOrganizationId(null)
      setCurrentOrganization(null)
      setMemberships([])
      setAvailableOrganizations([])
      return
    }

    setProfile(context.profile)
    setRole(context.role)
    setOrganizationId(context.organizationId)
    setCurrentOrganization(context.currentOrganization)
    setMemberships(context.memberships)
    setAvailableOrganizations(context.availableOrganizations)
  }, [])

  const updateMfaStatus = useCallback((nextStatus: MfaStatus) => {
    mfaStatusRef.current = nextStatus
    setMfaStatus(nextStatus)
  }, [])

  const loadOrganizationAccess = useCallback(async (userId: string) => {
    transientAccessErrorRef.current = false
    const { data: nextProfile, error: profileLoadError } = await supabase
      .from('profiles')
      .select(profileSelect)
      .eq('id', userId)
      .maybeSingle()

    if (profileLoadError) {
      transientAccessErrorRef.current = true
      setAuthError('Не удалось загрузить профиль пользователя.')
      return null
    }

    if (!nextProfile) {
      setAuthError('Профиль пользователя пока не создан.')
      return null
    }

    if (!nextProfile.is_active) {
      setAuthError('Аккаунт отключен. Обратитесь к владельцу Freedom Platform.')
      return null
    }

    // Цвет интерфейса из аккаунта (в фоне, не задерживает вход).
    void syncAccentFromAccount(userId)

    const { data: platformRole, error: platformRoleError } = await supabase
      .from('platform_user_roles')
      .select('user_id,role,created_by,created_at')
      .eq('user_id', userId)
      .maybeSingle()

    if (platformRoleError) {
      transientAccessErrorRef.current = true
      setAuthError('Не удалось проверить глобальную роль пользователя.')
      return null
    }

    if (platformRole?.role === USER_ROLES.platformOwner) {
      const { data: organizations, error: organizationsError } = await supabase
        .from('organizations')
        .select(organizationSelect)
        .eq('status', 'active')
        .order('created_at', { ascending: true })

      if (organizationsError) {
        transientAccessErrorRef.current = true
        setAuthError('Не удалось загрузить организации платформы.')
        return null
      }

      const requestedOrganizationSlug = getOrganizationSlugFromLocation()
      const selectedOrganization = requestedOrganizationSlug
        ? (organizations ?? []).find((item) => item.slug === requestedOrganizationSlug) ?? null
        : null

      setAuthError(null)
      return {
        profile: nextProfile,
        role: USER_ROLES.platformOwner,
        organizationId: selectedOrganization?.id ?? null,
        currentOrganization: selectedOrganization,
        memberships: [],
        availableOrganizations: organizations ?? [],
      } satisfies AccessContext
    }

    const { data: nextMemberships, error: membershipsError } = await supabase
      .from('organization_memberships')
      .select(membershipSelect)
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: true })

    if (membershipsError) {
      transientAccessErrorRef.current = true
      setAuthError('Не удалось загрузить доступ к организациям.')
      return null
    }

    if (!nextMemberships.length) {
      setAuthError('Ваш аккаунт создан, но доступ к организации еще не настроен.')
      return null
    }

    const organizationIds = [...new Set(nextMemberships.map((item) => item.organization_id))]
    const { data: organizations, error: organizationsError } = await supabase
      .from('organizations')
      .select(organizationSelect)
      .in('id', organizationIds)
      .eq('status', 'active')

    if (organizationsError) {
      transientAccessErrorRef.current = true
      setAuthError('Не удалось загрузить активные организации.')
      return null
    }

    if (!organizations.length) {
      setAuthError('Организация отключена или архивирована. Рабочий доступ временно недоступен.')
      return null
    }

    const activeOrganizationIds = new Set(organizations.map((item) => item.id))
    const activeMemberships = nextMemberships.filter((item) =>
      activeOrganizationIds.has(item.organization_id),
    )
    const requestedOrganizationSlug = getOrganizationSlugFromLocation()
    const requestedOrganization = requestedOrganizationSlug
      ? organizations.find((item) => item.slug === requestedOrganizationSlug)
      : null
    const requestedMembership = requestedOrganization
      ? activeMemberships.find((item) => item.organization_id === requestedOrganization.id)
      : null
    const selectedMembership = requestedOrganizationSlug
      ? requestedMembership
      : pickMembership(activeMemberships)

    if (!selectedMembership) {
      const fallbackMembership = pickMembership(activeMemberships)
      if (requestedOrganizationSlug && fallbackMembership) {
        setAuthError(null)
        return {
          profile: nextProfile,
          role: fallbackMembership.role,
          organizationId: null,
          currentOrganization: null,
          memberships: activeMemberships,
          availableOrganizations: organizations,
        } satisfies AccessContext
      }

      setAuthError('Для аккаунта нет активного доступа к организации.')
      return null
    }

    const selectedOrganization =
      organizations.find((item) => item.id === selectedMembership.organization_id) ?? null

    setAuthError(null)
    return {
      profile: nextProfile,
      role: selectedMembership.role,
      organizationId: selectedMembership.organization_id,
      currentOrganization: selectedOrganization,
      memberships: activeMemberships,
      availableOrganizations: organizations,
    } satisfies AccessContext
  }, [])

  // Organizations with mfa_required hide their data until the session passed
  // the authenticator check (aal2), so resolve that before loading access.
  const loadAccessContext = useCallback(
    async (userId: string) => {
      const nextMfaStatus = await resolveMfaStatus()
      updateMfaStatus(nextMfaStatus)

      if (nextMfaStatus === 'challenge' || nextMfaStatus === 'enroll') {
        setAuthError(null)
        return null
      }

      // Временный сбой (сеть, сервер) — пробуем ещё несколько раз, а если не вышло,
      // оставляем прежний доступ этого же человека вместо экрана ошибки.
      for (const delayMs of ACCESS_RETRY_DELAYS_MS) {
        if (delayMs) await new Promise((resolve) => window.setTimeout(resolve, delayMs))
        const context = await loadOrganizationAccess(userId)
        if (context || !transientAccessErrorRef.current) return context
      }
      const previous = lastAccessRef.current
      if (previous?.userId === userId) {
        setAuthError(null)
        return previous.context
      }
      return null
    },
    [loadOrganizationAccess, updateMfaStatus],
  )

  const applySession = useCallback(
    async (nextSession: Session | null) => {
      setSession(nextSession)

      if (!nextSession?.user) {
        clearAccess()
        setAuthError(null)
        return null
      }

      const context = await loadAccessContext(nextSession.user.id)
      applyAccessContext(context)
      return context?.role ?? null
    },
    [applyAccessContext, clearAccess, loadAccessContext],
  )

  useEffect(() => {
    let isMounted = true

    const bootstrap = async () => {
      setIsLoading(true)
      clearAccess()

      const hostResolutionPromise =
        appHost.mode === 'tenant'
          ? supabase
              .rpc('resolve_organization_login', { target_slug: appHost.slug })
              .maybeSingle()
          : Promise.resolve({ data: null, error: null })
      const [{ data, error }, hostResolution] = await Promise.all([
        supabase.auth.getSession(),
        hostResolutionPromise,
      ])

      if (!isMounted) {
        return
      }

      if (appHost.mode === 'tenant') {
        if (hostResolution.error) {
          setHostOrganization(null)
          setHostOrganizationState('error')
        } else if (!hostResolution.data) {
          setHostOrganization(null)
          setHostOrganizationState('not-found')
        } else if (hostResolution.data.organization_status !== 'active') {
          setHostOrganization({
            id: hostResolution.data.organization_id,
            name: hostResolution.data.organization_name,
            slug: hostResolution.data.organization_slug,
            logo_path: hostResolution.data.organization_logo_path,
            status: hostResolution.data.organization_status,
          })
          setHostOrganizationState('unavailable')
        } else {
          setHostOrganization({
            id: hostResolution.data.organization_id,
            name: hostResolution.data.organization_name,
            slug: hostResolution.data.organization_slug,
            logo_path: hostResolution.data.organization_logo_path,
            status: hostResolution.data.organization_status,
          })
          setHostOrganizationState('resolved')
        }
      }

      if (error) {
        setSession(null)
        clearAccess()
        setAuthError('Не удалось проверить текущую сессию.')
        setIsLoading(false)
        return
      }

      if (
        appHost.mode === 'tenant' &&
        appHost.slug === 'demo' &&
        data.session?.user.is_anonymous
      ) {
        await supabase.auth.signOut({ scope: 'local' })
        await applySession(null)
      } else {
        await applySession(data.session)
      }

      if (isMounted) {
        setIsLoading(false)
      }
    }

    void bootstrap()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      void (async () => {
        if (event === 'SIGNED_OUT' || !nextSession?.user) {
          lastAccessRef.current = null
          setSession(null)
          currentUserIdRef.current = null
          clearAccess()
          setAuthError(null)
          setIsLoading(false)
          return
        }

        setSession(nextSession)

        if (demoSignInRef.current) {
          return
        }

        const currentUserId = currentUserIdRef.current
        const nextUserId = nextSession.user.id
        currentUserIdRef.current = nextUserId
        // Обновление токена (раз в час и при возврате в приложение) доступ не меняет —
        // перезагружать его незачем: любой сбой сети в этот момент выглядел как «вылет».
        const isRoutineRefresh =
          (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
          currentUserId === nextUserId &&
          lastAccessRef.current?.userId === nextUserId
        const shouldReloadAccess =
          !isRoutineRefresh &&
          (event === 'SIGNED_IN' ||
            event === 'INITIAL_SESSION' ||
            event === 'TOKEN_REFRESHED' ||
            event === 'MFA_CHALLENGE_VERIFIED' ||
            currentUserId !== nextUserId)

        if (!shouldReloadAccess) {
          return
        }

        if (!currentUserId) {
          setIsLoading(true)
        }

        const context = await loadAccessContext(nextUserId)
        applyAccessContext(context)
        setIsLoading(false)
      })()
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [applyAccessContext, applySession, clearAccess, loadAccessContext])

  const userId = session?.user.id

  const refreshAccessContext = useCallback(async () => {
    if (!userId) {
      clearAccess()
      return null
    }

    const context = await loadAccessContext(userId)
    applyAccessContext(context)
    return context?.role ?? null
  }, [applyAccessContext, clearAccess, loadAccessContext, userId])

  const refreshProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null)
      return null
    }

    const context = await loadAccessContext(userId)
    applyAccessContext(context)
    return context?.profile ?? null
  }, [applyAccessContext, loadAccessContext, userId])

  const selectOrganizationBySlug = useCallback(
    (slug: string) => {
      const nextOrganization = availableOrganizations.find((organization) => organization.slug === slug)

      if (!nextOrganization) {
        return null
      }

      if (role === USER_ROLES.platformOwner) {
        setOrganizationId(nextOrganization.id)
        setCurrentOrganization(nextOrganization)
        setRole(USER_ROLES.platformOwner)

        return USER_ROLES.platformOwner
      }

      const nextMembership =
        memberships.find((membership) => membership.organization_id === nextOrganization.id) ?? null

      if (!nextMembership) {
        return null
      }

      setOrganizationId(nextOrganization.id)
      setCurrentOrganization(nextOrganization)
      setRole(nextMembership.role)

      return nextMembership.role
    },
    [availableOrganizations, memberships, role],
  )

  const clearOrganizationView = useCallback(() => {
    if (role !== USER_ROLES.platformOwner) return

    setOrganizationId(null)
    setCurrentOrganization(null)
  }, [role])

  const signIn = useCallback(
    async ({ login, password }: SignInCredentials): Promise<SignInResult> => {
      setIsLoading(true)
      setAuthError(null)
      clearAccess()

      const { data, error } = await supabase.auth.signInWithPassword({
        email: login.trim(),
        password,
      })

      if (error) {
        setIsLoading(false)
        throw error.message ? toServerError(error) : new Error('Не удалось войти.')
      }

      setSession(data.session)
      const context = data.user ? await loadAccessContext(data.user.id) : null
      applyAccessContext(context)
      setIsLoading(false)

      if (!context && (mfaStatusRef.current === 'challenge' || mfaStatusRef.current === 'enroll')) {
        return MFA_REQUIRED
      }

      return context?.role ?? null
    },
    [applyAccessContext, clearAccess, loadAccessContext],
  )

  const signInDemo = useCallback(
    async (demoRole: DemoRole) => {
      if (appHost.mode !== 'tenant' || appHost.slug !== 'demo') {
        throw new Error('Демо-вход доступен только на demo-домене.')
      }

      setIsLoading(true)
      setAuthError(null)
      clearAccess()
      demoSignInRef.current = true

      try {
        const { data: loginData, error: loginError } = await supabase.functions.invoke<{
          token_hash?: string
          error?: string
        }>('demo-login', {
          body: { action: 'login', role: demoRole },
        })

        if (loginError || !loginData?.token_hash) {
          throw new Error(
            loginData?.error || loginError?.message || 'Не удалось открыть демо-режим.',
          )
        }

        const { data, error } = await supabase.auth.verifyOtp({
          token_hash: loginData.token_hash,
          type: 'magiclink',
        })

        if (error || !data.user || !data.session) {
          throw error?.message ? toServerError(error) : new Error('Не удалось настроить демо-доступ.')
        }

        setSession(data.session)
        currentUserIdRef.current = data.user.id
        const context = await loadOrganizationAccess(data.user.id)
        applyAccessContext(context)

        return context?.role ?? null
      } finally {
        demoSignInRef.current = false
        setIsLoading(false)
      }
    },
    [applyAccessContext, clearAccess, loadOrganizationAccess],
  )

  useEffect(() => {
    const isFixedDemoSession =
      appHost.mode === 'tenant' &&
      appHost.slug === 'demo' &&
      session?.user.app_metadata.demo_account === true

    if (!isFixedDemoSession) return

    let isCancelled = false
    const cleanup = async () => {
      const { data, error } = await supabase.functions.invoke<{ reset?: boolean }>('demo-login', {
        body: { action: 'cleanup' },
      })

      if (!isCancelled && !error && data?.reset) {
        await queryClient.invalidateQueries()
        await supabase.auth.signOut({ scope: 'local' })
      }
    }

    void cleanup()
    const intervalId = window.setInterval(() => void cleanup(), 60_000)

    return () => {
      isCancelled = true
      window.clearInterval(intervalId)
    }
  }, [session?.user.app_metadata.demo_account, session?.user.id])

  const completeMfa = useCallback(async () => {
    const { data, error } = await supabase.auth.getSession()
    const nextUserId = data.session?.user.id

    if (error || !nextUserId) {
      return null
    }

    setIsLoading(true)
    setSession(data.session)
    const context = await loadAccessContext(nextUserId)
    applyAccessContext(context)
    setIsLoading(false)
    return context?.role ?? null
  }, [applyAccessContext, loadAccessContext])

  const signOut = useCallback(async () => {
    setIsLoading(true)
    // Только это устройство. По умолчанию Supabase выходит «глобально» — со всех устройств
    // аккаунта сразу, и человека выкидывало на телефоне, планшете и кассе, стоило выйти где-то одном.
    await supabase.auth.signOut({ scope: 'local' })
    setSession(null)
    clearAccess()
    setAuthError(null)
    setIsLoading(false)
  }, [clearAccess])

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      profile,
      role,
      organizationId,
      currentOrganization,
      memberships,
      availableOrganizations,
      hostOrganization,
      hostOrganizationState,
      isLoading,
      authError,
      profileError: authError,
      mfaStatus,
      signIn,
      signInDemo,
      signOut,
      refreshProfile,
      refreshAccessContext,
      selectOrganizationBySlug,
      clearOrganizationView,
      completeMfa,
    }),
    [
      completeMfa,
      mfaStatus,
      authError,
      availableOrganizations,
      clearOrganizationView,
      currentOrganization,
      hostOrganization,
      hostOrganizationState,
      isLoading,
      memberships,
      organizationId,
      profile,
      refreshAccessContext,
      refreshProfile,
      selectOrganizationBySlug,
      role,
      session,
      signIn,
      signInDemo,
      signOut,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
