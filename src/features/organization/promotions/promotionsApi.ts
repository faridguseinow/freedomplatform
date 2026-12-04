import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { toServerError } from '../../../lib/errors/serverErrors'
import { supabase } from '../../../lib/supabase/client'
import {
  getHourlyRateAt,
  getPlacePromotions,
  type PromotionDiscountType,
  type PromotionRule,
} from '../../employee/workspace/billing'
import type { SessionPromotionContext } from '../../employee/workspace/sessionTiming'

export type PromotionRow = PromotionRule & {
  organization_id: string
  name: string
  created_at: string
  updated_at: string
}

export type PromotionInput = {
  organization_id: string
  name: string
  discount_type: PromotionDiscountType
  discount_value: number
  start_time: string
  end_time: string
  days_of_week: number[]
  starts_on: string | null
  ends_on: string | null
  place_ids: string[]
  is_active: boolean
}

const promotionSelect =
  'id,organization_id,name,discount_type,discount_value,start_time,end_time,days_of_week,starts_on,ends_on,place_ids,is_active,created_at,updated_at'

export const promotionKeys = {
  list: (organizationId: string | null) => ['promotions', organizationId ?? 'none'] as const,
}

const normalize = (row: PromotionRow): PromotionRow => ({
  ...row,
  discount_value: Number(row.discount_value),
  days_of_week: (row.days_of_week ?? []).map(Number),
  place_ids: row.place_ids ?? [],
})

export function usePromotions(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: promotionKeys.list(organizationId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('promotions')
        .select(promotionSelect)
        .eq('organization_id', organizationId ?? '')
        .order('created_at', { ascending: false })
      if (error) throw toServerError(error)
      return ((data ?? []) as PromotionRow[]).map(normalize)
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}

export function usePromotionMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: promotionKeys.list(organizationId) })

  return {
    save: useMutation({
      mutationFn: async ({ id, input }: { id?: string | null; input: PromotionInput }) => {
        const query = id
          ? supabase.from('promotions').update(input).eq('id', id)
          : supabase.from('promotions').insert(input)
        const { error } = await query
        if (error) throw toServerError(error)
      },
      onSuccess: invalidate,
    }),
    toggle: useMutation({
      mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
        const { error } = await supabase.from('promotions').update({ is_active: isActive }).eq('id', id)
        if (error) throw toServerError(error)
      },
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from('promotions').delete().eq('id', id)
        if (error) throw toServerError(error)
      },
      onSuccess: invalidate,
    }),
  }
}

/**
 * Акции клуба и его часовой пояс для расчёта цены на экране.
 * Возвращает функцию: акции конкретного места или null, если их нет.
 */
export function useSessionPromotions() {
  const { currentOrganization, organizationId } = useAuth()
  const promotionsQuery = usePromotions(organizationId)
  const timeZone = currentOrganization?.timezone || 'Asia/Baku'
  const promotions = promotionsQuery.data

  return useMemo(() => {
    const cache = new Map<string, SessionPromotionContext | null>()
    const forPlace = (placeId: string): SessionPromotionContext | null => {
      if (cache.has(placeId)) return cache.get(placeId) ?? null
      const placePromotions = getPlacePromotions(promotions, placeId)
      const context = placePromotions.length ? { placePromotions, timeZone } : null
      cache.set(placeId, context)
      return context
    }
    /** Акция, которая действует на месте сейчас (самая выгодная). */
    const activeNow = (placeId: string, baseRate: number | null | undefined, nowMs: number) => {
      const context = forPlace(placeId)
      if (!context) return null
      // Без тарифа (место свободно) сравниваем акции от условной цены 100.
      const result = getHourlyRateAt(context.placePromotions, baseRate || 100, nowMs, timeZone)
      return result.promotion ? (result.promotion as PromotionRow) : null
    }
    return { forPlace, activeNow }
  }, [promotions, timeZone])
}
