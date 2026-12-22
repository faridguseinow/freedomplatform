import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toServerError } from '../../../lib/errors/serverErrors'
import { supabase } from '../../../lib/supabase/client'
import type { PublicMenuItemRow } from '../../../lib/supabase/database.types'

export type MenuItemRef = Pick<PublicMenuItemRow, 'item_id' | 'item_kind'>
export type MenuItemPatch = Partial<Pick<PublicMenuItemRow, 'description' | 'is_featured' | 'is_visible' | 'title'>>

const settingsKey = (organizationId: string | null) => ['admin', 'online-menu', 'settings', organizationId] as const
const itemsKey = (organizationId: string | null) => ['admin', 'online-menu', 'items', organizationId] as const

const itemSelect = 'organization_id,item_kind,item_id,is_visible,is_featured,title,description,updated_at'

export function useOnlineMenuSettings(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: settingsKey(organizationId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('organization_public_menus')
        .select('organization_id,is_enabled,is_published,tagline,created_at,updated_at')
        .eq('organization_id', organizationId!)
        .maybeSingle()
      if (error) throw toServerError(error)
      return data
    },
  })
}

/** Правки администратора поверх каталога; у позиций без правок строки нет. */
export function useOnlineMenuItems(organizationId: string | null) {
  return useQuery({
    enabled: Boolean(organizationId),
    queryKey: itemsKey(organizationId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('public_menu_items')
        .select(itemSelect)
        .eq('organization_id', organizationId!)
      if (error) throw toServerError(error)
      return data
    },
  })
}

export function useOnlineMenuMutations(organizationId: string | null) {
  const queryClient = useQueryClient()
  const invalidateSettings = () => queryClient.invalidateQueries({ queryKey: settingsKey(organizationId) })

  return {
    setEnabled: useMutation({
      mutationFn: async (enabled: boolean) => {
        const { error } = await supabase.rpc('set_public_menu_enabled', {
          target_organization_id: organizationId!,
          target_enabled: enabled,
        })
        if (error) throw toServerError(error)
      },
      onSuccess: invalidateSettings,
    }),
    saveSettings: useMutation({
      mutationFn: async ({ published, tagline }: { published: boolean; tagline: string | null }) => {
        const { error } = await supabase.rpc('update_public_menu_settings', {
          target_organization_id: organizationId!,
          target_published: published,
          target_tagline: tagline,
        })
        if (error) throw toServerError(error)
      },
      onSuccess: invalidateSettings,
    }),
    saveItem: useMutation({
      mutationFn: async ({ item, patch }: { item: MenuItemRef; patch: MenuItemPatch }) => {
        const { error } = await supabase.from('public_menu_items').upsert(
          {
            item_id: item.item_id,
            item_kind: item.item_kind,
            organization_id: organizationId!,
            updated_at: new Date().toISOString(),
            ...patch,
          },
          { onConflict: 'organization_id,item_kind,item_id' },
        )
        if (error) throw toServerError(error)
      },
      // Переключатель срабатывает сразу; при ошибке список возвращается к данным сервера.
      onMutate: async ({ item, patch }) => {
        await queryClient.cancelQueries({ queryKey: itemsKey(organizationId) })
        queryClient.setQueryData<PublicMenuItemRow[]>(itemsKey(organizationId), (rows = []) => {
          const isSame = (row: PublicMenuItemRow) => row.item_id === item.item_id && row.item_kind === item.item_kind
          const current = rows.find(isSame) ?? {
            ...item,
            description: null,
            is_featured: false,
            is_visible: null,
            organization_id: organizationId!,
            title: null,
            updated_at: '',
          }
          return [...rows.filter((row) => !isSame(row)), { ...current, ...patch }]
        })
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: itemsKey(organizationId) }),
    }),
  }
}
