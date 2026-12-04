alter table public.studios
  add column description text not null default '' check (length(description) <= 500),
  add column brand_logo_path text,
  add column brand_primary_color text not null default '#d8ff45'
    check (brand_primary_color ~ '^#[0-9a-fA-F]{6}$'),
  add column brand_accent_color text not null default '#191d18'
    check (brand_accent_color ~ '^#[0-9a-fA-F]{6}$'),
  add column contact_email text not null default '' check (length(contact_email) <= 320),
  add column contact_phone text not null default '' check (length(contact_phone) <= 40),
  add column website_url text not null default '' check (length(website_url) <= 2048),
  add column instagram_url text not null default '' check (length(instagram_url) <= 2048),
  add column youtube_url text not null default '' check (length(youtube_url) <= 2048),
  add column spotify_url text not null default '' check (length(spotify_url) <= 2048);

grant update (
  name,
  description,
  brand_logo_path,
  brand_primary_color,
  brand_accent_color,
  contact_email,
  contact_phone,
  website_url,
  instagram_url,
  youtube_url,
  spotify_url
) on public.studios to authenticated;

create policy studios_admin_update on public.studios
  for update to authenticated
  using (private.has_studio_role(id, array['owner', 'admin']))
  with check (private.has_studio_role(id, array['owner', 'admin']));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'studio-brand-assets',
  'studio-brand-assets',
  true,
  3145728,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy studio_brand_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'studio-brand-assets'
    and private.has_studio_role_path(
      (storage.foldername(name))[1],
      array['owner', 'admin']
    )
  );

create policy studio_brand_assets_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'studio-brand-assets'
    and private.has_studio_role_path(
      (storage.foldername(name))[1],
      array['owner', 'admin']
    )
  );
