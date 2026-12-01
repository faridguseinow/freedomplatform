import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Image as ImageIcon,
  Inbox,
  Mail,
  MailOpen,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react'
import { type ReactNode, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Modal, ModalCloseButton } from '../../../components/ui/Modal'
import { Skeleton, SkeletonList } from '../../../components/ui/Skeleton'
import { formatNumericDateTime } from '../../../lib/i18n/dateTime'
import { useI18n } from '../../../lib/i18n/I18nContext'
import type {
  PlatformEmailDirection,
  PlatformEmailKind,
  PlatformEmailListRow,
  PlatformEmailRow,
  PlatformEmailStatus,
} from '../../../lib/supabase/database.types'
import { cn } from '../../../lib/utils/cn'
import {
  useMarkPlatformEmailRead,
  usePlatformEmail,
  usePlatformEmailCounts,
  usePlatformEmails,
} from './platformMailApi'

type Filter = 'all' | PlatformEmailDirection

const MAILBOXES = [
  { address: 'info@freedomplatform.cc', roleKey: 'platformMail.mailboxInfo' },
  { address: 'support@freedomplatform.cc', roleKey: 'platformMail.mailboxSupport' },
  { address: 'no-reply@freedomplatform.cc', roleKey: 'platformMail.mailboxNoReply' },
] as const

const kindKeys: Record<PlatformEmailKind, string> = {
  invite: 'platformMail.kindInvite',
  recovery: 'platformMail.kindRecovery',
  confirmation: 'platformMail.kindConfirmation',
  email_change: 'platformMail.kindEmailChange',
  magic_link: 'platformMail.kindMagicLink',
  reauthentication: 'platformMail.kindReauthentication',
  message: 'platformMail.kindMessage',
  other: 'platformMail.kindOther',
}

const statusKeys: Record<PlatformEmailStatus, string> = {
  requested: 'platformMail.statusRequested',
  received: 'platformMail.statusReceived',
  sent: 'platformMail.statusSent',
  delivered: 'platformMail.statusDelivered',
  delivery_delayed: 'platformMail.statusDelayed',
  opened: 'platformMail.statusOpened',
  clicked: 'platformMail.statusClicked',
  bounced: 'platformMail.statusBounced',
  complained: 'platformMail.statusComplained',
  failed: 'platformMail.statusFailed',
}

const statusTone: Record<PlatformEmailStatus, string> = {
  requested: 'border-slate-200 bg-slate-50 text-slate-600',
  received: 'border-sky-200 bg-sky-50 text-sky-800',
  sent: 'border-slate-200 bg-slate-50 text-slate-700',
  delivered: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  delivery_delayed: 'border-amber-200 bg-amber-50 text-amber-800',
  opened: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  clicked: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  bounced: 'border-red-200 bg-red-50 text-red-700',
  complained: 'border-red-200 bg-red-50 text-red-700',
  failed: 'border-red-200 bg-red-50 text-red-700',
}

const eventKeys: Record<string, string> = {
  'invite.requested': 'platformMail.eventRequested',
  'email.received': 'platformMail.statusReceived',
  'email.sent': 'platformMail.statusSent',
  'email.delivered': 'platformMail.statusDelivered',
  'email.delivery_delayed': 'platformMail.statusDelayed',
  'email.opened': 'platformMail.statusOpened',
  'email.clicked': 'platformMail.statusClicked',
  'email.bounced': 'platformMail.statusBounced',
  'email.complained': 'platformMail.statusComplained',
  'email.failed': 'platformMail.statusFailed',
}

const isUnread = (email: Pick<PlatformEmailListRow, 'direction' | 'read_at'>) =>
  email.direction === 'inbound' && !email.read_at

function StatusBadge({ status }: { status: PlatformEmailStatus }) {
  const { t } = useI18n()
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        statusTone[status],
      )}
    >
      {t(statusKeys[status])}
    </span>
  )
}

/** Кто инициировал письмо — по-человечески. */
function useRequesterLabel() {
  const { t } = useI18n()
  return (email: PlatformEmailListRow) => {
    if (email.direction === 'inbound') return null
    if (email.kind === 'invite') {
      const who = email.requested_by_name || email.requested_by_email
      return who ? t('platformMail.invitedBy', { name: who }) : null
    }
    if (email.kind === 'message') return t('platformMail.sentByYou')
    if (email.kind !== 'other') return t('platformMail.requestedBySelf')
    return null
  }
}

export function PlatformMailPage() {
  const { t } = useI18n()
  const [filter, setFilter] = useState<Filter>('all')
  const [searchInput, setSearchInput] = useState('')
  const search = useDeferredValue(searchInput.trim())
  const [openId, setOpenId] = useState<string | null>(null)

  const countsQuery = usePlatformEmailCounts()
  const emailsQuery = usePlatformEmails(filter === 'all' ? null : filter, search)
  const emails = useMemo(() => emailsQuery.data?.pages.flat() ?? [], [emailsQuery.data])
  const counts = countsQuery.data

  const filters: Array<{ value: Filter; label: string; badge?: number }> = [
    { value: 'all', label: t('platformMail.filterAll') },
    { value: 'inbound', label: t('platformMail.filterInbound'), badge: counts?.inboundUnread ?? 0 },
    { value: 'outbound', label: t('platformMail.filterOutbound') },
  ]

  const stats = [
    { label: t('platformMail.statUnread'), value: counts?.inboundUnread, icon: Mail, tone: 'text-sky-700 bg-sky-50' },
    { label: t('platformMail.statInbound'), value: counts?.inboundTotal, icon: Inbox, tone: 'text-slate-700 bg-slate-100' },
    { label: t('platformMail.statOutbound'), value: counts?.outboundTotal, icon: Send, tone: 'text-emerald-700 bg-emerald-50' },
    {
      label: t('platformMail.statProblems'),
      value: counts?.outboundProblems,
      icon: AlertTriangle,
      tone: counts?.outboundProblems ? 'text-red-700 bg-red-50' : 'text-slate-500 bg-slate-100',
    },
  ]

  return (
    <section className="grid content-start gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold tracking-normal text-slate-950 sm:text-3xl">{t('platformMail.title')}</h2>
          <p className="max-w-3xl text-sm leading-6 text-slate-600">{t('platformMail.description')}</p>
        </div>
        <Button
          className="w-fit"
          disabled={emailsQuery.isFetching}
          onClick={() => {
            void emailsQuery.refetch()
            void countsQuery.refetch()
          }}
          variant="secondary"
        >
          <RefreshCw aria-hidden="true" className={cn('size-4', emailsQuery.isFetching && 'animate-spin')} />
          {t('platformMail.refresh')}
        </Button>
      </header>

      <div className="grid gap-2 sm:grid-cols-3">
        {MAILBOXES.map((mailbox) => (
          <a
            className="grid min-w-0 gap-0.5 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition-colors hover:border-emerald-300"
            href={`mailto:${mailbox.address}`}
            key={mailbox.address}
          >
            <span className="truncate text-sm font-semibold text-slate-950">{mailbox.address}</span>
            <span className="text-xs leading-5 text-slate-500">{t(mailbox.roleKey)}</span>
          </a>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm" key={stat.label}>
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', stat.tone)}>
              <stat.icon aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              {countsQuery.isPending ? (
                <Skeleton className="h-6 w-10" />
              ) : (
                <p className="text-xl font-semibold leading-6 text-slate-950">{stat.value ?? 0}</p>
              )}
              <p className="truncate text-xs text-slate-500">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex w-full gap-1 rounded-lg bg-slate-100 p-1 md:w-auto" role="tablist">
          {filters.map((item) => (
            <button
              aria-selected={filter === item.value}
              className={cn(
                'inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors md:flex-none',
                filter === item.value ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
              key={item.value}
              onClick={() => setFilter(item.value)}
              role="tab"
              type="button"
            >
              {item.label}
              {item.badge ? (
                <span className="rounded-full bg-sky-600 px-1.5 text-[11px] font-semibold leading-5 text-white">{item.badge}</span>
              ) : null}
            </button>
          ))}
        </div>
        <label className="relative block w-full md:w-80">
          <span className="sr-only">{t('platformMail.search')}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            className="min-h-10 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={t('platformMail.search')}
            type="search"
            value={searchInput}
          />
        </label>
      </div>

      {emailsQuery.isError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{emailsQuery.error.message}</p>
      ) : null}

      {emailsQuery.isPending ? (
        <SkeletonList rows={6} />
      ) : emails.length ? (
        <ul className="grid gap-2">
          {emails.map((email) => (
            <EmailListItem email={email} key={email.id} onOpen={() => setOpenId(email.id)} />
          ))}
        </ul>
      ) : (
        <EmptyState searching={Boolean(search)} />
      )}

      {emailsQuery.hasNextPage ? (
        <Button
          className="mx-auto"
          disabled={emailsQuery.isFetchingNextPage}
          onClick={() => void emailsQuery.fetchNextPage()}
          variant="secondary"
        >
          {t('platformMail.loadMore')}
        </Button>
      ) : null}

      {openId ? (
        <EmailDetail
          id={openId}
          listRow={emails.find((item) => item.id === openId) ?? null}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </section>
  )
}

function EmailListItem({ email, onOpen }: { email: PlatformEmailListRow; onOpen: () => void }) {
  const { t } = useI18n()
  const requester = useRequesterLabel()(email)
  const inbound = email.direction === 'inbound'
  const unread = isUnread(email)
  const counterpart = inbound
    ? email.from_name || email.from_address || '—'
    : email.recipient_name
      ? `${email.recipient_name} · ${email.to_addresses[0] ?? ''}`
      : email.to_addresses.join(', ') || '—'
  const DirectionIcon = inbound ? ArrowDownLeft : ArrowUpRight

  return (
    <li>
      <button
        className={cn(
          'grid w-full gap-1.5 rounded-xl border bg-white p-3 text-left shadow-sm transition-colors hover:border-emerald-300 sm:p-4',
          unread ? 'border-sky-200' : 'border-slate-200',
        )}
        onClick={onOpen}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full',
              inbound ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700',
            )}
            title={inbound ? t('platformMail.filterInbound') : t('platformMail.filterOutbound')}
          >
            <DirectionIcon aria-hidden="true" className="size-4" />
          </span>
          <span className={cn('min-w-0 flex-1 truncate text-sm text-slate-950', unread ? 'font-semibold' : 'font-medium')}>
            {counterpart}
          </span>
          {unread ? <span aria-label={t('platformMail.unread')} className="size-2 shrink-0 rounded-full bg-sky-600" /> : null}
          <time className="shrink-0 text-xs text-slate-500" dateTime={email.created_at}>
            {formatNumericDateTime(email.created_at)}
          </time>
        </span>
        <span className="flex min-w-0 items-center gap-2 pl-9">
          <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold text-slate-950' : 'text-slate-800')}>
            {email.subject || t('platformMail.noSubject')}
          </span>
          {email.has_attachments ? <Paperclip aria-hidden="true" className="size-4 shrink-0 text-slate-400" /> : null}
        </span>
        {inbound && email.snippet ? (
          <span className="line-clamp-1 pl-9 text-sm text-slate-500">{email.snippet}</span>
        ) : null}
        <span className="flex flex-wrap items-center gap-1.5 pl-9 text-xs text-slate-500">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{t(kindKeys[email.kind])}</span>
          <StatusBadge status={email.status} />
          {inbound && email.to_addresses[0] ? <span>→ {email.to_addresses[0]}</span> : null}
          {email.organization_name ? <span className="truncate">· {email.organization_name}</span> : null}
          {requester ? <span className="truncate">· {requester}</span> : null}
        </span>
      </button>
    </li>
  )
}

function EmptyState({ searching }: { searching: boolean }) {
  const { t } = useI18n()
  return (
    <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
      <MailOpen aria-hidden="true" className="size-8 text-slate-300" />
      <p className="font-medium text-slate-800">{searching ? t('platformMail.noResults') : t('platformMail.emptyTitle')}</p>
      {searching ? null : <p className="max-w-md text-sm leading-6 text-slate-500">{t('platformMail.emptyText')}</p>}
    </div>
  )
}

function MetaRow({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === '') return null
  return (
    <div className="grid gap-0.5 sm:grid-cols-[140px_1fr] sm:gap-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500 sm:text-sm sm:normal-case sm:tracking-normal">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm text-slate-900">{value}</dd>
    </div>
  )
}

const formatBytes = (size: number | null) => {
  if (!size) return ''
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function buildPreviewDocument(html: string, allowImages: boolean) {
  // Без скриптов (sandbox) и, пока не разрешено, без внешних картинок — трекеры не узнают об открытии.
  const csp = allowImages
    ? "default-src 'none'; img-src * data: cid:; style-src 'unsafe-inline' *; font-src *"
    : "default-src 'none'; img-src data: cid:; style-src 'unsafe-inline'"
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.5;color:#0f172a;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`
}

function EmailDetail({
  id,
  listRow,
  onClose,
}: {
  id: string
  listRow: PlatformEmailListRow | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const emailQuery = usePlatformEmail(id)
  const markRead = useMarkPlatformEmailRead()
  const [allowImages, setAllowImages] = useState(false)
  const requester = useRequesterLabel()
  const email = emailQuery.data

  const shouldMarkRead = Boolean(email && email.direction === 'inbound' && !email.read_at)
  const { mutate: markReadMutate } = markRead
  useEffect(() => {
    if (shouldMarkRead) markReadMutate({ id, read: true })
  }, [id, markReadMutate, shouldMarkRead])

  return (
    <Modal ariaLabel={listRow?.subject ?? t('platformMail.title')} onClose={onClose}>
      <section className="flex h-full w-full flex-col bg-white md:h-auto md:max-h-[min(860px,92svh)] md:max-w-3xl md:rounded-2xl md:shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-100 px-4 pb-3 pt-[max(env(safe-area-inset-top),1rem)] sm:px-6 md:pt-5">
          <div className="grid min-w-0 flex-1 gap-1.5">
            <h3 className="break-words text-lg font-semibold leading-6 text-slate-950">
              {email?.subject || listRow?.subject || t('platformMail.noSubject')}
            </h3>
            {email ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{t(kindKeys[email.kind])}</span>
                <StatusBadge status={email.status} />
              </div>
            ) : null}
          </div>
          <ModalCloseButton
            aria-label={t('platformMail.close')}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <X aria-hidden="true" className="size-5" />
          </ModalCloseButton>
        </header>

        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-4 py-4 pb-[max(env(safe-area-inset-bottom),1rem)] sm:px-6" data-no-pull-refresh>
          {emailQuery.isPending ? (
            <SkeletonList rows={4} />
          ) : !email ? (
            <p className="text-sm text-slate-500">{t('platformMail.notFound')}</p>
          ) : (
            <>
              <dl className="grid gap-2.5">
                <MetaRow
                  label={t('platformMail.from')}
                  value={email.from_name ? `${email.from_name} <${email.from_address ?? ''}>` : email.from_address}
                />
                <MetaRow label={t('platformMail.to')} value={email.to_addresses.join(', ')} />
                <MetaRow label={t('platformMail.cc')} value={email.cc_addresses.join(', ')} />
                <MetaRow label={t('platformMail.replyTo')} value={email.reply_to} />
                {listRow ? <MetaRow label={t('platformMail.requestedBy')} value={requester(listRow)} /> : null}
                <MetaRow label={t('platformMail.recipient')} value={listRow?.recipient_name} />
                <MetaRow label={t('platformMail.organization')} value={listRow?.organization_name} />
                <MetaRow label={t('platformMail.createdAt')} value={formatNumericDateTime(email.created_at)} />
              </dl>

              {email.error ? (
                <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 break-words">{email.error}</span>
                </p>
              ) : null}

              <EmailTimeline email={email} />

              {email.attachments.length ? (
                <div className="grid gap-2">
                  <p className="text-sm font-semibold text-slate-950">{t('platformMail.attachments')}</p>
                  <ul className="flex flex-wrap gap-2">
                    {email.attachments.map((attachment, index) => (
                      <li
                        className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-700"
                        key={`${attachment.filename ?? 'file'}-${index}`}
                      >
                        <Paperclip aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
                        <span className="truncate">{attachment.filename || t('platformMail.attachment')}</span>
                        <span className="shrink-0 text-xs text-slate-400">{formatBytes(attachment.size)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500">{t('platformMail.attachmentsInGmail')}</p>
                </div>
              ) : null}

              <EmailBody allowImages={allowImages} email={email} onAllowImages={() => setAllowImages(true)} />
            </>
          )}
        </div>
      </section>
    </Modal>
  )
}

function EmailTimeline({ email }: { email: PlatformEmailRow }) {
  const { t } = useI18n()
  if (!email.events.length) return null
  return (
    <div className="grid gap-2">
      <p className="text-sm font-semibold text-slate-950">{t('platformMail.history')}</p>
      <ol className="grid gap-1.5 border-l border-slate-200 pl-4">
        {email.events.map((event, index) => (
          <li className="relative text-sm text-slate-700" key={`${event.type}-${event.at}-${index}`}>
            <span aria-hidden="true" className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-slate-300" />
            <span className="font-medium">{eventKeys[event.type] ? t(eventKeys[event.type] ?? '') : event.type}</span>
            <span className="text-slate-500"> · {formatNumericDateTime(event.at)}</span>
            {event.error ? <span className="block break-words text-xs text-red-700">{event.error}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

function EmailBody({
  allowImages,
  email,
  onAllowImages,
}: {
  allowImages: boolean
  email: PlatformEmailRow
  onAllowImages: () => void
}) {
  const { t } = useI18n()

  if (email.direction === 'outbound') {
    return <p className="rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-600">{t('platformMail.outboundBodyHint')}</p>
  }

  if (email.html_body) {
    return (
      <div className="grid gap-2">
        {allowImages ? null : (
          <button
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 transition-colors hover:bg-slate-50"
            onClick={onAllowImages}
            type="button"
          >
            <ImageIcon aria-hidden="true" className="size-4" />
            {t('platformMail.showImages')}
          </button>
        )}
        <iframe
          className="h-[60svh] w-full rounded-lg border border-slate-200 bg-white"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={buildPreviewDocument(email.html_body, allowImages)}
          title={email.subject ?? t('platformMail.title')}
        />
      </div>
    )
  }

  return (
    <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-4 font-sans text-sm leading-6 text-slate-800">
      {email.text_body || t('platformMail.emptyBody')}
    </pre>
  )
}
