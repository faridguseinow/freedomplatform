import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase/client'
import type {
  AdjustmentRequestType,
  EmployeeOrderItemRow,
  EmployeeOrderRow,
  EmployeeWorkspacePlaceRow,
  OrderItemRow,
  PaymentMethod,
  TimedSessionRow,
} from '../../lib/supabase/database.types'
import { readCachedWorkspacePlaces, toEmptyEmployeeWorkspacePlace } from '../places/workspacePlacesCache'
import { toServerError } from '../../lib/errors/serverErrors'

export const OPTIMISTIC_ITEM_PREFIX = 'optimistic-'

export const isOptimisticOrderItem = (item: { id: string }) => item.id.startsWith(OPTIMISTIC_ITEM_PREFIX)

// Временный ключ строки сохраняется и после ответа сервера, чтобы строка не мигала при замене id.
const renderKeyByItemId = new Map<string, string>()
export const getOrderItemRenderKey = (item: { id: string }) => renderKeyByItemId.get(item.id) ?? item.id

/** Данные из каталога, чтобы показать позицию сразу, до ответа сервера. */
export type OrderItemPreview = {
  id: string
  itemType: 'product' | 'service' | 'combo'
  name: string
  unitPrice: number | null
  imagePath: string | null
}

export const employeeOrderSelect =
  'id,organization_id,order_number,place_id,current_place_name_snapshot,status,customer_label,comment,subtotal,total_amount,paid_amount,unpaid_amount,opened_by,opened_at,closed_at,payment_refusal_comment,created_at,updated_at'
export const employeeOrderItemSelect =
  'id,organization_id,order_id,item_type,status,product_id,service_id,combo_id,timed_session_id,name_snapshot,description_snapshot,image_path_snapshot,quantity,unit_price,total_price,metadata,added_by,added_at,removed_at,removal_reason,created_at,updated_at,paid_quantity,paid_amount'
const employeeWorkspacePlaceBaseSelect =
  'id,organization_id,category_id,name,type,custom_type_name,description,image_path,has_timer,hourly_rate,minimum_minutes,billing_step_minutes,capacity,sort_order,workspace_x,workspace_y,workspace_w,workspace_h,status'

const isMissingWorkspaceLayoutColumn = (message: string) =>
  message.includes('workspace_x') ||
  message.includes('workspace_y') ||
  message.includes('workspace_w') ||
  message.includes('workspace_h')

const toWorkspacePlace = (
  place: Partial<EmployeeWorkspacePlaceRow> & Pick<EmployeeWorkspacePlaceRow, 'id' | 'organization_id' | 'name' | 'type'>,
  orders: EmployeeOrderRow[],
  sessions: Array<Record<string, unknown>>,
): EmployeeWorkspacePlaceRow => {
  const activeOrder = orders.find((order) => order.place_id === place.id) ?? null
  const activeSession = sessions.find((session) => session.place_id === place.id) ?? null

  return {
    category_id: place.category_id ?? null,
    capacity: place.capacity ?? null,
    custom_type_name: place.custom_type_name ?? null,
    description: place.description ?? null,
    has_timer: place.has_timer ?? false,
    hourly_rate: place.hourly_rate ?? null,
    id: place.id,
    image_path: place.image_path ?? null,
    minimum_minutes: place.minimum_minutes ?? null,
    billing_step_minutes: place.billing_step_minutes ?? null,
    name: place.name,
    organization_id: place.organization_id,
    sort_order: place.sort_order ?? 0,
    status: place.status ?? 'active',
    type: place.type,
    workspace_x: place.workspace_x ?? null,
    workspace_y: place.workspace_y ?? null,
    workspace_w: place.workspace_w ?? null,
    workspace_h: place.workspace_h ?? null,
    active_order_id: activeOrder?.id ?? null,
    active_order_number: activeOrder?.order_number ?? null,
    active_order_opened_at: activeOrder?.opened_at ?? null,
    active_order_status: activeOrder?.status ?? null,
    active_order_total: activeOrder?.total_amount ?? null,
    active_order_item_count: 0,
    active_session_id: (activeSession?.id as string | undefined) ?? null,
    active_session_started_at: (activeSession?.started_at as string | undefined) ?? null,
    active_session_paused_at: (activeSession?.paused_at as string | undefined) ?? null,
    active_session_total_paused_seconds:
      (activeSession?.total_paused_seconds as number | undefined) ?? 0,
    active_session_hourly_rate: (activeSession?.hourly_rate_snapshot as number | undefined) ?? null,
    active_session_minimum_minutes: (activeSession?.minimum_minutes_snapshot as number | undefined) ?? null,
    active_session_billing_step_minutes:
      (activeSession?.billing_step_minutes_snapshot as number | undefined) ?? null,
    active_session_planned_minutes: (activeSession?.planned_minutes as number | undefined) ?? null,
    vip_equipment_name: place.vip_equipment_name ?? null,
    vip_equipment_time: place.vip_equipment_time ?? null,
    vip_equipment_price: place.vip_equipment_price ?? null,
  }
}

export function useEmployeeWorkspaceData(
  organizationId: string | null,
  refetchInterval: number | false = 45_000,
) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: ['employee', 'workspace', organizationId],
    refetchInterval,
    queryFn: async () => {
      const [placesResult, ordersResult, sessionsResult, comboItemsResult] = await Promise.all([
        supabase
          .from('employee_workspace_places')
          .select('*')
          .eq('organization_id', organizationId!)
          .order('sort_order', { ascending: true }),
        supabase
          .from('employee_orders')
          .select(employeeOrderSelect)
          .eq('organization_id', organizationId!)
          .in('status', ['open', 'waiting_payment'])
          .order('opened_at', { ascending: false }),
        supabase
          .from('employee_timed_sessions')
          .select('*')
          .eq('organization_id', organizationId!)
          .eq('status', 'active'),
        supabase
          .from('employee_order_items')
          .select(employeeOrderItemSelect)
          .eq('organization_id', organizationId!)
          .eq('status', 'active')
          .eq('item_type', 'combo'),
      ])

      if (ordersResult.error) throw toServerError(ordersResult.error)
      if (sessionsResult.error) throw toServerError(sessionsResult.error)
      if (comboItemsResult.error) throw toServerError(comboItemsResult.error)

      const orders = ordersResult.data as EmployeeOrderRow[]
      const sessions = sessionsResult.data ?? []
      let places = placesResult.error ? [] : (placesResult.data as EmployeeWorkspacePlaceRow[])
      const activeOrderOpenedAtByPlaceId = new Map(
        orders
          .filter((order) => order.place_id)
          .map((order) => [order.place_id!, order.opened_at]),
      )

      places = places.map((place) => ({
        ...place,
        active_order_opened_at: activeOrderOpenedAtByPlaceId.get(place.id) ?? null,
      }))

      if (!places.length) {
        const directPlacesResult = await supabase
          .from('places')
          .select(employeeWorkspacePlaceBaseSelect)
          .eq('organization_id', organizationId!)
          .eq('status', 'active')
          .order('sort_order', { ascending: true })

        if (!directPlacesResult.error) {
          places = directPlacesResult.data.map((place) => toWorkspacePlace(place, orders, sessions))
        } else if (isMissingWorkspaceLayoutColumn(directPlacesResult.error.message)) {
          const fallbackPlacesResult = await supabase
            .from('places')
            .select(
              'id,organization_id,category_id,name,type,custom_type_name,description,image_path,has_timer,hourly_rate,minimum_minutes,billing_step_minutes,capacity,sort_order,status',
            )
            .eq('organization_id', organizationId!)
            .eq('status', 'active')
            .order('sort_order', { ascending: true })

          if (fallbackPlacesResult.error) throw toServerError(fallbackPlacesResult.error)
          places = fallbackPlacesResult.data.map((place) => toWorkspacePlace(place, orders, sessions))
        } else {
          const employeePlacesResult = await supabase
            .from('employee_places')
            .select(
              'id,organization_id,category_id,name,type,custom_type_name,description,image_path,has_timer,hourly_rate,minimum_minutes,billing_step_minutes,capacity,sort_order,status',
            )
            .eq('organization_id', organizationId!)
            .order('sort_order', { ascending: true })

          if (employeePlacesResult.error) {
            const cachedPlaces = readCachedWorkspacePlaces(organizationId)
            if (cachedPlaces.length) {
              places = cachedPlaces.map((place) => toWorkspacePlace(toEmptyEmployeeWorkspacePlace(place), orders, sessions))
            } else {
              throw toServerError(placesResult.error ?? directPlacesResult.error)
            }
          } else {
            places = employeePlacesResult.data.map((place) => toWorkspacePlace(place, orders, sessions))
          }
        }
      }

      if (!places.length) {
        const cachedPlaces = readCachedWorkspacePlaces(organizationId)
        if (cachedPlaces.length) {
          places = cachedPlaces.map((place) => toWorkspacePlace(toEmptyEmployeeWorkspacePlace(place), orders, sessions))
        }
      }

      return {
        places,
        orders,
        sessions,
        comboItems: comboItemsResult.data as EmployeeOrderItemRow[],
      }
    },
  })
}

export function useEmployeeOrderItems(
  orderId: string | null,
  refetchInterval: number | false = false,
) {
  return useQuery({
    enabled: Boolean(orderId),
    queryKey: ['employee', 'order-items', orderId],
    refetchInterval,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employee_order_items')
        .select(employeeOrderItemSelect)
        .eq('order_id', orderId!)
        .order('added_at', { ascending: true })

      if (error) throw toServerError(error)
      return data as EmployeeOrderItemRow[]
    },
  })
}

export function useEmployeeOrderSessions(orderId: string | null) {
  return useQuery({
    enabled: Boolean(orderId),
    queryKey: ['employee', 'order-sessions', orderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employee_timed_sessions')
        .select('*')
        .eq('order_id', orderId!)
        .order('started_at', { ascending: true })

      if (error) throw toServerError(error)
      return data as TimedSessionRow[]
    },
  })
}

export function useEmployeeOrderMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  // Все обновления после действия идут параллельно, а не по очереди.
  const invalidate = async (orderId?: string | null) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['employee', 'workspace', organizationId] }),
      orderId ? queryClient.invalidateQueries({ queryKey: ['employee', 'order-items', orderId] }) : null,
      orderId ? queryClient.invalidateQueries({ queryKey: ['employee', 'order-sessions', orderId] }) : null,
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders', organizationId] }),
    ])
  }

  /*
   * Оптимистичное добавление позиции: строка сразу появляется в составе заказа,
   * а сумма заказа сразу пересчитывается. Сервер сохраняет позицию в фоне;
   * при ошибке кэш откатывается, а потом данные сверяются с сервером.
   */
  type OptimisticContext = {
    itemsKey: readonly unknown[]
    workspaceKey: readonly unknown[]
    previousItems: EmployeeOrderItemRow[] | undefined
    previousWorkspace: unknown
    tempId: string
    /** Set when the tap was added to an existing row (the server merges products and services). */
    mergedIntoRowId: string | null
  } | null

  // The server adds a repeated product/service to the existing active row of the order
  // (combos always get their own row), so the screen must merge the same way: otherwise
  // fast taps first show separate rows that jump together after the server answers.
  const findMergeTarget = (items: EmployeeOrderItemRow[] | undefined, preview: OrderItemPreview) => {
    if (preview.itemType === 'combo') return null
    return (items ?? [])
      .filter((row) =>
        row.status === 'active'
        && row.item_type === preview.itemType
        && (preview.itemType === 'product' ? row.product_id === preview.id : row.service_id === preview.id))
      .sort((left, right) => left.added_at.localeCompare(right.added_at))[0] ?? null
  }

  const addOptimisticItem = async (
    orderId: string,
    quantity: number,
    preview: OrderItemPreview | undefined,
  ): Promise<OptimisticContext> => {
    if (!preview) return null
    const itemsKey = ['employee', 'order-items', orderId] as const
    const workspaceKey = ['employee', 'workspace', organizationId] as const
    await Promise.all([
      queryClient.cancelQueries({ queryKey: itemsKey }),
      queryClient.cancelQueries({ queryKey: workspaceKey }),
    ])
    const previousItems = queryClient.getQueryData<EmployeeOrderItemRow[]>(itemsKey)
    const previousWorkspace = queryClient.getQueryData(workspaceKey)
    const now = new Date().toISOString()
    const tempId = `${OPTIMISTIC_ITEM_PREFIX}${crypto.randomUUID()}`
    const lineTotal = (preview.unitPrice ?? 0) * quantity
    const mergeTarget = findMergeTarget(previousItems, preview)
    const tempItem: EmployeeOrderItemRow = {
      id: tempId,
      organization_id: organizationId ?? '',
      order_id: orderId,
      item_type: preview.itemType,
      status: 'active',
      product_id: preview.itemType === 'product' ? preview.id : null,
      service_id: preview.itemType === 'service' ? preview.id : null,
      combo_id: preview.itemType === 'combo' ? preview.id : null,
      timed_session_id: null,
      name_snapshot: preview.name,
      description_snapshot: null,
      image_path_snapshot: preview.imagePath,
      quantity,
      unit_price: preview.unitPrice ?? 0,
      total_price: lineTotal,
      metadata: null,
      added_by: '',
      added_at: now,
      removed_at: null,
      removal_reason: null,
      created_at: now,
      updated_at: now,
      paid_quantity: 0,
      paid_amount: 0,
    }

    queryClient.setQueryData<EmployeeOrderItemRow[]>(itemsKey, (current) => {
      if (!mergeTarget) return [...(current ?? []), tempItem]
      return (current ?? []).map((row) => {
        if (row.id !== mergeTarget.id) return row
        const nextQuantity = Number(row.quantity) + quantity
        return {
          ...row,
          quantity: nextQuantity,
          total_price: Number(row.unit_price ?? 0) * nextQuantity,
          updated_at: now,
        }
      })
    })
    queryClient.setQueryData(workspaceKey, (current: unknown) => {
      if (!current || typeof current !== 'object') return current
      const data = current as { orders?: EmployeeOrderRow[]; places?: EmployeeWorkspacePlaceRow[] }
      return {
        ...data,
        orders: data.orders?.map((order) =>
          order.id === orderId
            ? {
                ...order,
                subtotal: (order.subtotal ?? 0) + lineTotal,
                total_amount: (order.total_amount ?? 0) + lineTotal,
                unpaid_amount: (order.unpaid_amount ?? 0) + lineTotal,
              }
            : order,
        ),
        places: data.places?.map((place) =>
          place.active_order_id === orderId
            ? {
                ...place,
                active_order_total: (place.active_order_total ?? 0) + lineTotal,
                active_order_item_count: (place.active_order_item_count ?? 0) + (mergeTarget ? 0 : 1),
              }
            : place,
        ),
      }
    })

    return { itemsKey, workspaceKey, previousItems, previousWorkspace, tempId, mergedIntoRowId: mergeTarget?.id ?? null }
  }

  const rollbackOptimisticItem = (context: OptimisticContext | undefined) => {
    if (!context) return
    // A tap merged into an existing row: restoring the old snapshot would also undo other
    // taps still in flight, so the failed one is corrected by the server refetch instead.
    if (context.mergedIntoRowId) return
    queryClient.setQueryData(context.itemsKey, context.previousItems)
    queryClient.setQueryData(context.workspaceKey, context.previousWorkspace)
  }

  const confirmOptimisticItem = (item: OrderItemRow, context: OptimisticContext | undefined) => {
    if (context) {
      const serverRow = item as unknown as EmployeeOrderItemRow
      queryClient.setQueryData<EmployeeOrderItemRow[]>(context.itemsKey, (current) => {
        if (!current) return current
        const tempRow = current.find((row) => row.id === context.tempId)
        const sameRow = current.find((row) => row.id === serverRow.id)
        const localRow = sameRow ?? tempRow
        if (!localRow) return current
        // Keep the larger quantity: later taps on this row may still be on their way.
        const quantity = Math.max(Number(serverRow.quantity), Number(localRow.quantity))
        const merged: EmployeeOrderItemRow = {
          ...serverRow,
          quantity,
          total_price: Number(serverRow.unit_price ?? 0) * quantity,
          paid_quantity: localRow.paid_quantity ?? 0,
          paid_amount: localRow.paid_amount ?? 0,
        }
        if (!sameRow && tempRow) renderKeyByItemId.set(serverRow.id, context.tempId)
        return current
          .filter((row) => !(sameRow && row.id === context.tempId))
          .map((row) => (row.id === localRow.id ? merged : row))
      })
    }
    // Сверка с сервером в фоне: кнопка не ждёт перезагрузки списков.
    void invalidate(item.order_id)
  }

  return {
    createOrder: useMutation({
      mutationFn: async ({
        placeId,
        customerLabel,
        comment,
      }: {
        placeId?: string | null
        customerLabel?: string | null
        comment?: string | null
      }) => {
        const { data, error } = await supabase.rpc('create_order', {
          target_place_id: placeId ?? null,
          target_customer_label: customerLabel ?? null,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    updateCustomerLabel: useMutation({
      mutationFn: async ({ orderId, customerLabel }: { orderId: string; customerLabel?: string | null }) => {
        // Prefer RPC which enforces access rules; if the RPC is not present (migration not applied),
        // fall back to a direct update as a best-effort (may fail due to RLS/permissions).
        try {
          const { data, error } = await supabase.rpc('update_order_customer_label', {
            target_order_id: orderId,
            target_customer_label: customerLabel ?? null,
          })
          if (error) throw toServerError(error)
          return data
        } catch (rpcErr) {
          const msg = rpcErr instanceof Error ? rpcErr.message : String(rpcErr)
          if (msg.includes('could not find function') || msg.includes('function public.update_order_customer_label')) {
            // Migration may not be applied; attempt a direct update to preserve UX.
            const { data, error } = await supabase
              .from('orders')
              .update({ customer_label: customerLabel ?? null, updated_at: new Date().toISOString() })
              .eq('id', orderId)
              .select()
              .single()

            if (error) throw toServerError(error)
            return data
          }

          throw rpcErr
        }
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    updateVipEquipment: useMutation({
      mutationFn: async ({
        placeId,
        equipmentName,
        equipmentTime,
        equipmentPrice,
      }: {
        placeId: string
        equipmentName?: string | null
        equipmentTime?: string | null
        equipmentPrice?: string | null
      }) => {
        const { data, error } = await supabase.rpc('update_place_vip_equipment', {
          target_place_id: placeId,
          target_equipment_name: equipmentName ?? null,
          target_equipment_time: equipmentTime ?? null,
          target_equipment_price: equipmentPrice ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: () => invalidate(),
    }),
    addProduct: useMutation({
      mutationFn: async ({
        orderId,
        productId,
        quantity,
      }: {
        orderId: string
        productId: string
        quantity: number
        preview?: OrderItemPreview | undefined
      }) => {
        const { data, error } = await supabase.rpc('add_product_to_order', {
          target_order_id: orderId,
          target_product_id: productId,
          target_quantity: quantity,
        })
        if (error) throw toServerError(error)
        return data
      },
      onMutate: ({ orderId, preview, quantity }) => addOptimisticItem(orderId, quantity, preview),
      onError: (_error, _variables, context) => {
        rollbackOptimisticItem(context)
      },
      onSuccess: (item, _variables, context) => confirmOptimisticItem(item, context),
      onSettled: (_item, error, { orderId }) => {
        if (error) void invalidate(orderId)
      },
    }),
    addService: useMutation({
      mutationFn: async ({
        orderId,
        serviceId,
        quantity,
      }: {
        orderId: string
        serviceId: string
        quantity: number
        preview?: OrderItemPreview | undefined
      }) => {
        const { data, error } = await supabase.rpc('add_service_to_order', {
          target_order_id: orderId,
          target_service_id: serviceId,
          target_quantity: quantity,
        })
        if (error) throw toServerError(error)
        return data
      },
      onMutate: ({ orderId, preview, quantity }) => addOptimisticItem(orderId, quantity, preview),
      onError: (_error, _variables, context) => {
        rollbackOptimisticItem(context)
      },
      onSuccess: (item, _variables, context) => confirmOptimisticItem(item, context),
      onSettled: (_item, error, { orderId }) => {
        if (error) void invalidate(orderId)
      },
    }),
    addCombo: useMutation({
      mutationFn: async ({
        orderId,
        comboId,
        quantity,
      }: {
        orderId: string
        comboId: string
        quantity: number
        preview?: OrderItemPreview | undefined
      }) => {
        const { data, error } = await supabase.rpc('add_combo_to_order', {
          target_order_id: orderId,
          target_combo_id: comboId,
          target_quantity: quantity,
        })
        if (error) throw toServerError(error)
        return data
      },
      onMutate: ({ orderId, preview, quantity }) => addOptimisticItem(orderId, quantity, preview),
      onError: (_error, _variables, context) => {
        rollbackOptimisticItem(context)
      },
      onSuccess: (item, _variables, context) => confirmOptimisticItem(item, context),
      onSettled: (_item, error, { orderId }) => {
        if (error) void invalidate(orderId)
      },
    }),
    startSession: useMutation({
      mutationFn: async ({
        placeId,
        orderId,
        plannedMinutes,
      }: {
        placeId: string
        orderId?: string | null
        plannedMinutes?: number | null
      }) => {
        const { data, error } = await supabase.rpc('start_timed_session', {
          target_place_id: placeId,
          target_order_id: orderId ?? null,
          target_planned_minutes: plannedMinutes ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (session) => invalidate(session.order_id),
    }),
    extendSessionPlan: useMutation({
      mutationFn: async ({
        sessionId,
        addedMinutes,
      }: {
        sessionId: string
        addedMinutes: number
      }) => {
        const { data, error } = await supabase.rpc('extend_timed_session_plan', {
          target_session_id: sessionId,
          target_added_minutes: addedMinutes,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (session) => invalidate(session.order_id),
    }),
    completeSession: useMutation({
      mutationFn: async (sessionId: string) => {
        const { data, error } = await supabase.rpc('complete_timed_session', {
          target_session_id: sessionId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (session) => invalidate(session.order_id),
    }),
    transferOrder: useMutation({
      mutationFn: async ({ orderId, placeId }: { orderId: string; placeId: string }) => {
        const { data, error } = await supabase.rpc('transfer_open_order_to_place', {
          target_order_id: orderId,
          target_place_id: placeId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: async (order, { orderId }) => {
        await invalidate(orderId)
        if (order.id !== orderId) await invalidate(order.id)
      },
    }),
    mergeOrderIntoOrder: useMutation({
      mutationFn: async ({
        orderId,
        destinationOrderId,
      }: {
        orderId: string
        destinationOrderId: string
      }) => {
        const { data, error } = await supabase.rpc('merge_open_order_into_unplaced_order', {
          source_order_id: orderId,
          destination_order_id: destinationOrderId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: async (order, { orderId }) => {
        await invalidate(orderId)
        if (order.id !== orderId) await invalidate(order.id)
      },
    }),
    pauseSession: useMutation({
      mutationFn: async (sessionId: string) => {
        const { data, error } = await supabase.rpc('pause_timed_session', {
          target_session_id: sessionId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (session) => invalidate(session.order_id),
    }),
    resumeSession: useMutation({
      mutationFn: async (sessionId: string) => {
        const { data, error } = await supabase.rpc('resume_timed_session', {
          target_session_id: sessionId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (session) => invalidate(session.order_id),
    }),
    waitPayment: useMutation({
      mutationFn: async (orderId: string) => {
        const { data, error } = await supabase.rpc('set_order_waiting_payment', {
          target_order_id: orderId,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    prepayOrder: useMutation({
      mutationFn: async ({ orderId, method }: { orderId: string; method: PaymentMethod }) => {
        const { data, error } = await supabase.rpc('record_order_prepayment', {
          target_order_id: orderId,
          target_method: method,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    payItems: useMutation({
      mutationFn: async ({
        orderId,
        items,
        method,
      }: {
        orderId: string
        items: Array<{ order_item_id: string; quantity: number }>
        method: PaymentMethod
      }) => {
        const { data, error } = await supabase.rpc('pay_order_items', {
          target_order_id: orderId,
          target_items: items,
          target_method: method,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    completePayment: useMutation({
      mutationFn: async ({
        orderId,
        method,
        comment,
      }: {
        orderId: string
        method: PaymentMethod
        comment?: string | null
      }) => {
        const { data, error } = await supabase.rpc('complete_order_payment', {
          target_order_id: orderId,
          target_method: method,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    completePaymentWithTip: useMutation({
      mutationFn: async ({
        orderId,
        method,
        tipAmount,
        comment,
      }: {
        orderId: string
        method: PaymentMethod
        tipAmount: number
        comment?: string | null
      }) => {
        const { data, error } = await supabase.rpc('complete_order_payment_with_tip', {
          target_order_id: orderId,
          target_method: method,
          target_tip_amount: tipAmount,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    completeSplitPayment: useMutation({
      mutationFn: async ({
        orderId,
        cashAmount,
        cardAmount,
        tipAmount,
        comment,
      }: {
        orderId: string
        cashAmount: number
        cardAmount: number
        tipAmount: number
        comment?: string | null
      }) => {
        const { data, error } = await supabase.rpc('complete_order_split_payment_with_tip', {
          target_order_id: orderId,
          target_cash_amount: cashAmount,
          target_card_amount: cardAmount,
          target_tip_amount: tipAmount,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    refusePayment: useMutation({
      mutationFn: async ({ orderId, comment }: { orderId: string; comment: string }) => {
        const { data, error } = await supabase.rpc('mark_order_payment_refused', {
          target_order_id: orderId,
          target_comment: comment,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    completeEmptyOrder: useMutation({
      mutationFn: async ({ orderId, comment }: { orderId: string; comment?: string | null }) => {
        const { data, error } = await supabase.rpc('complete_empty_order', {
          target_order_id: orderId,
          target_comment: comment ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    cancelOrder: useMutation({
      mutationFn: async ({ orderId, reason }: { orderId: string; reason: string }) => {
        const { data, error } = await supabase.rpc('cancel_order', {
          target_order_id: orderId,
          target_reason: reason,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (order) => invalidate(order.id),
    }),
    requestAdjustment: useMutation({
      mutationFn: async ({
        orderId,
        orderItemId,
        requestType,
        reason,
        requestedQuantity,
      }: {
        orderId: string
        orderItemId?: string | null
        requestType: AdjustmentRequestType
        reason: string
        requestedQuantity?: number | null
      }) => {
        const { data, error } = await supabase.rpc('request_order_adjustment', {
          target_order_id: orderId,
          target_order_item_id: orderItemId ?? null,
          target_request_type: requestType,
          target_reason: reason,
          target_requested_quantity: requestedQuantity ?? null,
        })
        if (error) throw toServerError(error)
        return data
      },
      onSuccess: (request) => invalidate(request.order_id),
    }),
  }
}

export const orderStatusLabel: Record<string, string> = {
  open: 'Открыт',
  waiting_payment: 'Ожидает оплату',
  paid: 'Оплачен',
  unpaid: 'Не оплачен',
  payment_refused: 'Отказ от оплаты',
  moved: 'order.status.moved',
  cancelled: 'Отменен',
}
