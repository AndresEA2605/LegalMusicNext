-- Recuperada del historial remoto: se aplicó directamente en el proyecto sin
-- registrarse en el repositorio local.
alter table public.works
  add column if not exists allow_downloads boolean not null default false,
  add column if not exists audio_drive_url text;
