import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { publicEnv } from '../env'

/**
 * Не выходить из системы из-за временного сбоя сервера.
 *
 * Библиотека Supabase стирает сессию на устройстве, если обновление токена вернуло ошибку,
 * которую она не считает временной. Временными она считает только 502/503/504 и обрыв сети,
 * а 500 («база на секунду недоступна») или 429 («слишком много запросов») — нет, и человека
 * выкидывало на экран входа. Такие ответы при обновлении токена выдаём за 503: библиотека
 * сохранит сессию и повторит попытку сама. Настоящие ответы «сессии нет» (400/401) не трогаем.
 */
const TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 520, 521, 522, 523, 524])

const requestUrl = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

const resilientFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (!TRANSIENT_STATUSES.has(response.status)) return response

  const url = requestUrl(input)
  if (!url.includes('/auth/v1/token') || !url.includes('grant_type=refresh_token')) return response

  return new Response(response.body, {
    headers: response.headers,
    status: 503,
    statusText: 'Service Unavailable',
  })
}

export const supabase = createClient<Database>(
  publicEnv.env.supabaseUrl,
  publicEnv.env.supabaseAnonKey,
  {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
    global: {
      fetch: resilientFetch,
    },
  },
)
