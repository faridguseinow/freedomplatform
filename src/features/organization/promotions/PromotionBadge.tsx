import { BadgePercent } from 'lucide-react'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { cn } from '../../../lib/utils/cn'
import { formatAzn } from '../../employee/workspace/sessionTiming'
import type { PromotionRule } from '../../employee/workspace/billing'

/** Короткая пометка «Акция −50%» / «Акция 2 ₼/ч». */
export function PromotionBadge({ className, promotion }: { className?: string; promotion: PromotionRule }) {
  const { t } = useI18n()
  const label =
    promotion.discount_type === 'percent'
      ? t('promotions.badgePercent', { value: promotion.discount_value })
      : t('promotions.badgeRate', { price: formatAzn(promotion.discount_value) })
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1 rounded bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-semibold leading-3 text-fuchsia-800 sm:text-[11px]',
        className,
      )}
    >
      <BadgePercent aria-hidden="true" className="size-3" />
      {label}
    </span>
  )
}
