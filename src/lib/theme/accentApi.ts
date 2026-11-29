import { useMutation } from '@tanstack/react-query'
import { toServerError } from '../errors/serverErrors'
import { supabase } from '../supabase/client'
import { type AccentColor, isAccentColor, storeAccent } from './accent'

/** Сохранить цвет в аккаунт. До SQL-скрипта цвет остаётся только на этом устройстве. */
export async function saveAccentToAccount(accent: AccentColor) {
  const { error } = await supabase.rpc('set_my_accent_color', { target_accent: accent })
  if (!error) return { savedToAccount: true }
  if (error.message.includes('set_my_accent_color')) return { savedToAccount: false }
  throw toServerError(error)
}

export function useSaveAccent() {
  return useMutation({
    mutationFn: async (accent: AccentColor) => {
      storeAccent(accent)
      return saveAccentToAccount(accent)
    },
  })
}

/** Подтянуть цвет из аккаунта после входа (тихо: если поля ещё нет — ничего не делаем). */
export async function syncAccentFromAccount(userId: string) {
  try {
    const { data, error } = await supabase.from('profiles').select('accent_color').eq('id', userId).maybeSingle()
    if (error || !data) return
    const accent = (data as { accent_color?: unknown }).accent_color
    if (isAccentColor(accent)) storeAccent(accent)
  } catch {
    // Цвет — не критичная настройка: ошибку не показываем.
  }
}
