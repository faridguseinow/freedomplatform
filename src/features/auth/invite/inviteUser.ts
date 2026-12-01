import { toServerError } from '../../../lib/errors/serverErrors'
import { getStoredSystemLanguage } from '../../../lib/i18n/translations'
import { getCurrentAppHost, getOrganizationUrl } from '../../../lib/routing/appHost'
import { supabase } from '../../../lib/supabase/client'

export const SET_PASSWORD_PATH = '/auth/set-password'

type InviteUserInput = {
  organizationId: string
  organizationSlug: string
  email: string
  fullName?: string | undefined
}

export type InviteUserResult = {
  userId: string
  /** true: a new account was created and the invitation email was sent. */
  invited: boolean
}

/** Page the email link opens. Local single-host mode has no organization subdomains. */
export const getSetPasswordUrl = (organizationSlug?: string) =>
  getCurrentAppHost().mode === 'legacy' || !organizationSlug
    ? `${window.location.origin}${SET_PASSWORD_PATH}`
    : getOrganizationUrl(organizationSlug, SET_PASSWORD_PATH)

/**
 * Creates the account by email and sends the invitation (through Supabase SMTP / Resend).
 * An existing account is returned without an email. The role is assigned by the caller.
 */
export async function inviteUser({ email, fullName, organizationId, organizationSlug }: InviteUserInput): Promise<InviteUserResult> {
  const { data, error, response } = await supabase.functions.invoke('invite-user', {
    body: {
      email,
      full_name: fullName ?? '',
      locale: getStoredSystemLanguage(),
      organization_id: organizationId,
      // The link in the email opens the organization's own address.
      redirect_to: getSetPasswordUrl(organizationSlug),
    },
  })

  if (error) {
    if (response && typeof response.json === 'function') {
      const payload = (await response.json().catch(() => null)) as { error?: unknown } | null
      if (typeof payload?.error === 'string') throw toServerError({ message: payload.error })
    }
    throw toServerError(error)
  }

  const result = data as { user_id?: unknown; invited?: unknown }
  if (typeof result.user_id !== 'string') throw new Error('Invitation failed.')
  return { invited: result.invited === true, userId: result.user_id }
}
