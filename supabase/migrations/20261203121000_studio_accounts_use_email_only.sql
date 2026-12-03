alter table public.user_profiles
  alter column username drop not null;

update public.user_profiles
set username = null
where account_type = 'studio_manager';

alter table public.user_profiles
  add constraint user_profiles_username_by_account_type_check
  check (
    (account_type = 'collaborator' and username is not null)
    or (account_type = 'studio_manager' and username is null)
  );

create or replace function private.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  requested_username text := nullif(lower(trim(coalesce(new.raw_user_meta_data ->> 'username', ''))), '');
  requested_type text := coalesce(new.raw_user_meta_data ->> 'account_type', 'studio_manager');
begin
  if requested_type not in ('studio_manager', 'collaborator') then
    raise exception 'Tipo de cuenta inválido.' using errcode = '22023';
  end if;
  if requested_type = 'collaborator' then
    if requested_username is null or requested_username !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
      raise exception 'El usuario colaborador debe tener entre 3 y 30 caracteres válidos.' using errcode = '22023';
    end if;
  else
    requested_username := null;
  end if;

  insert into public.user_profiles (user_id, username, account_type)
  values (new.id, requested_username, requested_type);
  return new;
end;
$$;
