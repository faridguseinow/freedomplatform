import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase/client'
import type {
  ComboComponentRow,
  ComboRow,
  ComboStatus,
} from '../../../lib/supabase/database.types'
import { toServerError } from '../../../lib/errors/serverErrors'

export const comboSelect =
  'id,organization_id,category_id,name,description,image_path,sale_price,selection_mode,sort_order,status,created_by,created_at,updated_at,archived_at'
export const comboComponentSelect =
  'id,organization_id,combo_id,component_type,product_id,service_id,quantity,included_minutes,sort_order,is_required,created_at'

export type ComboInput = Omit<ComboRow, 'id' | 'created_at' | 'updated_at' | 'archived_at'>
export type ComboComponentInput = Omit<ComboComponentRow, 'id' | 'created_at'>
type EditableComboComponentInput = ComboComponentInput & { id?: string }

export function useCombos(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'combos', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('combos')
        .select(comboSelect)
        .eq('organization_id', organizationId!)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })

      if (error) throw toServerError(error)
      return data
    },
  })
}

export function useComboComponents(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'combo-components', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('combo_components')
        .select(comboComponentSelect)
        .eq('organization_id', organizationId!)
        .order('sort_order', { ascending: true })

      if (error) throw toServerError(error)
      return data
    },
  })
}

export function useComboAvailability(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'combo-availability', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('combo_availability')
        .select('combo_id,organization_id,is_available,available_quantity,missing_components')
        .eq('organization_id', organizationId!)

      if (error) throw toServerError(error)
      return data
    },
  })
}

export type ComboUsage = {
  total: number
  /** За последние 30 дней. */
  recent: number
  lastUsedAt: string
}

const USAGE_PAGE_SIZE = 1000
const RECENT_USAGE_MS = 30 * 24 * 60 * 60 * 1000

/** Сколько раз продано каждое комбо. Удалённые из заказа и отменённые позиции не считаются. */
export function useComboUsage(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'combo-usage', organizationId],
    queryFn: async () => {
      const usage = new Map<string, ComboUsage>()
      const recentFrom = Date.now() - RECENT_USAGE_MS

      for (let from = 0; ; from += USAGE_PAGE_SIZE) {
        const { data, error } = await supabase
          .from('order_items')
          .select('id,combo_id,quantity,added_at')
          .eq('organization_id', organizationId!)
          .eq('item_type', 'combo')
          .eq('status', 'active')
          .order('added_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + USAGE_PAGE_SIZE - 1)
        if (error) throw toServerError(error)

        for (const item of data) {
          if (!item.combo_id) continue
          const previous = usage.get(item.combo_id)
          const quantity = Number(item.quantity)
          usage.set(item.combo_id, {
            total: (previous?.total ?? 0) + quantity,
            recent: (previous?.recent ?? 0) + (Date.parse(item.added_at) >= recentFrom ? quantity : 0),
            lastUsedAt: item.added_at,
          })
        }
        if (data.length < USAGE_PAGE_SIZE) return usage
      }
    },
  })
}

export function useComboMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'combos', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'combo-components', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'combo-availability', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['employee', 'combos', organizationId] })
  }

  return {
    upsertCombo: useMutation({
      mutationFn: async ({ id, input }: { id: string | undefined; input: ComboInput }) => {
        const query = id
          ? supabase.from('combos').update(input).eq('id', id).select(comboSelect).single()
          : supabase.from('combos').insert(input).select(comboSelect).single()
        const { data, error } = await query
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: invalidate,
    }),
    addComponents: useMutation({
      mutationFn: async (components: ComboComponentInput[]) => {
        if (!components.length) return []
        const { data, error } = await supabase
          .from('combo_components')
          .insert(components)
          .select(comboComponentSelect)
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: invalidate,
    }),
    saveComponents: useMutation({
      mutationFn: async ({
        comboId,
        components,
        existingIds,
      }: {
        comboId: string
        components: EditableComboComponentInput[]
        existingIds: string[]
      }) => {
        const retainedIds = new Set(components.flatMap((component) => (component.id ? [component.id] : [])))
        const staleIds = existingIds.filter((id) => !retainedIds.has(id))
        const existingComponents = components.filter(
          (component): component is EditableComboComponentInput & { id: string } => Boolean(component.id),
        )
        const newComponents = components.flatMap(({ id, ...component }) => (id ? [] : [component]))

        const results = await Promise.all([
          ...existingComponents.map(({ id, ...component }) =>
            supabase.from('combo_components').update(component).eq('id', id).eq('combo_id', comboId),
          ),
          ...(newComponents.length
            ? [supabase.from('combo_components').insert(newComponents).select(comboComponentSelect)]
            : []),
        ])

        const failedResult = results.find((result) => result.error)
        if (failedResult?.error) throw toServerError(failedResult.error)

        if (staleIds.length) {
          const { error } = await supabase
            .from('combo_components')
            .delete()
            .eq('combo_id', comboId)
            .in('id', staleIds)
          if (error) throw toServerError(error)
        }

        return components
      },
      onSuccess: invalidate,
    }),
    removeComponent: useMutation({
      mutationFn: async (componentId: string) => {
        const { error } = await supabase.from('combo_components').delete().eq('id', componentId)
        if (error) throw toServerError(error)
        return componentId
      },
      onSuccess: invalidate,
    }),
    setStatus: useMutation({
      mutationFn: async ({ id, status }: { id: string; status: ComboStatus }) => {
        const { data, error } = await supabase.rpc('set_combo_status', {
          target_id: id,
          target_status: status,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: invalidate,
    }),
  }
}

export const comboStatusLabel: Record<ComboStatus, string> = {
  active: 'Активно',
  inactive: 'Выключено',
  archived: 'Архив',
}
