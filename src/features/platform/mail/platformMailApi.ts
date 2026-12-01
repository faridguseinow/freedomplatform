import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toServerError } from '../../../lib/errors/serverErrors'
import { supabase } from '../../../lib/supabase/client'
import type {
  PlatformEmailCountsRow,
  PlatformEmailDirection,
  PlatformEmailListRow,
  PlatformEmailRow,
} from '../../../lib/supabase/database.types'

const PAGE_SIZE = 40
const REFRESH_MS = 30_000

export const platformMailKeys = {
  all: ['platform', 'mail'] as const,
  list: (direction: PlatformEmailDirection | null, search: string) =>
    ['platform', 'mail', 'list', direction ?? 'all', search] as const,
  counts: ['platform', 'mail', 'counts'] as const,
  detail: (id: string) => ['platform', 'mail', 'detail', id] as const,
}

export function usePlatformEmails(direction: PlatformEmailDirection | null, search: string) {
  return useInfiniteQuery({
    queryKey: platformMailKeys.list(direction, search),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc('platform_list_emails', {
        p_direction: direction,
        p_search: search || null,
        p_limit: PAGE_SIZE,
        p_before: pageParam,
      })
      if (error) throw toServerError(error)
      return (data ?? []) as PlatformEmailListRow[]
    },
    getNextPageParam: (lastPage) =>
      lastPage.length === PAGE_SIZE ? (lastPage[lastPage.length - 1]?.created_at ?? null) : null,
    refetchInterval: REFRESH_MS,
  })
}

export function usePlatformEmailCounts() {
  return useQuery({
    queryKey: platformMailKeys.counts,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('platform_email_counts')
      if (error) throw toServerError(error)
      const row = (data as PlatformEmailCountsRow[] | null)?.[0]
      return {
        inboundUnread: Number(row?.inbound_unread ?? 0),
        inboundTotal: Number(row?.inbound_total ?? 0),
        outboundTotal: Number(row?.outbound_total ?? 0),
        outboundProblems: Number(row?.outbound_problems ?? 0),
      }
    },
    refetchInterval: REFRESH_MS,
  })
}

export function usePlatformEmail(id: string | null) {
  return useQuery({
    enabled: Boolean(id),
    queryKey: platformMailKeys.detail(id ?? ''),
    queryFn: async () => {
      const { data, error } = await supabase.from('platform_emails').select('*').eq('id', id ?? '').maybeSingle()
      if (error) throw toServerError(error)
      return data as PlatformEmailRow | null
    },
  })
}

export function useMarkPlatformEmailRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, read }: { id: string; read: boolean }) => {
      const { error } = await supabase.rpc('platform_mark_email_read', { p_email_id: id, p_read: read })
      if (error) throw toServerError(error)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: platformMailKeys.all }),
  })
}
