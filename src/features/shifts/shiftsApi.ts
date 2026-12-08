import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { throwMappedSupabaseError } from '../../lib/errors/mapSupabaseError'
import { supabase } from '../../lib/supabase/client'
import type {
  AdminShiftReportRow,
  EmployeeShiftRow,
  ShiftTemplateRow,
  ShiftStatus,
} from '../../lib/supabase/database.types'
import { toServerError } from '../../lib/errors/serverErrors'

export type EmployeeShiftSummary = {
  active_sessions_count?: number
  card_transfer_sales_total?: number
  cash_sales_total?: number
  expected_cash_amount?: number
  open_orders_count?: number
  payment_refused_count?: number
}

export type CurrentEmployeeShiftPayload = {
  shift: EmployeeShiftRow
  template?: ShiftTemplateRow | null
  summary: EmployeeShiftSummary
  /** Сотруднику деньги смены не приходят, пока он не нажал «Посчитать кассу» (начало закрытия смены). */
  cash_hidden?: boolean
}

export function useCurrentEmployeeShift(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['employee', 'current-shift', organizationId],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_current_employee_shift_for_organization', {
        target_organization_id: organizationId!,
      })
      if (error) throwMappedSupabaseError(error)
      return data as CurrentEmployeeShiftPayload | null
    },
  })
}

export type OrganizationOpenShift = {
  shift: EmployeeShiftRow
  employee_full_name: string | null
  employee_email: string | null
  template_name: string | null
  summary: EmployeeShiftSummary
}

/** Открытые смены клуба с кассой — для администратора клуба и владельца платформы. */
export function useOrganizationOpenShifts(organizationId: string | null, enabled: boolean) {
  return useQuery({
    enabled: Boolean(organizationId) && enabled,
    queryKey: ['employee', 'organization-open-shifts', organizationId],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_organization_open_shifts', {
        target_organization_id: organizationId!,
      })
      if (error) throwMappedSupabaseError(error)
      return (data ?? []) as OrganizationOpenShift[]
    },
  })
}

export function useEmployeeShiftMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['employee', 'current-shift', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['employee', 'workspace', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'shifts', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'operational-days', organizationId] })
  }

  return {
    open: useMutation({
      mutationFn: async ({
        shiftTemplateId,
        openingCashAmount,
      }: {
        shiftTemplateId?: string | null
        openingCashAmount: number
      }) => {
        if (!organizationId) {
          throw new Error('Организация не выбрана.')
        }

        const { data, error } = await supabase.rpc('open_employee_shift_for_organization', {
          target_organization_id: organizationId,
          target_shift_template_id: shiftTemplateId ?? null,
          target_opening_cash_amount: openingCashAmount,
        })
        if (error) throwMappedSupabaseError(error)
        return data
      },
      onSuccess: invalidate,
    }),
    close: useMutation({
      mutationFn: async ({
        actualCashAmount,
        comment,
        handoverCashAmount,
      }: {
        actualCashAmount: number
        comment?: string | null
        handoverCashAmount?: number | null
      }) => {
        if (!organizationId) {
          throw new Error('Организация не выбрана.')
        }

        const { data, error } = await supabase.rpc('close_employee_shift_for_organization', {
          target_organization_id: organizationId,
          target_actual_cash_amount: actualCashAmount,
          target_comment: comment ?? null,
          target_handover_cash_amount: handoverCashAmount ?? null,
        })
        if (error) throwMappedSupabaseError(error)
        return data
      },
      onSuccess: invalidate,
    }),
    /**
     * «Посчитать кассу» — начало закрытия смены: сервер открывает сотруднику деньги смены
     * и блокирует рабочее место до закрытия. Первое нажатие пишется в журнал.
     */
    countCash: useMutation({
      mutationFn: async () => {
        if (!organizationId) {
          throw new Error('Организация не выбрана.')
        }

        const { data, error } = await supabase.rpc('count_employee_shift_cash', {
          target_organization_id: organizationId,
        })
        if (error) throwMappedSupabaseError(error)
        return (data ?? {}) as EmployeeShiftSummary
      },
      onSuccess: invalidate,
    }),
  }
}

export function useAdminShifts(
  organizationId: string | null,
  status: ShiftStatus | 'all' = 'all',
  refetchInterval: number | false = false,
) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['admin', 'shifts', organizationId, status],
    refetchInterval,
    queryFn: async () => {
      let query = supabase
        .from('admin_shift_reports')
        .select('*')
        .eq('organization_id', organizationId!)
        .order('opened_at', { ascending: false })
        .limit(200)

      if (status !== 'all') {
        query = query.eq('status', status)
      }

      const { data, error } = await query
      if (error) throw toServerError(error)
      return data as AdminShiftReportRow[]
    },
  })
}

export function useAdminShiftDetail(
  shiftId: string | null,
  refetchInterval: number | false = false,
) {
  return useQuery({
    enabled: Boolean(shiftId),
    queryKey: ['admin', 'shift-detail', shiftId],
    refetchInterval,
    queryFn: async () => {
      const [shiftResult, handoversResult, ordersResult, paymentsResult, sessionsResult] =
        await Promise.all([
          supabase.from('admin_shift_reports').select('*').eq('id', shiftId!).single(),
          supabase.from('shift_handovers').select('*').eq('from_shift_id', shiftId!),
          supabase.from('orders').select('*').or(`opened_shift_id.eq.${shiftId},closed_shift_id.eq.${shiftId}`),
          supabase.from('payments').select('*').eq('shift_id', shiftId!),
          supabase.from('timed_sessions').select('*').or(`started_shift_id.eq.${shiftId},ended_shift_id.eq.${shiftId}`),
        ])

      if (shiftResult.error) throw toServerError(shiftResult.error)
      if (handoversResult.error) throw toServerError(handoversResult.error)
      if (ordersResult.error) throw toServerError(ordersResult.error)
      if (paymentsResult.error) throw toServerError(paymentsResult.error)
      if (sessionsResult.error) throw toServerError(sessionsResult.error)

      return {
        shift: shiftResult.data as AdminShiftReportRow,
        handovers: handoversResult.data,
        orders: ordersResult.data,
        payments: paymentsResult.data,
        sessions: sessionsResult.data,
      }
    },
  })
}

export function useAdminShiftMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidate = async (shiftId?: string) => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'shifts', organizationId] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'operational-days', organizationId] })
    if (shiftId) {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'shift-detail', shiftId] })
    }
  }

  return {
    deleteShift: useMutation({
      mutationFn: async ({
        shiftId,
        comment,
      }: {
        shiftId: string
        comment?: string | null
      }) => {
        const { data, error } = await supabase.rpc('delete_employee_shift', {
          target_shift_id: shiftId,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (_payload, variables) => invalidate(variables.shiftId),
    }),
    forceClose: useMutation({
      mutationFn: async ({
        shiftId,
        actualCashAmount,
        reason,
      }: {
        shiftId: string
        actualCashAmount?: number | null
        reason: string
      }) => {
        const { data, error } = await supabase.rpc('force_close_employee_shift', {
          target_shift_id: shiftId,
          target_actual_cash_amount: actualCashAmount ?? null,
          target_reason: reason,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (payload) => invalidate((payload.shift as EmployeeShiftRow).id),
    }),
  }
}

export const shiftStatusLabel: Record<ShiftStatus, string> = {
  open: 'Открыта',
  closing: 'Закрывается',
  closed: 'Закрыта',
  force_closed: 'Закрыта админом',
}
