import {
  Activity,
  BadgePercent,
  BriefcaseBusiness,
  Building2,
  CircleHelp,
  Clock3,
  Eye,
  Landmark,
  Gift,
  HandCoins,
  LayoutDashboard,
  Mail,
  MapPin,
  Package,
  QrCode,
  ReceiptText,
  Settings,
  Shapes,
  Tags,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  label: string
  path: string
  icon: LucideIcon
  end?: boolean
  mobile?: boolean
  mobileOrder?: number
}

export const platformNavItems: NavItem[] = [
  {
    label: 'Обзор',
    path: '/platform',
    icon: LayoutDashboard,
    end: true,
  },
  {
    label: 'Организации',
    path: '/platform/organizations',
    icon: Building2,
  },
  {
    label: 'Финансы',
    path: '/platform/finance',
    icon: Landmark,
  },
  {
    label: 'platformMail.nav',
    path: '/platform/mail',
    icon: Mail,
  },
  {
    label: 'Настройки',
    path: '/platform/settings',
    icon: Settings,
  },
]

export const adminNavItems: NavItem[] = [
  {
    label: 'Обзор',
    path: '/admin',
    icon: LayoutDashboard,
    end: true,
    mobileOrder: 0,
  },
  {
    label: 'onlineMenu.nav',
    path: '/admin/online-menu',
    icon: QrCode,
    mobile: false,
  },
  {
    label: 'Сотрудники',
    path: '/admin/employees',
    icon: Users,
    mobile: false,
  },
  {
    label: 'Категории',
    path: '/admin/categories',
    icon: Shapes,
    mobile: false,
  },
  {
    label: 'Места',
    path: '/admin/places',
    icon: MapPin,
    mobile: false,
  },
  {
    label: 'Товары',
    path: '/admin/products',
    icon: Package,
    mobile: false,
  },
  {
    label: 'Услуги',
    path: '/admin/services',
    icon: Tags,
    mobile: false,
  },
  {
    label: 'Склад',
    path: '/admin/inventory',
    icon: Warehouse,
    mobile: false,
  },
  {
    label: 'Комбо',
    path: '/admin/combos',
    icon: Gift,
    mobile: false,
  },
  {
    label: 'promotions.nav',
    path: '/admin/promotions',
    icon: BadgePercent,
    mobile: false,
  },
  {
    label: 'Заказы',
    path: '/admin/orders',
    icon: ReceiptText,
    mobileOrder: 2,
  },
  {
    label: 'Долги',
    path: '/admin/debts',
    icon: HandCoins,
    mobile: false,
  },
  {
    label: 'Финансы',
    path: '/admin/finance',
    icon: Landmark,
    mobileOrder: 4,
  },
  {
    label: 'Журнал',
    path: '/admin/activity',
    icon: Activity,
    mobile: false,
  },
  {
    label: 'Смены',
    path: '/admin/shifts',
    icon: Clock3,
    mobileOrder: 3,
  },
  {
    label: 'Настройки',
    path: '/admin/settings',
    icon: Settings,
    mobileOrder: 5,
  },
  {
    label: 'Справка',
    path: '/admin/help',
    icon: CircleHelp,
    mobile: false,
  },
]

export const employeeNavItems: NavItem[] = [
  {
    label: 'Рабочая панель',
    path: '/employee',
    icon: BriefcaseBusiness,
    end: true,
  },
  {
    label: 'Смена',
    path: '/employee/shift',
    icon: Clock3,
  },
  {
    label: 'Меню',
    path: '/employee/menu',
    icon: Package,
  },
]

// Help for employees opens from the user menu at the bottom, not from the sidebar.
export const employeeHelpPath = '/employee/help'

export const pageTitles = [
  ...platformNavItems,
  { label: 'Обзор организации', path: '/admin/dashboard', icon: LayoutDashboard },
  ...adminNavItems,
  { label: 'Мониторинг мест', path: '/admin/live', icon: Eye },
  { label: 'Категории', path: '/admin/categories', icon: Tags },
  { label: 'Документы склада', path: '/admin/inventory/documents', icon: Warehouse },
  { label: 'История товара', path: '/admin/inventory/products', icon: Package },
  { label: 'Заказ', path: '/admin/orders', icon: ReceiptText },
  { label: 'Шаблоны смен', path: '/admin/shift-templates', icon: Clock3 },
  { label: 'Операционные дни', path: '/admin/operational-days', icon: Clock3 },
  { label: 'Уведомления', path: '/admin/notification-settings', icon: Settings },
  { label: 'Журнал действий', path: '/admin/activity', icon: Activity },
  { label: 'Доходы', path: '/admin/finance/income', icon: Landmark },
  { label: 'Расходы', path: '/admin/finance/expenses', icon: Landmark },
  { label: 'Регулярные расходы', path: '/admin/finance/recurring', icon: Landmark },
  { label: 'Cash flow', path: '/admin/finance/cash-flow', icon: Landmark },
  { label: 'P&L', path: '/admin/finance/profit-loss', icon: Landmark },
  { label: 'Финансовые периоды', path: '/admin/finance/periods', icon: Landmark },
  { label: 'Настройки финансов', path: '/admin/finance/settings', icon: Landmark },
  { label: 'Финансы платформы', path: '/platform/finance', icon: Landmark },
  { label: 'Финансы организации', path: '/platform/finance/organizations', icon: Landmark },
  { label: 'Setup организации', path: '/platform/organizations', icon: Building2 },
  { label: 'Финансовый период', path: '/platform/finance/periods', icon: Landmark },
  { label: 'Рабочая панель', path: '/employee/workspace', icon: BriefcaseBusiness },
  ...employeeNavItems,
  { label: 'Справка', path: employeeHelpPath, icon: CircleHelp },
]
