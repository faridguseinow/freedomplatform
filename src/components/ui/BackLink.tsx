import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useI18n } from '../../lib/i18n/I18nContext'
import { getTenantRoutePath } from '../../lib/routing/appHost'
import { cn } from '../../lib/utils/cn'

type BackLinkProps = {
  /** Admin path without the organization prefix, e.g. "/admin/finance". */
  to: string
  /** Show only on phones/tablets, where there is no sidebar to go back with. */
  mobileOnly?: boolean
  className?: string
}

/** Square "back" button placed to the left of a page title. */
export function BackLink({ className, mobileOnly = false, to }: BackLinkProps) {
  const { currentOrganization } = useAuth()
  const { t } = useI18n()
  const label = t('ui.nazad_f6dab07')

  return (
    <Link
      aria-label={label}
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:size-10',
        mobileOnly && 'md:hidden',
        className,
      )}
      title={label}
      to={getTenantRoutePath(to, currentOrganization?.slug)}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
    </Link>
  )
}
