import { Download, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { useI18n } from '../../../lib/i18n/I18nContext'
import { publicMenuPosterCaption } from '../../../lib/i18n/publicMenuTexts'
import { isSystemLanguage } from '../../../lib/i18n/translations'
import { getPublicMenuProductionUrl } from '../../../lib/routing/appHost'
import { resolveCatalogImageUrl } from '../../catalog/catalogImages'
import { createMenuPoster, createQrSvg, downloadBlob } from './menuPoster'

type MenuQrModalProps = {
  organization: { name: string; slug: string; logo_path: string | null; default_locale: string }
  onClose: () => void
}

export function MenuQrModal({ onClose, organization }: MenuQrModalProps) {
  const { t } = useI18n()
  const [poster, setPoster] = useState<{ blob: Blob; url: string } | null>(null)
  const [hasError, setHasError] = useState(false)
  const { default_locale: locale, logo_path: logoPath, name, slug } = organization
  const menuUrl = getPublicMenuProductionUrl(slug)

  useEffect(() => {
    let isCancelled = false
    let objectUrl: string | null = null
    const prepare = async () => {
      const logoUrl = await resolveCatalogImageUrl(logoPath).catch(() => null)
      const blob = await createMenuPoster({
        caption: publicMenuPosterCaption[isSystemLanguage(locale) ? locale : 'az'],
        logoUrl,
        name,
        url: menuUrl,
      })
      if (isCancelled) return
      objectUrl = URL.createObjectURL(blob)
      setPoster({ blob, url: objectUrl })
    }
    prepare().catch(() => {
      if (!isCancelled) setHasError(true)
    })
    return () => {
      isCancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [locale, logoPath, menuUrl, name])

  return (
    <Modal ariaLabel={t('onlineMenu.qrTitle')} onClose={onClose}>
      <div className="grid h-full w-full max-w-md content-start gap-4 overflow-y-auto bg-white p-5 shadow-xl md:h-auto md:max-h-[calc(100svh-3rem)] md:rounded-lg md:border md:border-slate-200">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-1">
            <h3 className="text-lg font-semibold text-slate-950">{t('onlineMenu.qrTitle')}</h3>
            <p className="text-sm text-slate-600">{t('onlineMenu.qrHint')}</p>
          </div>
          <ModalCloseButton
            aria-label={t('Закрыть')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
          >
            <X aria-hidden="true" className="size-4" />
          </ModalCloseButton>
        </div>

        {hasError ? <p className="text-sm text-red-700">{t('onlineMenu.posterError')}</p> : null}
        {poster ? (
          <img alt={menuUrl} className="mx-auto max-h-[56svh] rounded-md border border-slate-200" src={poster.url} />
        ) : hasError ? null : (
          <div className="skeleton mx-auto aspect-[1240/1748] h-[56svh] max-w-full rounded-md" />
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Button disabled={!poster} onClick={() => poster && downloadBlob(poster.blob, `${slug}-menu-a6.png`)} type="button">
            <Download aria-hidden="true" className="size-4" />
            {t('onlineMenu.downloadPoster')}
          </Button>
          <Button
            onClick={() => downloadBlob(new Blob([createQrSvg(menuUrl)], { type: 'image/svg+xml' }), `${slug}-menu-qr.svg`)}
            type="button"
            variant="secondary"
          >
            {t('onlineMenu.downloadQr')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
