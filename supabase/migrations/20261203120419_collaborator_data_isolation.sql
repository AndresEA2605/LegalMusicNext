do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'people', 'works', 'work_participants', 'contracts', 'contract_works', 'events',
    'event_works', 'riders', 'rider_microphones', 'files', 'file_contracts', 'file_works', 'file_events'
  ] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_member_read', table_name);
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.has_studio_role(studio_id, array[''owner'', ''admin'', ''production'', ''finance'', ''technical'', ''viewer'']))',
      table_name || '_member_read', table_name
    );
  end loop;
end;
$$;

drop policy payments_member_read on public.payments;
create policy payments_member_read on public.payments for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']));
