-- Speed up security-definer views.
--
-- The views filtered rows with is_organization_member(x.organization_id) /
-- is_organization_admin(x.organization_id). Because the views are
-- security_barrier, that check ran once PER ROW (~0.3-1 ms each), so the
-- employee workspace queries grew with history: employee_order_items took
-- ~8.4 s and hit the 8 s statement timeout.
--
-- The check depends only on organization_id, so it is rewritten as
--   x.organization_id IN (SELECT id FROM organizations WHERE is_...(id))
-- which runs the check once per organization. Access rules are unchanged.

do $$
declare
  view_name text;
  view_sql text;
  new_sql text;
  view_options text;
begin
  foreach view_name in array array[
    'employee_order_items',
    'employee_orders',
    'employee_timed_sessions',
    'employee_current_shift_view',
    'employee_places',
    'employee_workspace_places',
    'employee_products',
    'employee_services',
    'employee_combos',
    'employee_categories',
    'combo_availability',
    'order_financial_summary',
    'admin_shift_reports',
    'admin_operational_day_reports',
    'product_stock_balances'
  ]
  loop
    select pg_get_viewdef(c.oid), coalesce(array_to_string(c.reloptions, ', '), '')
    into view_sql, view_options
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = view_name and c.relkind = 'v';

    if view_sql is null then
      raise notice 'View % not found, skipped', view_name;
      continue;
    end if;

    new_sql := regexp_replace(
      view_sql,
      '(is_organization_member|is_organization_admin)\(((?:[a-z_]+\.)?organization_id)\)',
      '(\2 IN (SELECT org_scope.id FROM organizations org_scope WHERE \1(org_scope.id)))',
      'g'
    );

    if new_sql = view_sql then
      raise notice 'View % has no per-row access check, skipped', view_name;
      continue;
    end if;

    execute format(
      'create or replace view public.%I %s as %s',
      view_name,
      case when view_options = '' then '' else 'with (' || view_options || ')' end,
      rtrim(new_sql, ';')
    );
  end loop;
end;
$$;
