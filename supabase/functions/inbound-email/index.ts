import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.56.0'
import PostalMime from 'npm:postal-mime@4.2.0'

/**
 * Входящие письма на info@ и support@ → журнал «Почта» владельца платформы.
 * Вызывается Cloudflare Email Worker'ом (cloudflare/inbound-email-worker.js): он передаёт исходное
 * письмо (message/rfc822) и сам пересылает копию в Gmail. Доступ — по общему секрету INBOUND_EMAIL_SECRET.
 */

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const inboundSecret = Deno.env.get('INBOUND_EMAIL_SECRET')

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
}

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const MAX_RAW_BYTES = 10 * 1024 * 1024
const MAX_BODY_CHARS = 400_000

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return diff === 0
}

type MimeAddress = { name?: string; address?: string; group?: MimeAddress[] }

const flattenAddresses = (list: MimeAddress[] | undefined): string[] =>
  (list ?? []).flatMap((item) =>
    item.group ? flattenAddresses(item.group) : item.address ? [item.address.trim().toLowerCase()] : [],
  )

const clip = (value: string | undefined | null) => (value ? value.slice(0, MAX_BODY_CHARS) : null)

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  const providedSecret = request.headers.get('x-inbound-secret') ?? ''
  if (!inboundSecret || !safeEqual(providedSecret, inboundSecret)) {
    return json({ error: 'Forbidden.' }, 403)
  }

  const raw = new Uint8Array(await request.arrayBuffer())
  if (!raw.byteLength) return json({ error: 'Empty message.' }, 400)
  if (raw.byteLength > MAX_RAW_BYTES) return json({ error: 'Message is too large.' }, 413)

  const envelopeFrom = (request.headers.get('x-envelope-from') ?? '').trim().toLowerCase()
  const envelopeTo = (request.headers.get('x-envelope-to') ?? '').trim().toLowerCase()

  let parsed: Awaited<ReturnType<typeof PostalMime.parse>>
  try {
    parsed = await PostalMime.parse(raw)
  } catch (error) {
    return json({ error: `Could not parse the message: ${String(error)}` }, 422)
  }

  const fromMailbox = (parsed.from as MimeAddress | undefined)?.group?.[0] ?? (parsed.from as MimeAddress | undefined)
  const fromAddress = fromMailbox?.address?.trim().toLowerCase() || envelopeFrom || null
  const to = flattenAddresses(parsed.to as MimeAddress[] | undefined)
  // Адрес, на который письмо реально пришло (info@ или support@), — первым.
  const toAddresses = envelopeTo ? [envelopeTo, ...to.filter((item) => item !== envelopeTo)] : to
  const messageId = parsed.messageId?.trim() || null

  const attachments = (parsed.attachments ?? []).map((attachment) => ({
    filename: attachment.filename ?? null,
    mime_type: attachment.mimeType ?? null,
    size:
      typeof attachment.content === 'string'
        ? attachment.content.length
        : (attachment.content as ArrayBuffer | Uint8Array | undefined)?.byteLength ?? null,
  }))

  const receivedAt = new Date().toISOString()
  const { error } = await supabaseAdmin.from('platform_emails').insert({
    direction: 'inbound',
    kind: 'message',
    status: 'received',
    // Повторная доставка того же письма не создаёт дубль.
    provider_id: messageId ? `inbound:${messageId}` : null,
    message_id: messageId,
    from_address: fromAddress,
    from_name: fromMailbox?.name?.trim() || null,
    to_addresses: toAddresses,
    cc_addresses: flattenAddresses(parsed.cc as MimeAddress[] | undefined),
    reply_to: (parsed.replyTo as MimeAddress[] | undefined)?.[0]?.address?.toLowerCase() ?? null,
    subject: parsed.subject?.trim() || null,
    text_body: clip(parsed.text),
    html_body: clip(parsed.html),
    attachments,
    events: [{ type: 'email.received', at: receivedAt }],
  })

  if (error?.code === '23505') return json({ duplicate: true })
  if (error) return json({ error: error.message }, 500)
  return json({ stored: true })
})
