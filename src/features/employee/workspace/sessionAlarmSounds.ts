import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase/client'
import { toServerError } from '../../../lib/errors/serverErrors'

export const SESSION_ALARM_SOUNDS = ['classic', 'siren', 'rapid', 'clock', 'emergency'] as const
export type SessionAlarmSound = (typeof SESSION_ALARM_SOUNDS)[number]
export const DEFAULT_SESSION_ALARM_SOUND: SessionAlarmSound = 'classic'

export const isSessionAlarmSound = (value: unknown): value is SessionAlarmSound =>
  typeof value === 'string' && (SESSION_ALARM_SOUNDS as readonly string[]).includes(value)

type Tone = {
  /** Start offset in seconds from the beginning of the pattern. */
  at: number
  duration: number
  from: number
  /** End frequency for sweeps (siren). */
  to?: number
  wave?: OscillatorType
}

const beeps = (count: number, frequency: number, on: number, off: number, offset = 0, wave: OscillatorType = 'square') =>
  Array.from({ length: count }, (_, index): Tone => ({
    at: offset + index * (on + off),
    duration: on,
    from: frequency,
    wave,
  }))

// Every pattern uses high, piercing frequencies (1.5–3.2 kHz) and square/sawtooth
// waves: they cut through crowd noise much better than soft sine tones.
const PATTERNS: Record<SessionAlarmSound, Tone[]> = {
  classic: [1_600, 2_400, 1_600, 2_400, 1_600].map((frequency, index) => ({
    at: index * 0.16,
    duration: 0.11,
    from: frequency,
    wave: 'square' as const,
  })),
  siren: [0, 0.5, 1].map((at) => ({ at, duration: 0.45, from: 900, to: 2_800, wave: 'sawtooth' as const })),
  rapid: beeps(10, 3_000, 0.06, 0.045),
  clock: [...beeps(4, 2_700, 0.08, 0.06), ...beeps(4, 2_700, 0.08, 0.06, 0.8)],
  emergency: [0, 1, 2, 3, 4, 5].map((index) => ({
    at: index * 0.24,
    duration: 0.22,
    from: index % 2 === 0 ? 1_500 : 1_050,
    wave: 'square' as const,
  })),
}

const PEAK_GAIN = 0.85

/**
 * Plays one repetition of the pattern. All tones go through a compressor so
 * the signal is as loud as possible without clipping.
 */
export function playSessionAlarmPattern(
  audioContext: AudioContext,
  sound: SessionAlarmSound,
  activeOscillators?: Set<OscillatorNode>,
) {
  if (audioContext.state !== 'running') return

  const compressor = audioContext.createDynamicsCompressor()
  compressor.threshold.setValueAtTime(-12, audioContext.currentTime)
  compressor.knee.setValueAtTime(6, audioContext.currentTime)
  compressor.ratio.setValueAtTime(12, audioContext.currentTime)
  compressor.attack.setValueAtTime(0.002, audioContext.currentTime)
  compressor.release.setValueAtTime(0.1, audioContext.currentTime)
  compressor.connect(audioContext.destination)

  const startedAt = audioContext.currentTime + 0.02
  const tones = PATTERNS[sound] ?? PATTERNS.classic
  let remaining = tones.length

  for (const tone of tones) {
    const oscillator = audioContext.createOscillator()
    const gain = audioContext.createGain()
    const toneStart = startedAt + tone.at
    const toneEnd = toneStart + tone.duration

    oscillator.type = tone.wave ?? 'square'
    oscillator.frequency.setValueAtTime(tone.from, toneStart)
    if (tone.to) oscillator.frequency.linearRampToValueAtTime(tone.to, toneEnd)
    gain.gain.setValueAtTime(0.0001, toneStart)
    gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, toneStart + 0.005)
    gain.gain.setValueAtTime(PEAK_GAIN, Math.max(toneStart + 0.005, toneEnd - 0.02))
    gain.gain.exponentialRampToValueAtTime(0.0001, toneEnd)
    oscillator.connect(gain)
    gain.connect(compressor)
    oscillator.addEventListener('ended', () => {
      activeOscillators?.delete(oscillator)
      oscillator.disconnect()
      gain.disconnect()
      remaining -= 1
      if (remaining === 0) compressor.disconnect()
    })
    activeOscillators?.add(oscillator)
    oscillator.start(toneStart)
    oscillator.stop(toneEnd)
  }
}

let previewAudioContext: AudioContext | null = null

/** Plays the sound once (used by the "listen" button in settings). Must be called from a click. */
export async function previewSessionAlarm(sound: SessionAlarmSound) {
  if (!previewAudioContext || previewAudioContext.state === 'closed') {
    previewAudioContext = new AudioContext()
  }
  if (previewAudioContext.state === 'suspended') await previewAudioContext.resume()
  playSessionAlarmPattern(previewAudioContext, sound)
}

const storageKey = (userId: string) => `freedom.sessionAlarmSound.${userId}`

const readCachedSound = (userId: string | undefined): SessionAlarmSound => {
  if (!userId) return DEFAULT_SESSION_ALARM_SOUND
  try {
    const value = window.localStorage.getItem(storageKey(userId))
    return isSessionAlarmSound(value) ? value : DEFAULT_SESSION_ALARM_SOUND
  } catch {
    return DEFAULT_SESSION_ALARM_SOUND
  }
}

const writeCachedSound = (userId: string, sound: SessionAlarmSound) => {
  try {
    window.localStorage.setItem(storageKey(userId), sound)
  } catch {
    // Storage may be unavailable (private mode); the account value is still saved.
  }
}

const queryKey = (userId: string | undefined) => ['profile', 'session-alarm-sound', userId ?? 'none'] as const

/** The alarm sound chosen by the signed-in user (stored on the account, cached on the device). */
export function useSessionAlarmSound(userId: string | undefined) {
  return useQuery({
    enabled: Boolean(userId),
    queryKey: queryKey(userId),
    initialData: () => readCachedSound(userId),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<SessionAlarmSound> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('session_alarm_sound')
        .eq('id', userId!)
        .maybeSingle()
      // Column may not exist yet on an older database: keep the cached/default sound.
      if (error) return readCachedSound(userId)
      const value = (data as { session_alarm_sound?: unknown } | null)?.session_alarm_sound
      const sound = isSessionAlarmSound(value) ? value : DEFAULT_SESSION_ALARM_SOUND
      writeCachedSound(userId!, sound)
      return sound
    },
  })
}

export function useSetSessionAlarmSound(userId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (sound: SessionAlarmSound) => {
      const { error } = await supabase.rpc('set_session_alarm_sound' as never, { target_sound: sound } as never)
      if (error) throw toServerError(error)
      return sound
    },
    onMutate: (sound) => {
      if (!userId) return
      queryClient.setQueryData(queryKey(userId), sound)
      writeCachedSound(userId, sound)
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKey(userId) })
    },
  })
}
