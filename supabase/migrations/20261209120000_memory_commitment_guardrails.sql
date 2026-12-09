begin;

-- Guardrails for Supabase "Memory commitment" alerts.
--
-- Committed_AS grows with every Postgres backend and with every sort/hash node
-- that reserves work_mem. On small compute tiers the platform baseline plus a
-- connection burst can cross 90% of (RAM + swap) even when the database is
-- small. These settings cap the per-operation allocations made by API sessions
-- without changing query results.

alter role authenticator set work_mem = '4MB';
alter role authenticated set work_mem = '4MB';
alter role anon set work_mem = '4MB';
alter role service_role set work_mem = '4MB';

alter role authenticator set jit = off;
alter role authenticated set jit = off;
alter role anon set jit = off;
alter role service_role set jit = off;

alter role authenticator set idle_in_transaction_session_timeout = '15s';
alter role authenticated set idle_in_transaction_session_timeout = '15s';
alter role anon set idle_in_transaction_session_timeout = '15s';
alter role service_role set idle_in_transaction_session_timeout = '15s';

-- No se toca statement_timeout: Supabase ya limita las sesiones de API y un
-- valor más alto permitiría que una consulta retuviera work_mem por más tiempo.

-- Indexes for the list/aggregate paths used by the web client. They avoid
-- sequential scans and in-memory sorts that reserve work_mem and raise the
-- instance's committed memory.
create index if not exists user_profiles_account_created_idx
  on public.user_profiles (account_type, created_at desc, user_id);

create index if not exists studios_created_idx
  on public.studios (created_at desc, id);

create index if not exists studio_memberships_studio_status_idx
  on public.studio_memberships (studio_id, status, user_id);

create index if not exists events_studio_date_show_idx
  on public.events (studio_id, event_date, show_time, id);

create index if not exists payments_studio_due_all_idx
  on public.payments (studio_id, due_date, id);

-- work_participants, contract_works y event_works ya tienen un índice único o
-- una clave primaria con el mismo prefijo, así que no se duplican aquí.

create index if not exists work_audio_share_links_work_idx
  on public.work_audio_share_links (studio_id, work_id, created_at desc)
  where revoked_at is null;

-- Admin directory: replace one Auth Admin request per artist with a single
-- service-role query. A page of 50 artists used to open 50 concurrent Auth
-- Admin calls, which is exactly the connection burst that memory commitment
-- warnings describe.
create or replace function public.get_platform_admin_user_contacts(p_user_ids uuid[])
returns table (user_id uuid, email text, banned_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select users.id, users.email::text, users.banned_until
  from auth.users as users
  where users.id = any (p_user_ids);
$$;

revoke all on function public.get_platform_admin_user_contacts(uuid[]) from public, anon, authenticated;
grant execute on function public.get_platform_admin_user_contacts(uuid[]) to service_role;

-- Refresh planner statistics for the tables touched by the new indexes.
analyze public.user_profiles;
analyze public.studios;
analyze public.studio_memberships;
analyze public.events;
analyze public.payments;
analyze public.work_participants;
analyze public.contract_works;
analyze public.event_works;
analyze public.work_audio_share_links;

commit;
