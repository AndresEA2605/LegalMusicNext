-- Endurece studio_integrations (secretos de proveedor solo via service_role)
-- y alinea file_payments para aislar cuentas colaboradoras de comprobantes de otros contratos.

alter table public.studio_integrations enable row level security;

drop policy if exists "studio_integrations_select_own" on public.studio_integrations;
drop policy if exists "studio_integrations_write_own" on public.studio_integrations;

revoke all on table public.studio_integrations from anon, authenticated;
grant all on table public.studio_integrations to service_role;

drop policy if exists file_payments_member_read on public.file_payments;
create policy file_payments_member_read on public.file_payments
  for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']));

drop trigger if exists file_payments_prevent_scope_change on public.file_payments;
create trigger file_payments_prevent_scope_change
  before update on public.file_payments
  for each row execute function private.prevent_scope_change();
