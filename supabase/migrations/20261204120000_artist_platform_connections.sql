create table public.artist_platform_connections (
  studio_id uuid not null,
  person_id uuid not null,
  platform text not null check (platform in ('youtube')),
  external_account_id text not null,
  account_name text not null,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  access_token_expires_at timestamptz not null,
  scopes text[] not null default '{}',
  connected_by uuid not null references auth.users(id) on delete restrict,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (studio_id, person_id, platform),
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete cascade
);

alter table public.artist_platform_connections enable row level security;
revoke all on table public.artist_platform_connections from anon, authenticated;
grant all on table public.artist_platform_connections to service_role;
