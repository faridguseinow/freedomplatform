-- Speed up the admin activity log.
--
-- The RLS policies on audit_logs / finance_audit_logs called
-- is_organization_admin(organization_id) once PER ROW (~0.3 ms each), so
-- reading the latest 500 entries spent ~170 ms per table on access checks
-- alone (the query itself takes <1 ms).
--
-- Same rewrite as 202611290002_fast_view_access_checks: the check depends only
-- on organization_id, so it runs once per organization instead of per row.
-- is_platform_owner() is wrapped in a sub-select so it is evaluated once.
-- Access rules are unchanged.

drop policy if exists "Audit logs readable by platform owners and organization admins" on public.audit_logs;
create policy "Audit logs readable by platform owners and organization admins"
  on public.audit_logs
  for select
  to authenticated
  using (
    (select public.is_platform_owner())
    or organization_id in (
      select org_scope.id from public.organizations org_scope
      where public.is_organization_admin(org_scope.id)
    )
  );

drop policy if exists "Finance audit readable by finance roles" on public.finance_audit_logs;
create policy "Finance audit readable by finance roles"
  on public.finance_audit_logs
  for select
  to authenticated
  using (
    (select public.is_platform_owner())
    or organization_id in (
      select org_scope.id from public.organizations org_scope
      where public.is_organization_admin(org_scope.id)
    )
  );

-- Permissive policies are OR-ed, so this one is also evaluated on SELECT.
drop policy if exists "Finance audit writable through RPC" on public.finance_audit_logs;
create policy "Finance audit writable through RPC"
  on public.finance_audit_logs
  for all
  to authenticated
  using (
    (select public.is_platform_owner())
    or organization_id in (
      select org_scope.id from public.organizations org_scope
      where public.is_organization_admin(org_scope.id)
    )
  )
  with check (
    (select public.is_platform_owner())
    or organization_id in (
      select org_scope.id from public.organizations org_scope
      where public.is_organization_admin(org_scope.id)
    )
  );

-- "Latest entries of one organization" without scanning other organizations' rows.
create index if not exists audit_logs_organization_created_idx
  on public.audit_logs (organization_id, created_at desc);
create index if not exists finance_audit_logs_organization_created_idx
  on public.finance_audit_logs (organization_id, created_at desc);
