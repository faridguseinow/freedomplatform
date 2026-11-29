import { BellRing, Loader2, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useI18n } from '../../../lib/i18n/I18nContext'
import {
  DEFAULT_SESSION_ALARM_SOUND,
  SESSION_ALARM_SOUNDS,
  isSessionAlarmSound,
  previewSessionAlarm,
  useSessionAlarmSound,
  useSetSessionAlarmSound,
} from './sessionAlarmSounds'

/** Choice of the "session time is over" signal, with a button to listen to it. */
export function SessionAlarmSetting() {
  const { t } = useI18n()
  const { user } = useAuth()
  const sound = useSessionAlarmSound(user?.id).data ?? DEFAULT_SESSION_ALARM_SOUND
  const setSound = useSetSessionAlarmSound(user?.id)
  const [error, setError] = useState<string | null>(null)

  if (!user) return null

  return (
    <div className="grid min-w-0 gap-1.5 px-1.5 py-1">
      <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-700" htmlFor="session-alarm-sound">
        <BellRing aria-hidden="true" className="size-4 shrink-0 text-slate-500" />
        <span className="truncate">{t('alarm.settingLabel')}</span>
        {setSound.isPending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin text-slate-400" /> : null}
      </label>
      <div className="flex min-w-0 items-center gap-1.5">
        <select
          className="min-h-10 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-950"
          id="session-alarm-sound"
          onChange={(event) => {
            const next = event.target.value
            if (!isSessionAlarmSound(next)) return
            setError(null)
            void previewSessionAlarm(next)
            setSound.mutate(next, {
              onError: () => setError(t('alarm.saveFailed')),
            })
          }}
          value={sound}
        >
          {SESSION_ALARM_SOUNDS.map((item) => (
            <option key={item} value={item}>
              {t(`alarm.sound.${item}`)}
            </option>
          ))}
        </select>
        <button
          aria-label={t('alarm.listen')}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          onClick={() => void previewSessionAlarm(sound)}
          title={t('alarm.listen')}
          type="button"
        >
          <Volume2 aria-hidden="true" className="size-4" />
        </button>
      </div>
      {error ? <p className="text-xs text-red-700">{error}</p> : null}
    </div>
  )
}
