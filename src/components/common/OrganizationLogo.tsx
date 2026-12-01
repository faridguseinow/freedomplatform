import { readStoredBrand } from '../../lib/pwa/organizationBrand'
import { cn } from '../../lib/utils/cn'
import { CatalogImage } from './CatalogImage'

type OrganizationLogoProps = {
  organization: { id: string; name: string; logo_path: string | null }
  className?: string
}

/**
 * Логотип клуба. Сначала — сохранённая на устройстве копия (мгновенно, без сети и даже до входа),
 * иначе — из хранилища. Без логотипа — первая буква названия.
 */
export function OrganizationLogo({ className, organization }: OrganizationLogoProps) {
  const stored = readStoredBrand()
  const cachedLogo =
    stored?.splashLogo && stored.key.includes(`:${organization.id}:`) && organization.logo_path
      ? stored.splashLogo
      : null

  if (cachedLogo) {
    return <img alt={organization.name} className={cn('object-cover', className)} src={cachedLogo} />
  }

  if (organization.logo_path) {
    return <CatalogImage alt={organization.name} className={cn(className)} imagePath={organization.logo_path} />
  }

  return (
    <div
      aria-label={organization.name}
      className={cn('grid shrink-0 place-items-center bg-emerald-700 font-semibold text-white', className)}
    >
      {organization.name.slice(0, 1).toUpperCase()}
    </div>
  )
}
