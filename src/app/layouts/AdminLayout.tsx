import { lazy, Suspense } from 'react'
import { AppLayout } from './AppLayout'
import { adminNavItems } from '../router/routes'
import { useAuth } from '../../hooks/useAuth'
import { getTenantRoutePath } from '../../lib/routing/appHost'

// Приветствие нужно один раз — грузим его отдельным файлом, не утяжеляя запуск панели.
const WelcomeOnboarding = lazy(() =>
  import('../../features/onboarding/WelcomeOnboarding').then((module) => ({ default: module.WelcomeOnboarding })),
)

export function AdminLayout() {
  const { currentOrganization } = useAuth()
  const organizationSlug = currentOrganization?.slug
  const navItems = adminNavItems.map((item) => ({
    ...item,
    path: getTenantRoutePath(item.path, organizationSlug),
  }))

  return (
    <>
      <AppLayout hideHeader navItems={navItems} productArea="Организация" />
      <Suspense fallback={null}>
        <WelcomeOnboarding />
      </Suspense>
    </>
  )
}
