alter table public.work_audio_share_links
  add column if not exists token_ciphertext text;

revoke select on table public.work_audio_share_links from authenticated;
grant select (
  id,
  studio_id,
  work_id,
  created_at,
  revoked_at,
  allow_downloads
) on table public.work_audio_share_links to authenticated;

comment on column public.work_audio_share_links.token_ciphertext is
  'AES-256-GCM encrypted bearer token. Only the server can decrypt it; never expose this column through the client API.';
