import { useEffect, useRef } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useI18n } from '../../lib/i18n/I18nContext'
import { supabase } from '../../lib/supabase/client'

/**
 * Сохраняет выбранный язык интерфейса в профиль. Из профиля язык попадает в письма
 * (восстановление пароля и др. — триггер profiles_sync_auth_metadata), поэтому письмо
 * приходит на том языке, которым человек пользуется.
 */
export function ProfileLanguageSync() {
  const { language } = useI18n()
  const { profile, user } = useAuth()
  const userId = user?.id
  const isDemo = user?.app_metadata.demo_account === true
  const savedLocale = profile?.preferred_locale ?? null
  const canUpdate = profile?.is_active === true
  // Профиль в памяти не перечитывается после сохранения — помним, что уже записали.
  const lastSavedRef = useRef<{ userId: string; locale: string } | null>(null)

  useEffect(() => {
    if (!userId || isDemo || !canUpdate) return
    const known = lastSavedRef.current?.userId === userId ? lastSavedRef.current.locale : savedLocale
    if (known === language) return
    lastSavedRef.current = { userId, locale: language }
    void supabase
      .from('profiles')
      .update({ preferred_locale: language })
      .eq('id', userId)
      .then(({ error }) => {
        if (error) console.warn('Could not save the interface language', error.message)
      })
  }, [canUpdate, isDemo, language, savedLocale, userId])

  return null
}
