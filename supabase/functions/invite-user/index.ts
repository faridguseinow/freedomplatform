import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.56.0'

/**
 * Invites a person by email (Supabase sends the invitation through the project's SMTP, i.e. Resend).
 * Returns the user id; assigning the role stays in the database RPCs
 * (assign_organization_admin / assign_organization_employee), which keep the business rules.
 *
 * Allowed callers: the platform owner (any organization) or an active admin of `organization_id`.
 * If an account with this email already exists, no email is sent and its id is returned.
 */

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
}

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const isAllowedHostname = (hostname: string) =>
  hostname === 'localhost' ||
  hostname === '127.0.0.1' ||
  hostname.endsWith('.localhost') ||
  hostname === 'freedomplatform.cc' ||
  hostname.endsWith('.freedomplatform.cc') ||
  hostname.endsWith('.vercel.app')

const allowedOrigin = (origin: string | null) => {
  if (!origin) return '*'
  try {
    return isAllowedHostname(new URL(origin).hostname.toLowerCase()) ? origin : 'null'
  } catch {
    return 'null'
  }
}

const corsHeaders = (request: Request) => ({
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': allowedOrigin(request.headers.get('origin')),
  'Content-Type': 'application/json',
  Vary: 'Origin',
})

const json = (request: Request, body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders(request) })

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const locales = new Set(['az', 'ru', 'en'])

// Уровень входа из JWT: 'aal2' — человек подтвердил вход кодом из приложения-аутентификатора.
const readAal = (accessToken: string) => {
  try {
    const [, payload] = accessToken.split('.')
    const normalized = (payload ?? '').replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')))
    return typeof claims.aal === 'string' ? claims.aal : 'aal1'
  } catch {
    return 'aal1'
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(request) })
  }
  if (request.method !== 'POST') {
    return json(request, { error: 'Method not allowed.' }, 405)
  }

  const accessToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!accessToken) {
    return json(request, { error: 'Authentication is required.' }, 401)
  }

  const {
    data: { user: caller },
    error: callerError,
  } = await supabaseAdmin.auth.getUser(accessToken)
  if (callerError || !caller) {
    return json(request, { error: 'Invalid authentication session.' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    payload = await request.json()
  } catch {
    return json(request, { error: 'Invalid request body.' }, 400)
  }

  const organizationId = typeof payload.organization_id === 'string' ? payload.organization_id : ''
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  const fullName = typeof payload.full_name === 'string' ? payload.full_name.trim().slice(0, 80) : ''
  const locale = typeof payload.locale === 'string' && locales.has(payload.locale) ? payload.locale : 'az'
  const redirectTo = typeof payload.redirect_to === 'string' ? payload.redirect_to : ''

  if (!uuidPattern.test(organizationId)) {
    return json(request, { error: 'A valid organization is required.' }, 400)
  }
  if (!emailPattern.test(email) || email.length > 254) {
    return json(request, { error: 'A valid email is required.' }, 400)
  }

  let redirectUrl: URL
  try {
    redirectUrl = new URL(redirectTo)
    if (!isAllowedHostname(redirectUrl.hostname.toLowerCase())) throw new Error('host')
  } catch {
    return json(request, { error: 'The redirect address is not allowed.' }, 400)
  }

  // Who is calling: the platform owner, or an active admin of this organization.
  const [{ data: platformRole }, { data: adminMembership }] = await Promise.all([
    supabaseAdmin
      .from('platform_user_roles')
      .select('role')
      .eq('user_id', caller.id)
      .maybeSingle(),
    supabaseAdmin
      .from('organization_memberships')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('user_id', caller.id)
      .eq('role', 'organization_admin')
      .eq('is_active', true)
      .maybeSingle(),
  ])

  if (platformRole?.role !== 'platform_owner' && !adminMembership) {
    return json(request, { error: 'You cannot invite users to this organization.' }, 403)
  }

  const { data: organization } = await supabaseAdmin
    .from('organizations')
    .select('id,name,slug,status,mfa_required')
    .eq('id', organizationId)
    .maybeSingle()
  if (!organization || organization.status === 'archived') {
    return json(request, { error: 'Organization does not exist or is archived.' }, 404)
  }

  // Владелец платформы — всегда, админ клуба — если клуб требует аутентификатор:
  // приглашать можно только после входа с кодом из приложения (aal2).
  const needsAuthenticator = platformRole?.role === 'platform_owner' || organization.mfa_required === true
  if (needsAuthenticator && readAal(accessToken) !== 'aal2') {
    return json(request, { error: 'Sign in with your authenticator app first.' }, 403)
  }
  // The public demo must never send real emails.
  if (organization.slug === 'demo') {
    return json(request, { error: 'Invitations are disabled in the demo.' }, 403)
  }

  // An existing account is simply returned; the caller assigns the role.
  const { data: existing } = await supabaseAdmin
    .from('profiles')
    .select('id,is_active')
    // Case-insensitive exact match: "_" and "%" in an address are not wildcards.
    .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
    .maybeSingle()
  if (existing) {
    if (!existing.is_active) {
      return json(request, { error: 'This account is deactivated.' }, 409)
    }
    return json(request, { invited: false, user_id: existing.id })
  }

  // Журнал «Почта» владельца платформы: кто пригласил и в какой клуб. Статус доставки
  // допишет вебхук Resend (resend-webhook), когда письмо уйдёт.
  const { data: mailLog } = await supabaseAdmin
    .from('platform_emails')
    .insert({
      direction: 'outbound',
      kind: 'invite',
      status: 'requested',
      from_address: 'no-reply@freedomplatform.cc',
      from_name: 'Freedom Platform',
      to_addresses: [email],
      requested_by: caller.id,
      organization_id: organization.id,
      events: [{ type: 'invite.requested', at: new Date().toISOString() }],
    })
    .select('id')
    .maybeSingle()

  const { data: invited, error: inviteError } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
    data: {
      full_name: fullName || null,
      locale,
      organization_name: organization.name,
    },
    redirectTo: redirectUrl.toString(),
  })

  if (inviteError || !invited.user) {
    if (mailLog) {
      await supabaseAdmin
        .from('platform_emails')
        .update({
          status: 'failed',
          error: inviteError?.message ?? 'Could not send the invitation.',
          updated_at: new Date().toISOString(),
        })
        .eq('id', mailLog.id)
    }
    return json(request, { error: inviteError?.message ?? 'Could not send the invitation.' }, 400)
  }

  // The auth trigger creates the profile; keep the name even if metadata parsing changes.
  if (fullName) {
    await supabaseAdmin
      .from('profiles')
      .update({ full_name: fullName, preferred_locale: locale })
      .eq('id', invited.user.id)
  }

  return json(request, { invited: true, user_id: invited.user.id })
})
