import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PageSkeleton } from '../../components/ui/Skeleton'
import { AdminLayout } from '../layouts/AdminLayout'
import { EmployeeLayout } from '../layouts/EmployeeLayout'
import { PlatformLayout } from '../layouts/PlatformLayout'
import { LegacyOrganizationRedirect } from './LegacyOrganizationRedirect'
import { OrganizationSlugHomeRedirect } from './OrganizationSlugHomeRedirect'
import { OrganizationSlugRoute } from './OrganizationSlugRoute'
import { ProtectedRoute } from './ProtectedRoute'
import { RoleRoute } from './RoleRoute'
import { RootRedirect } from './RootRedirect'
import { AccessNotConfiguredPage } from '../../features/auth/pages/AccessNotConfiguredPage'
import { LoginPage } from '../../features/auth/pages/LoginPage'
import { MfaGate } from '../../features/auth/pages/MfaPage'
import { NotFoundPage } from '../../pages/NotFoundPage'
import { USER_ROLES } from '../../types/roles'
import { FinanceAccessGuard } from '../../features/finance/components/FinanceAccessGuard'
import { getCurrentAppHost } from '../../lib/routing/appHost'
import {
  AccessDeniedRoute,
  CanonicalHostRedirect,
  PlatformAdminRoute,
  TenantHostBoundary,
} from './HostRoutes'

const AdminDashboardPage = lazy(() =>
  import('../../features/organization/pages/AdminDashboardPage').then((module) => ({
    default: module.AdminDashboardPage,
  })),
)
const AdminLiveMonitorPage = lazy(() =>
  import('../../features/organization/pages/AdminLiveMonitorPage').then((module) => ({
    default: module.AdminLiveMonitorPage,
  })),
)
const AdminEmployeesPage = lazy(() =>
  import('../../features/organization/pages/AdminEmployeesPage').then((module) => ({
    default: module.AdminEmployeesPage,
  })),
)
const AdminSettingsPage = lazy(() =>
  import('../../features/organization/pages/AdminSettingsPage').then((module) => ({
    default: module.AdminSettingsPage,
  })),
)
const AdminCategoriesPage = lazy(() =>
  import('../../features/organization/pages/AdminCategoriesPage').then((module) => ({
    default: module.AdminCategoriesPage,
  })),
)
const AdminPlacesPage = lazy(() =>
  import('../../features/organization/pages/AdminPlacesPage').then((module) => ({
    default: module.AdminPlacesPage,
  })),
)
const AdminProductsPage = lazy(() =>
  import('../../features/organization/pages/AdminProductsPage').then((module) => ({
    default: module.AdminProductsPage,
  })),
)
const AdminServicesPage = lazy(() =>
  import('../../features/organization/pages/AdminServicesPage').then((module) => ({
    default: module.AdminServicesPage,
  })),
)
const AdminInventoryPage = lazy(() =>
  import('../../features/organization/pages/AdminInventoryPage').then((module) => ({
    default: module.AdminInventoryPage,
  })),
)
const AdminInventoryDocumentsPage = lazy(() =>
  import('../../features/organization/pages/AdminInventoryDocumentsPage').then((module) => ({
    default: module.AdminInventoryDocumentsPage,
  })),
)
const AdminInventoryProductPage = lazy(() =>
  import('../../features/organization/pages/AdminInventoryProductPage').then((module) => ({
    default: module.AdminInventoryProductPage,
  })),
)
const AdminPromotionsPage = lazy(() =>
  import('../../features/organization/pages/AdminPromotionsPage').then((module) => ({
    default: module.AdminPromotionsPage,
  })),
)
const AdminOnlineMenuPage = lazy(() =>
  import('../../features/organization/online-menu/AdminOnlineMenuPage').then((module) => ({
    default: module.AdminOnlineMenuPage,
  })),
)
const AdminCombosPage = lazy(() =>
  import('../../features/organization/pages/AdminCombosPage').then((module) => ({
    default: module.AdminCombosPage,
  })),
)
const AdminOrdersPage = lazy(() =>
  import('../../features/organization/pages/AdminOrdersPage').then((module) => ({
    default: module.AdminOrdersPage,
  })),
)
const AdminDebtsPage = lazy(() =>
  import('../../features/organization/pages/AdminDebtsPage').then((module) => ({
    default: module.AdminDebtsPage,
  })),
)
const AdminOrderDetailPage = lazy(() =>
  import('../../features/organization/pages/AdminOrderDetailPage').then((module) => ({
    default: module.AdminOrderDetailPage,
  })),
)
const AdminActivityPage = lazy(() =>
  import('../../features/organization/pages/AdminActivityPage').then((module) => ({
    default: module.AdminActivityPage,
  })),
)
const AdminShiftsPage = lazy(() =>
  import('../../features/organization/pages/AdminShiftsPage').then((module) => ({
    default: module.AdminShiftsPage,
  })),
)
const AdminShiftDetailPage = lazy(() =>
  import('../../features/organization/pages/AdminShiftDetailPage').then((module) => ({
    default: module.AdminShiftDetailPage,
  })),
)
const AdminShiftTemplatesPage = lazy(() =>
  import('../../features/organization/pages/AdminShiftTemplatesPage').then((module) => ({
    default: module.AdminShiftTemplatesPage,
  })),
)
const AdminOperationalDaysPage = lazy(() =>
  import('../../features/organization/pages/AdminOperationalDaysPage').then((module) => ({
    default: module.AdminOperationalDaysPage,
  })),
)
const AdminNotificationSettingsPage = lazy(() =>
  import('../../features/organization/pages/AdminNotificationSettingsPage').then((module) => ({
    default: module.AdminNotificationSettingsPage,
  })),
)
const AdminFinancePage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinancePage,
  })),
)
const AdminFinanceIncomePage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceIncomePage,
  })),
)
const AdminSalaryPage = lazy(() =>
  import('../../features/salary/pages/AdminSalaryPage').then((module) => ({
    default: module.AdminSalaryPage,
  })),
)
const AdminFinanceExpensesPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceExpensesPage,
  })),
)
const AdminFinanceRecurringPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceRecurringPage,
  })),
)
const AdminFinancePurchasesPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinancePurchasesPage,
  })),
)
const AdminFinanceCashFlowPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceCashFlowPage,
  })),
)
const AdminFinanceProfitLossPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceProfitLossPage,
  })),
)
const AdminFinancePeriodsPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinancePeriodsPage,
  })),
)
const AdminFinancePeriodDetailPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinancePeriodDetailPage,
  })),
)
const AdminFinanceSettingsPage = lazy(() =>
  import('../../features/finance/pages/AdminFinancePages').then((module) => ({
    default: module.AdminFinanceSettingsPage,
  })),
)
const PlatformFinancePage = lazy(() =>
  import('../../features/finance/pages/PlatformFinancePages').then((module) => ({
    default: module.PlatformFinancePage,
  })),
)
const PlatformFinanceOrganizationPage = lazy(() =>
  import('../../features/finance/pages/PlatformFinancePages').then((module) => ({
    default: module.PlatformFinanceOrganizationPage,
  })),
)
const PlatformOverviewPage = lazy(() =>
  import('../../features/platform/pages/PlatformOverviewPage').then((module) => ({
    default: module.PlatformOverviewPage,
  })),
)
const PlatformOrganizationsPage = lazy(() =>
  import('../../features/platform/pages/PlatformOrganizationsPage').then((module) => ({
    default: module.PlatformOrganizationsPage,
  })),
)
const PlatformOrganizationUsersPage = lazy(() =>
  import('../../features/platform/pages/PlatformOrganizationUsersPage').then((module) => ({
    default: module.PlatformOrganizationUsersPage,
  })),
)
const PlatformOrganizationSetupPage = lazy(() =>
  import('../../features/platform/pages/PlatformOrganizationSetupPage').then((module) => ({
    default: module.PlatformOrganizationSetupPage,
  })),
)
const PlatformSettingsPage = lazy(() =>
  import('../../features/platform/pages/PlatformSettingsPage').then((module) => ({
    default: module.PlatformSettingsPage,
  })),
)
const PlatformMailPage = lazy(() =>
  import('../../features/platform/mail/PlatformMailPage').then((module) => ({
    default: module.PlatformMailPage,
  })),
)
const EmployeeWorkspacePage = lazy(() =>
  import('../../features/employee/pages/EmployeeWorkspacePage').then((module) => ({
    default: module.EmployeeWorkspacePage,
  })),
)
const EmployeeShiftPage = lazy(() =>
  import('../../features/employee/pages/EmployeeShiftPage').then((module) => ({
    default: module.EmployeeShiftPage,
  })),
)
const AdminHelpPage = lazy(() =>
  import('../../features/help/pages/HelpPage').then((module) => ({
    default: module.AdminHelpPage,
  })),
)
const EmployeeHelpPage = lazy(() =>
  import('../../features/help/pages/HelpPage').then((module) => ({
    default: module.EmployeeHelpPage,
  })),
)
const EmployeeMenuPage = lazy(() =>
  import('../../features/employee/pages/EmployeeMenuPage').then((module) => ({
    default: module.default,
  })),
)

const SetPasswordPage = lazy(() =>
  import('../../features/auth/pages/PasswordPages').then((module) => ({ default: module.SetPasswordPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('../../features/auth/pages/PasswordPages').then((module) => ({ default: module.ForgotPasswordPage })),
)

const lazyPage = (element: ReactNode) => (
  <Suspense fallback={<PageSkeleton />}>{element}</Suspense>
)

const platformRoutes = (path: string) => (
  <Route element={<PlatformLayout />} path={path}>
    <Route element={lazyPage(<PlatformOverviewPage />)} index />
    <Route element={lazyPage(<PlatformOrganizationsPage />)} path="organizations" />
    <Route element={lazyPage(<PlatformOrganizationUsersPage />)} path="organizations/:organizationId/users" />
    <Route element={lazyPage(<PlatformOrganizationSetupPage />)} path="organizations/:organizationId/setup" />
    <Route element={lazyPage(<PlatformFinancePage />)} path="finance" />
    <Route element={lazyPage(<PlatformFinanceOrganizationPage />)} path="finance/organizations/:organizationId" />
    <Route element={lazyPage(<PlatformMailPage />)} path="mail" />
    <Route element={lazyPage(<PlatformSettingsPage />)} path="settings" />
  </Route>
)

const organizationRoutes = (rootPath: string) => (
  <>
    <Route element={<OrganizationSlugRoute />}>
      <Route element={<OrganizationSlugHomeRedirect />} path={rootPath || '/'} />
      <Route element={<RoleRoute allowedRoles={[USER_ROLES.platformOwner, USER_ROLES.organizationAdmin]} />}>
        <Route element={<AdminLayout />} path={`${rootPath}/admin`}>
          <Route element={lazyPage(<AdminDashboardPage />)} index />
          <Route element={lazyPage(<AdminDashboardPage />)} path="dashboard" />
          <Route element={lazyPage(<AdminLiveMonitorPage />)} path="live" />
          <Route element={lazyPage(<AdminEmployeesPage />)} path="employees" />
          {/* The old catalog hub page was removed; its sections are in the menu. */}
          <Route element={<Navigate replace to="../categories" />} path="catalog" />
          <Route element={lazyPage(<AdminCategoriesPage />)} path="categories" />
          <Route element={lazyPage(<AdminPlacesPage />)} path="places" />
          <Route element={lazyPage(<AdminProductsPage />)} path="products" />
          <Route element={lazyPage(<AdminServicesPage />)} path="services" />
          <Route element={lazyPage(<AdminInventoryPage />)} path="inventory" />
          <Route element={lazyPage(<AdminInventoryDocumentsPage />)} path="inventory/documents" />
          <Route element={lazyPage(<AdminInventoryProductPage />)} path="inventory/products/:productId" />
          <Route element={lazyPage(<AdminCombosPage />)} path="combos" />
          <Route element={lazyPage(<AdminPromotionsPage />)} path="promotions" />
          <Route element={lazyPage(<AdminOnlineMenuPage />)} path="online-menu" />
          <Route element={lazyPage(<AdminOrdersPage />)} path="orders" />
          <Route element={lazyPage(<AdminOrderDetailPage />)} path="orders/:orderId" />
          <Route element={lazyPage(<AdminDebtsPage />)} path="debts" />
          <Route element={lazyPage(<AdminActivityPage />)} path="activity" />
          <Route element={lazyPage(<AdminShiftsPage />)} path="shifts" />
          <Route element={lazyPage(<AdminShiftDetailPage />)} path="shifts/:shiftId" />
          <Route element={lazyPage(<AdminShiftTemplatesPage />)} path="shift-templates" />
          <Route element={lazyPage(<AdminOperationalDaysPage />)} path="operational-days" />
          <Route element={lazyPage(<AdminNotificationSettingsPage />)} path="notification-settings" />
          <Route element={lazyPage(<AdminHelpPage />)} path="help" />
          <Route element={<FinanceAccessGuard />}>
            <Route element={lazyPage(<AdminSalaryPage />)} path="employees/salary" />
            <Route element={lazyPage(<AdminFinancePage />)} path="finance" />
            <Route element={lazyPage(<AdminFinanceIncomePage />)} path="finance/income" />
            <Route element={lazyPage(<AdminFinanceExpensesPage />)} path="finance/expenses" />
            <Route element={lazyPage(<AdminFinanceRecurringPage />)} path="finance/recurring" />
            <Route element={lazyPage(<AdminFinancePurchasesPage />)} path="finance/purchases" />
            <Route element={lazyPage(<AdminFinanceCashFlowPage />)} path="finance/cash-flow" />
            <Route element={lazyPage(<AdminFinanceProfitLossPage />)} path="finance/profit-loss" />
            <Route element={lazyPage(<AdminFinancePeriodsPage />)} path="finance/periods" />
            <Route element={lazyPage(<AdminFinancePeriodDetailPage />)} path="finance/periods/:periodId" />
            <Route element={lazyPage(<AdminFinanceSettingsPage />)} path="finance/settings" />
          </Route>
          <Route element={lazyPage(<AdminSettingsPage />)} path="settings" />
        </Route>
      </Route>
      <Route element={<RoleRoute allowedRoles={[USER_ROLES.platformOwner, USER_ROLES.organizationAdmin, USER_ROLES.employee]} />}>
        <Route element={<EmployeeLayout />} path={`${rootPath}/employee`}>
          <Route element={lazyPage(<EmployeeWorkspacePage />)} index />
          <Route element={lazyPage(<EmployeeWorkspacePage />)} path="workspace" />
          <Route element={lazyPage(<EmployeeShiftPage />)} path="shift" />
          <Route element={lazyPage(<EmployeeMenuPage />)} path="menu" />
          <Route element={lazyPage(<EmployeeHelpPage />)} path="help" />
        </Route>
      </Route>
    </Route>
  </>
)

const publicRoutes = (
  <>
    <Route element={<LoginPage />} path="/login" />
    <Route element={lazyPage(<SetPasswordPage />)} path="/auth/set-password" />
    <Route element={lazyPage(<ForgotPasswordPage />)} path="/auth/forgot-password" />
    <Route element={<AccessNotConfiguredPage />} path="/access-not-configured" />
    <Route element={<AccessDeniedRoute />} path="/access-denied" />
  </>
)

export function AppRouter() {
  const host = getCurrentAppHost()

  return (
    <BrowserRouter>
      {/* Inside the router: the authenticator screen uses router-aware components. */}
      <MfaGate>
      <Routes>
        {host.mode === 'platform-admin' ? (
          <>
            {publicRoutes}
            <Route element={<CanonicalHostRedirect area="platform" />} path="/platform/*" />
            <Route element={<ProtectedRoute />}>
              <Route element={<PlatformAdminRoute />}>{platformRoutes('/')}</Route>
              {/* Клубы — внутри админки платформы, в той же сессии: без нового входа. */}
              <Route element={<RoleRoute allowedRoles={[USER_ROLES.platformOwner]} />}>
                {organizationRoutes('/o/:organizationSlug')}
                <Route element={<LegacyOrganizationRedirect area="admin" />} path="/admin/*" />
                <Route element={<LegacyOrganizationRedirect area="employee" />} path="/employee/*" />
              </Route>
            </Route>
          </>
        ) : null}

        {host.mode === 'tenant' ? (
          <Route element={<TenantHostBoundary />}>
            {publicRoutes}
            <Route element={<CanonicalHostRedirect area="admin" />} path="/:organizationSlug/admin/*" />
            <Route element={<CanonicalHostRedirect area="employee" />} path="/:organizationSlug/employee/*" />
            <Route element={<CanonicalHostRedirect area="admin" />} path="/:organizationSlug" />
            <Route element={<ProtectedRoute />}>{organizationRoutes('')}</Route>
          </Route>
        ) : null}

        {host.mode === 'legacy' ? (
          <>
            {publicRoutes}
            <Route element={<RootRedirect />} path="/" />
            <Route element={<ProtectedRoute />}>
              <Route element={<RoleRoute allowedRoles={[USER_ROLES.platformOwner]} />}>
                {platformRoutes('/platform')}
              </Route>
              <Route element={<RoleRoute allowedRoles={[USER_ROLES.organizationAdmin]} />}>
                <Route element={<LegacyOrganizationRedirect area="admin" />} path="/admin/*" />
              </Route>
              <Route element={<RoleRoute allowedRoles={[USER_ROLES.organizationAdmin, USER_ROLES.employee]} />}>
                <Route element={<LegacyOrganizationRedirect area="employee" />} path="/employee/*" />
              </Route>
              {organizationRoutes('/:organizationSlug')}
            </Route>
          </>
        ) : null}

        <Route element={<NotFoundPage />} path="*" />
      </Routes>
      </MfaGate>
    </BrowserRouter>
  )
}
