import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.56.0'

/**
 * Вебхук Resend → журнал «Почта» владельца платформы (public.platform_emails).
 * Ловит все письма, ушедшие через Resend: письма Supabase Auth (SMTP) и ответы из Gmail
 * от имени info@/support@. Подпись проверяется секретом RESEND_WEBHOOK_SECRET (формат Svix, whsec_…).
 */

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET')

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
}

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// ---------- Svix signature ----------

const TOLERANCE_SECONDS = 5 * 60

function base64ToBytes(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function bytesToBase64(bytes: ArrayBuffer) {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return diff === 0
}

async function verifySignature(request: Request, body: string) {
  if (!webhookSecret) return false
  const id = request.headers.get('svix-id')
  const timestamp = request.headers.get('svix-timestamp')
  const signatures = request.headers.get('svix-signature')
  if (!id || !timestamp || !signatures) return false

  const sentAt = Number(timestamp)
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > TOLERANCE_SECONDS) return false

  const key = await crypto.subtle.importKey(
    'raw',
    base64ToBytes(webhookSecret.replace(/^whsec_/, '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const expected = bytesToBase64(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)),
  )
  return signatures
    .split(' ')
    .map((part) => part.split(',')[1] ?? '')
    .some((signature) => safeEqual(signature, expected))
}

// ---------- Classification ----------

type Kind = 'invite' | 'recovery' | 'confirmation' | 'email_change' | 'magic_link' | 'reauthentication' | 'message' | 'other'

// Темы писем Supabase Auth на трёх языках (supabase/config.toml → [auth.email.template.*]).
const subjectKinds: Array<[Kind, string[]]> = [
  ['invite', ['Freedom Platform-a dəvət', 'Приглашение в Freedom Platform', 'Invitation to Freedom Platform']],
  ['recovery', ['Şifrənin bərpası', 'Восстановление пароля', 'Reset your password']],
  ['confirmation', ['E-poçtunuzu təsdiqləyin', 'Подтвердите email', 'Confirm your email']],
  ['email_change', ['E-poçtun dəyişdirilməsi', 'Смена email', 'Email change']],
  ['magic_link', ['Giriş keçidi', 'Ссылка для входа', 'Your sign-in link']],
]

const SYSTEM_SENDERS = new Set(['no-reply@freedomplatform.cc', 'noreply@freedomplatform.cc'])

function classify(subject: string, fromAddress: string): Kind {
  const normalized = subject.trim().toLowerCase()
  for (const [kind, subjects] of subjectKinds) {
    if (subjects.some((item) => item.toLowerCase() === normalized)) return kind
  }
  return SYSTEM_SENDERS.has(fromAddress) ? 'other' : 'message'
}

function parseAddress(value: unknown) {
  const raw = typeof value === 'string' ? value.trim() : ''
  const match = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  if (match) return { name: match[1]?.trim() || null, address: (match[2] ?? '').trim().toLowerCase() }
  return { name: null, address: raw.toLowerCase() }
}

const asAddressList = (value: unknown) =>
  (Array.isArray(value) ? value : typeof value === 'string' ? [value] : [])
    .map((item) => parseAddress(item).address)
    .filter(Boolean)

// ---------- Status ----------

type Status =
  | 'requested'
  | 'sent'
  | 'delivered'
  | 'delivery_delayed'
  | 'opened'
  | 'clicked'
  | 'bounced'
  | 'complained'
  | 'failed'

const eventStatus: Record<string, Status> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delivery_delayed',
  'email.opened': 'opened',
  'email.clicked': 'clicked',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
}

// Вебхуки могут прийти не по порядку: статус только «растёт», проблемы важнее всего.
const statusRank: Record<string, number> = {
  requested: 0,
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  opened: 4,
  clicked: 5,
  complained: 8,
  bounced: 9,
  failed: 10,
}

const nextStatus = (current: string, incoming: Status) =>
  (statusRank[incoming] ?? 0) >= (statusRank[current] ?? 0) ? incoming : current

// ---------- Context: who and which club ----------

async function findProfileId(address: string) {
  if (!address) return null
  const { data } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .ilike('email', address.replace(/[\\%_]/g, '\\$&'))
    .limit(1)
    .maybeSingle()
  return (data?.id as string | undefined) ?? null
}

async function findOrganizationId(userId: string | null) {
  if (!userId) return null
  const { data } = await supabaseAdmin
    .from('organization_memberships')
    .select('organization_id')
    .eq('user_id', userId)
    .order('is_active', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.organization_id as string | undefined) ?? null
}

// ---------- Handler ----------

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  const body = await request.text()
  if (!(await verifySignature(request, body))) {
    return json({ error: 'Invalid signature.' }, 401)
  }

  let event: { type?: string; created_at?: string; data?: Record<string, unknown> }
  try {
    event = JSON.parse(body)
  } catch {
    return json({ error: 'Invalid body.' }, 400)
  }

  const type = event.type ?? ''
  const status = eventStatus[type]
  const data = event.data ?? {}
  const providerId = typeof data.email_id === 'string' ? data.email_id : ''
  // Неизвестные события (контакты, домены) нам не нужны — подтверждаем, чтобы Resend не повторял.
  if (!status || !providerId) return json({ ignored: true })

  const from = parseAddress(data.from)
  const to = asAddressList(data.to)
  const subject = typeof data.subject === 'string' ? data.subject : ''
  const occurredAt = typeof event.created_at === 'string' ? event.created_at : new Date().toISOString()
  const bounce = data.bounce as { message?: string } | undefined
  const failure = data.failed as { reason?: string } | undefined
  const errorText = bounce?.message ?? failure?.reason ?? null
  const eventEntry = { type, at: occurredAt, ...(errorText ? { error: errorText } : {}) }

  const applyToExisting = async () => {
    const { data: existing } = await supabaseAdmin
      .from('platform_emails')
      .select('id,status,events')
      .eq('provider_id', providerId)
      .maybeSingle()
    if (!existing) return false
    const events = Array.isArray(existing.events) ? existing.events : []
    await supabaseAdmin
      .from('platform_emails')
      .update({
        status: nextStatus(existing.status as string, status),
        events: [...events, eventEntry],
        ...(errorText ? { error: errorText } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
    return true
  }

  if (await applyToExisting()) return json({ updated: true })

  const kind = classify(subject, from.address)

  // Приглашение уже записано функцией invite-user (кто пригласил, в какой клуб) — дополняем его.
  if (kind === 'invite' && to[0]) {
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString()
    const { data: pending } = await supabaseAdmin
      .from('platform_emails')
      .select('id,events')
      .is('provider_id', null)
      .eq('kind', 'invite')
      .contains('to_addresses', [to[0]])
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (pending) {
      const events = Array.isArray(pending.events) ? pending.events : []
      await supabaseAdmin
        .from('platform_emails')
        .update({
          provider_id: providerId,
          status,
          from_address: from.address || null,
          from_name: from.name,
          subject,
          events: [...events, eventEntry],
          ...(errorText ? { error: errorText } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', pending.id)
      return json({ linked: true })
    }
  }

  // Системные письма: запросил сам получатель (например, «Забыли пароль?»).
  const isAuthEmail = kind !== 'message' && kind !== 'other'
  const recipientId = isAuthEmail ? await findProfileId(to[0] ?? '') : null
  const organizationId = await findOrganizationId(recipientId)

  const { error } = await supabaseAdmin.from('platform_emails').insert({
    direction: 'outbound',
    kind,
    status,
    provider_id: providerId,
    from_address: from.address || null,
    from_name: from.name,
    to_addresses: to,
    cc_addresses: asAddressList(data.cc),
    subject,
    requested_by: kind === 'invite' ? null : recipientId,
    organization_id: organizationId,
    events: [eventEntry],
    error: errorText,
    created_at: typeof data.created_at === 'string' ? data.created_at : occurredAt,
  })

  if (error?.code === '23505') {
    // Два события одного письма пришли одновременно: строку уже создал соседний вызов.
    await applyToExisting()
    return json({ updated: true })
  }
  if (error) return json({ error: error.message }, 500)
  return json({ inserted: true })
})
