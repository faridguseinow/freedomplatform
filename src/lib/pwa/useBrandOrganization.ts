import { useMemo } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { USER_ROLES } from '../../types/roles'
import { getCurrentAppHost } from '../routing/appHost'

/**
 * Чьё приложение сейчас открыто.
 * - Поддомен клуба — всегда этот клуб (даже до входа).
 * - admin-домен — платформа.
 * - Остальные режимы — клуб текущего владельца/сотрудника; платформа — только у владельца платформы.
 */
export function useBrandOrganization() {
  const { currentOrganization, hostOrganization, role } = useAuth()

  return useMemo(() => {
    const host = getCurrentAppHost()
    if (host.mode === 'platform-admin') return null
    if (host.mode === 'tenant') return currentOrganization ?? hostOrganization ?? null
    return role && role !== USER_ROLES.platformOwner ? currentOrganization : null
  }, [currentOrganization, hostOrganization, role])
}
