import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Delete, Loader2, LockKeyhole, LockKeyholeOpen, Pencil, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { CatalogImage } from '../../../components/common/CatalogImage'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { useAuth } from '../../../hooks/useAuth'
import type { EmployeeWorkspacePlaceRow } from '../../../lib/supabase/database.types'
import { supabase } from '../../../lib/supabase/client'
import { cn } from '../../../lib/utils/cn'
import { getCurrentLocale } from '../../../lib/i18n/translator'
import { useI18n } from '../../../lib/i18n/I18nContext'
import {
  buildWorkspaceLayout,
  getPlaceDisplayLabel,
} from '../../places/workspaceLayout'
import { useEmployeeWorkspaceData } from '../../orders/employeeOrdersApi'
import { toServerError } from '../../../lib/errors/serverErrors'

const pinPattern = /^\d{4}$/

const normalizePin = (value: string) => value.replace(/\D/g, '').slice(0, 4)
const lockStoreEventName = 'freedom-employee-lock-change'

const notifyLockStoreChanged = () => {
  window.dispatchEvent(new Event(lockStoreEventName))
}

const subscribeLockStore = (onStoreChange: () => void) => {
  window.addEventListener(lockStoreEventName, onStoreChange)
  window.addEventListener('storage', onStoreChange)

  return () => {
    window.removeEventListener(lockStoreEventName, onStoreChange)
    window.removeEventListener('storage', onStoreChange)
  }
}

type EmployeeLockState = {
  membership_id: string
  has_pin: boolean
  pin_set_at: string | null
  has_pending_pin_change: boolean
  pending_pin_change_requested_at: string | null
}

type EmployeeLockScreenProps = {
  collapsed?: boolean
}

const keypadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const UNLOCK_IDLE_MS = 30_000

const formatElapsed = (startedAt: string | null, nowMs: number) => {
  if (!startedAt) return '00:00'
  const totalSeconds = Math.max(0, Math.floor((nowMs - new Date(startedAt).getTime()) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

const isBusyPlace = (place: EmployeeWorkspacePlaceRow) =>
  Boolean(place.active_order_id || place.active_session_id)

const getLockedCardClassName = (place: EmployeeWorkspacePlaceRow, shape: string) =>
  cn(
    'relative grid content-start gap-2 overflow-hidden rounded-lg border p-3 text-left shadow-sm transition-colors',
    place.status !== 'active'
      ? 'border-slate-200 bg-slate-100 opacity-70'
      : isBusyPlace(place)
        ? 'border-red-200 bg-red-50'
        : 'border-slate-200 bg-white',
    shape,
  )

export function EmployeeLockScreen({ collapsed = false }: EmployeeLockScreenProps) {
  const queryClient = useQueryClient()
  const { organizationId, user } = useAuth()
  const workspaceQuery = useEmployeeWorkspaceData(organizationId)
  const [unlockPin, setUnlockPin] = useState('')
  const [requestedPin, setRequestedPin] = useState('')
  const [isRequestOpen, setIsRequestOpen] = useState(false)
  const [isUnlockOpen, setIsUnlockOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [shakeKey, setShakeKey] = useState(0)
  const { t } = useI18n()
  const lastSubmittedPinRef = useRef<string | null>(null)
  const portalTarget = typeof document === 'undefined' ? null : document.body

  const lockStorageKey = useMemo(() => {
    if (!organizationId || !user?.id) return null
    return `freedom.employeeLock.${organizationId}.${user.id}`
  }, [organizationId, user?.id])

  const lockStateQuery = useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['employee', 'lock-state', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_employee_lock_state', {
        target_organization_id: organizationId!,
      })

      if (error) {
        throw toServerError(error)
      }

      return (data[0] ?? null) as EmployeeLockState | null
    },
  })

  const lockState = lockStateQuery.data ?? null
  const lockButtonDisabled = lockStateQuery.isLoading || !lockState?.membership_id
  const lockedPlaces = useMemo(
    () => workspaceQuery.data?.places ?? [],
    [workspaceQuery.data?.places],
  )
  const lockedPlaceLayout = useMemo(() => buildWorkspaceLayout(lockedPlaces), [lockedPlaces])
  const isStoredLocked = useSyncExternalStore(
    subscribeLockStore,
    () => Boolean(lockStorageKey && window.sessionStorage.getItem(lockStorageKey) === '1'),
    () => false,
  )
  const isLocked = Boolean(lockState?.has_pin && isStoredLocked)

  useEffect(() => {
    if (!isLocked) return

    const intervalId = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [isLocked])

  useEffect(() => {
    if (!lockStorageKey || lockStateQuery.isLoading) return

    if (!lockState?.has_pin) {
      window.sessionStorage.removeItem(lockStorageKey)
      notifyLockStoreChanged()
    }
  }, [lockState?.has_pin, lockStateQuery.isLoading, lockStorageKey])

  const verifyPinMutation = useMutation({
    mutationFn: async (pin: string) => {
      if (!lockState?.membership_id) {
        throw new Error('PIN для рабочего места не настроен.')
      }

      const { data, error } = await supabase.rpc('verify_employee_lock_pin', {
        target_membership_id: lockState.membership_id,
        target_pin: pin,
      })

      if (error) {
        throw toServerError(error)
      }

      return data
    },
    onSuccess: (isValid) => {
      if (!isValid) {
        setMessage('Неверный PIN.')
        setUnlockPin('')
        lastSubmittedPinRef.current = null
        setShakeKey((key) => key + 1)
        return
      }

      if (lockStorageKey) {
        window.sessionStorage.removeItem(lockStorageKey)
        notifyLockStoreChanged()
      }
      setUnlockPin('')
      setMessage(null)
      setIsUnlockOpen(false)
    },
    onError: (error) => {
      setMessage(error instanceof Error ? error.message : 'Не удалось проверить PIN.')
      setUnlockPin('')
      lastSubmittedPinRef.current = null
      setShakeKey((key) => key + 1)
    },
  })

  const requestPinMutation = useMutation({
    mutationFn: async (pin: string) => {
      if (!lockState?.membership_id) {
        throw new Error('Рабочее место сотрудника не найдено.')
      }

      const { error } = await supabase.rpc('request_employee_lock_pin_change', {
        target_membership_id: lockState.membership_id,
        target_pin: pin,
      })

      if (error) {
        throw toServerError(error)
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['employee', 'lock-state', organizationId] })
      setRequestedPin('')
      setIsRequestOpen(false)
      setMessage('Заявка на PIN отправлена администратору.')
    },
    onError: (error) => {
      setMessage(error instanceof Error ? error.message : 'Не удалось отправить заявку.')
    },
  })

  const lockWorkplace = () => {
    if (!lockState?.membership_id) return

    if (!lockState.has_pin) {
      if (lockState.has_pending_pin_change) {
        setMessage('PIN ожидает одобрения администратора.')
        return
      }

      setMessage(null)
      setRequestedPin('')
      setIsRequestOpen(true)
      return
    }

    if (!lockStorageKey) return

    window.sessionStorage.setItem(lockStorageKey, '1')
    notifyLockStoreChanged()
    setUnlockPin('')
    setMessage(null)
    setIsUnlockOpen(false)
  }

  const submitUnlock = useCallback(() => {
    if (!pinPattern.test(unlockPin)) {
      setMessage('Введите 4 цифры.')
      return
    }

    if (verifyPinMutation.isPending || lastSubmittedPinRef.current === unlockPin) return
    lastSubmittedPinRef.current = unlockPin
    verifyPinMutation.mutate(unlockPin)
  }, [unlockPin, verifyPinMutation])

  const submitPinRequest = () => {
    if (!pinPattern.test(requestedPin)) {
      setMessage('Новый PIN должен состоять из 4 цифр.')
      return
    }

    requestPinMutation.mutate(requestedPin)
  }

  const addUnlockDigit = useCallback((digit: string) => {
    setMessage(null)
    setUnlockPin((current) => normalizePin(`${current}${digit}`))
  }, [])

  const removeUnlockDigit = useCallback(() => {
    setMessage(null)
    setUnlockPin((current) => current.slice(0, -1))
  }, [])

  useEffect(() => {
    if (!isLocked || !isUnlockOpen || isRequestOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) {
        event.preventDefault()
        addUnlockDigit(event.key)
        return
      }

      if (event.key === 'Backspace') {
        event.preventDefault()
        removeUnlockDigit()
        return
      }

      if (event.key === 'Enter') {
        event.preventDefault()
        submitUnlock()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [addUnlockDigit, isLocked, isRequestOpen, isUnlockOpen, removeUnlockDigit, submitUnlock])

  // Проверяем PIN сразу после четвёртой цифры — без лишнего нажатия.
  useEffect(() => {
    if (!isUnlockOpen || unlockPin.length !== 4 || verifyPinMutation.isPending) return
    if (lastSubmittedPinRef.current === unlockPin) return
    lastSubmittedPinRef.current = unlockPin
    verifyPinMutation.mutate(unlockPin)
  }, [isUnlockOpen, unlockPin, verifyPinMutation])

  const closeUnlock = useCallback(() => {
    setIsUnlockOpen(false)
    setUnlockPin('')
    setMessage(null)
    lastSubmittedPinRef.current = null
  }, [])

  // Esc и бездействие возвращают к обзору мест.
  useEffect(() => {
    if (!isLocked || !isUnlockOpen || isRequestOpen) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeUnlock()
    }
    const idleTimer = window.setTimeout(closeUnlock, UNLOCK_IDLE_MS)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.clearTimeout(idleTimer)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [closeUnlock, isLocked, isRequestOpen, isUnlockOpen, unlockPin])

  const openUnlock = () => {
    setMessage(null)
    setUnlockPin('')
    lastSubmittedPinRef.current = null
    setIsUnlockOpen(true)
  }

  const busyCount = lockedPlaces.filter((place) => place.status === 'active' && isBusyPlace(place)).length
  const freeCount = lockedPlaces.filter((place) => place.status === 'active' && !isBusyPlace(place)).length
  const clockLabel = new Intl.DateTimeFormat(getCurrentLocale(), { hour: '2-digit', minute: '2-digit' }).format(nowMs)

  const renderPinDots = (value: string) => (
    <div className={cn('flex justify-center gap-4', shakeKey > 0 && 'animate-shake')} aria-hidden="true" key={shakeKey}>
      {[0, 1, 2, 3].map((index) => (
        <span
          className={cn(
            'size-4 rounded-full border-2 transition-colors',
            message && !value.length
              ? 'border-red-400 bg-transparent'
              : value.length > index
                ? 'border-emerald-600 bg-emerald-600'
                : 'border-slate-300 bg-transparent',
          )}
          key={index}
        />
      ))}
    </div>
  )

  return (
    <>
      <section className={collapsed ? 'grid place-items-center px-2 py-2' : 'grid gap-2 px-3 py-2'}>
        <button
          aria-label="Заблокировать рабочий экран"
          className={cn(
            'inline-flex min-h-10 items-center rounded-md text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50',
            collapsed ? 'size-10 justify-center px-0' : 'justify-start gap-3 px-2',
          )}
          disabled={lockButtonDisabled}
          onClick={lockWorkplace}
          title={
            lockStateQuery.isLoading
              ? 'Проверка PIN'
              : lockState?.has_pin
                ? 'Заблокировать экран'
                : lockState?.has_pending_pin_change
                  ? 'PIN ожидает одобрения'
                  : 'Задать PIN'
          }
          type="button"
        >
          <LockKeyhole aria-hidden="true" className="size-4 shrink-0" />
          {collapsed ? null : (
            <span className="min-w-0 truncate">
              {lockState?.has_pin
                ? 'Заблокировать'
                : lockState?.has_pending_pin_change
                  ? 'PIN ожидает одобрения'
                  : 'Задать PIN'}
            </span>
          )}
        </button>

        {message && !isLocked && !collapsed ? (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-700">
            {message}
          </div>
        ) : null}
      </section>

      {message && !isLocked && collapsed ? (
        <div className="fixed bottom-20 left-20 z-[80] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-lg">
          {message}
        </div>
      ) : null}

      {isRequestOpen ? (
        <Modal className="z-[80]" onClose={() => setIsRequestOpen(false)}>
          <section className="grid w-full max-w-md gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <div>
              <h3 className="text-lg font-semibold text-slate-950">
                {lockState?.has_pin ? 'Заявка на смену PIN' : 'Задать PIN'}
              </h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                {lockState?.has_pin
                  ? 'Новый PIN начнёт работать только после одобрения администратора.'
                  : 'PIN начнёт работать после одобрения администратора.'}
              </p>
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-slate-700">
              <span>Новый PIN</span>
              <input
                autoFocus
                className="min-h-12 rounded-md border border-slate-200 bg-white px-3 text-center text-2xl font-semibold tracking-[0.4em] text-slate-950 outline-none transition-colors placeholder:tracking-normal placeholder:text-sm placeholder:font-normal focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                inputMode="numeric"
                maxLength={4}
                onChange={(event) => setRequestedPin(normalizePin(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    submitPinRequest()
                  }
                }}
                placeholder="0000"
                type="password"
                value={requestedPin}
              />
            </label>
            {requestPinMutation.isError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {requestPinMutation.error.message}
              </div>
            ) : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button onClick={() => setIsRequestOpen(false)} type="button" variant="secondary">
                Отмена
              </Button>
              <Button disabled={requestPinMutation.isPending} onClick={submitPinRequest} type="button">
                {requestPinMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ShieldCheck className="size-4" />
                )}
                Отправить
              </Button>
            </div>
          </section>
        </Modal>
      ) : null}

      {isLocked && portalTarget
        ? createPortal(
            <div className="fixed inset-0 z-[70] flex flex-col bg-[var(--theme-background)] text-slate-950">
              {!isUnlockOpen ? (
                <>
                  <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-slate-50 text-slate-600">
                        <LockKeyhole aria-hidden="true" className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-slate-950">Экран заблокирован</h2>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden="true" className="size-2 rounded-full bg-emerald-500" />
                            {freeCount} {t('Свободно')}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden="true" className="size-2 rounded-full bg-red-500" />
                            {busyCount} {t('Занято')}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-2xl font-semibold tabular-nums text-slate-950">{clockLabel}</span>
                      <Button className="hidden min-h-11 sm:inline-flex" onClick={openUnlock} type="button">
                        <LockKeyholeOpen aria-hidden="true" className="size-4" />
                        Разблокировать
                      </Button>
                    </div>
                  </header>

                  <section className="min-h-0 flex-1 overflow-auto p-3 pb-28 sm:p-5 sm:pb-8">
                    <div className="grid grid-cols-2 content-start gap-2 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] xl:gap-3">
                      {lockedPlaceLayout.map((slot) => {
                        const place = slot.place
                        const isBusy = isBusyPlace(place)
                        const indicatorLabel =
                          place.status !== 'active' ? 'Недоступно' : isBusy ? 'Занято' : 'Свободно'

                        return (
                          <button
                            aria-label={`${getPlaceDisplayLabel(place, slot.label)} · ${t(indicatorLabel)}`}
                            className={cn(
                              getLockedCardClassName(place, slot.shape),
                              'cursor-pointer hover:border-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700',
                            )}
                            key={slot.key}
                            onClick={openUnlock}
                            type="button"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2">
                                <CatalogImage
                                  alt={place.name}
                                  className="size-10 rounded-full"
                                  imagePath={place.image_path}
                                  placeType={place.type}
                                />
                                <h3 className="min-w-0 break-words text-base font-semibold leading-tight text-slate-950">
                                  {getPlaceDisplayLabel(place, slot.label)}
                                </h3>
                              </div>
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'mt-1 size-3 shrink-0 rounded-full',
                                  indicatorLabel === 'Свободно' && 'bg-emerald-500',
                                  indicatorLabel === 'Занято' && 'bg-red-500',
                                  indicatorLabel === 'Недоступно' && 'bg-slate-400',
                                )}
                                title={t(indicatorLabel)}
                              />
                            </div>

                            {place.active_session_id ? (
                              <div className="inline-flex items-center gap-2 text-sm font-semibold tabular-nums text-red-700">
                                <span className="size-2 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
                                {formatElapsed(place.active_session_started_at, nowMs)}
                              </div>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:hidden">
                    <Button className="min-h-12 w-full text-base" onClick={openUnlock} type="button">
                      <LockKeyholeOpen aria-hidden="true" className="size-5" />
                      Разблокировать
                    </Button>
                  </div>
                </>
              ) : (
                <div className="grid min-h-0 flex-1 place-items-center overflow-auto px-4 py-6">
                  <section className="grid w-full max-w-sm gap-5 rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-xl sm:p-6">
                    <div className="mx-auto grid size-14 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                      {verifyPinMutation.isPending ? (
                        <Loader2 aria-hidden="true" className="size-6 animate-spin" />
                      ) : (
                        <LockKeyhole aria-hidden="true" className="size-6" />
                      )}
                    </div>
                    <div>
                      <h2 className="text-xl font-semibold text-slate-950">Экран заблокирован</h2>
                      <p className="mt-1.5 text-sm leading-6 text-slate-600">
                        Введите PIN сотрудника, чтобы продолжить работу.
                      </p>
                    </div>
                    <label className="grid gap-3">
                      <span className="sr-only">PIN</span>
                      <input
                        autoFocus
                        className="sr-only"
                        inputMode="numeric"
                        maxLength={4}
                        onChange={(event) => {
                          setMessage(null)
                          setUnlockPin(normalizePin(event.target.value))
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            submitUnlock()
                          }
                        }}
                        placeholder="0000"
                        type="password"
                        value={unlockPin}
                      />
                      {renderPinDots(unlockPin)}
                    </label>
                    <div aria-live="polite" className="min-h-5 text-sm font-medium text-red-700">
                      {message ?? ''}
                    </div>
                    <div className="mx-auto grid w-full max-w-[17rem] grid-cols-3 gap-3">
                      {keypadKeys.map((digit) => (
                        <button
                          className="inline-flex aspect-square items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-2xl font-semibold text-slate-950 transition-colors hover:bg-slate-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50"
                          disabled={verifyPinMutation.isPending}
                          key={digit}
                          onClick={() => addUnlockDigit(digit)}
                          type="button"
                        >
                          {digit}
                        </button>
                      ))}
                      <button
                        aria-label={t('Назад')}
                        className="inline-flex aspect-square flex-col items-center justify-center gap-0.5 rounded-full text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                        onClick={closeUnlock}
                        type="button"
                      >
                        <ArrowLeft aria-hidden="true" className="size-5" />
                        Назад
                      </button>
                      <button
                        className="inline-flex aspect-square items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-2xl font-semibold text-slate-950 transition-colors hover:bg-slate-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50"
                        disabled={verifyPinMutation.isPending}
                        onClick={() => addUnlockDigit('0')}
                        type="button"
                      >
                        0
                      </button>
                      <button
                        aria-label="Удалить цифру"
                        className="inline-flex aspect-square items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-40"
                        disabled={!unlockPin.length || verifyPinMutation.isPending}
                        onClick={removeUnlockDigit}
                        type="button"
                      >
                        <Delete aria-hidden="true" className="size-6" />
                      </button>
                    </div>
                    <button
                      className="mx-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                      onClick={() => {
                        setMessage(null)
                        setRequestedPin('')
                        setIsRequestOpen(true)
                      }}
                      type="button"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                      Сменить PIN
                    </button>
                  </section>
                </div>
              )}
            </div>,
            portalTarget,
          )
        : null}
    </>
  )
}
