/**
 * Cloudflare Email Worker для info@ и support@freedomplatform.cc.
 *
 * 1) Отдаёт исходное письмо функции Supabase `inbound-email` → оно появляется в admin → «Почта».
 * 2) Пересылает письмо в Gmail (FORWARD_TO) — копия остаётся там, даже если Supabase недоступен.
 *
 * Переменные Worker'а (Settings → Variables and Secrets):
 *   INBOUND_URL     — https://arcstfcdnezmhvvsafop.supabase.co/functions/v1/inbound-email
 *   INBOUND_SECRET  — тот же секрет, что INBOUND_EMAIL_SECRET в Supabase (тип Secret)
 *   FORWARD_TO      — Gmail, подтверждённый в Email Routing → Destination addresses
 *
 * Код вставляется в редактор Worker'а в панели Cloudflare целиком, без сборки.
 */
export default {
  async email(message, env, ctx) {
    const raw = await new Response(message.raw).arrayBuffer()

    const store = fetch(env.INBOUND_URL, {
      method: 'POST',
      headers: {
        'content-type': 'message/rfc822',
        'x-inbound-secret': env.INBOUND_SECRET,
        'x-envelope-from': message.from,
        'x-envelope-to': message.to,
      },
      body: raw,
    })
      .then(async (response) => {
        if (!response.ok) console.log('inbound-email failed', response.status, await response.text())
      })
      .catch((error) => console.log('inbound-email error', String(error)))

    // Сохранение не должно задерживать или ломать пересылку в Gmail.
    ctx.waitUntil(store)
    await message.forward(env.FORWARD_TO)
  },
}
