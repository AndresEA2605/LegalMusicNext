-- Diagnóstico para alertas "Memory commitment" de Supabase.
--
-- Ejecutar en el SQL Editor del proyecto (Dashboard → SQL Editor).
-- Committed_AS y CommitLimit son métricas del kernel Linux y no están
-- expuestas por SQL; se leen en Reports → Database → Memory commitment.
-- Las consultas siguientes muestran los dos factores que sí controla la app:
-- número de conexiones/transacciones abiertas y consultas que reservan memoria.

-- 1. Configuración relevante del servidor y de los roles de API.
select name, setting, unit, source
from pg_settings
where name in ('max_connections', 'shared_buffers', 'work_mem', 'jit', 'statement_timeout')
order by name;

select r.rolname, c.setconfig
from pg_db_role_setting s
join pg_roles r on r.oid = s.setrole
cross join lateral unnest(s.setconfig) as c(setconfig)
where r.rolname in ('authenticator', 'authenticated', 'anon', 'service_role')
order by r.rolname, c.setconfig;

-- 2. Conexiones actuales agrupadas. Un pico de conexiones es la causa más
--    habitual de un Committed_AS alto en instancias pequeñas.
select
  coalesce(application_name, '') as application_name,
  coalesce(backend_type, '') as backend_type,
  coalesce(state, '') as state,
  count(*) as connections,
  count(*) filter (where state = 'idle in transaction') as idle_in_transaction,
  count(*) filter (where state = 'active') as active
from pg_stat_activity
where datname = current_database()
group by 1, 2, 3
order by connections desc;

-- 3. Transacciones abiertas durante demasiado tiempo.
select pid, usename, application_name, state,
  now() - xact_start as transaction_age,
  now() - state_change as state_age,
  left(query, 160) as query
from pg_stat_activity
where datname = current_database()
  and xact_start is not null
  and now() - xact_start > interval '30 seconds'
order by xact_start;

-- 4. Consultas que más tiempo consume. Requiere la extensión
--    pg_stat_statements (habilitada por defecto en Supabase).
select
  round(total_exec_time::numeric, 1) as total_exec_ms,
  calls,
  round(mean_exec_time::numeric, 2) as mean_exec_ms,
  rows,
  shared_blks_read,
  shared_blks_written,
  temp_blks_written,
  left(query, 220) as query
from pg_stat_statements
where query not ilike '%pg_stat_statements%'
order by total_exec_time desc
limit 20;

-- 5. Tablas e índices: tamaño, filas estimadas y uso. Si una consulta
--    frecuente aparece con seq_scan alto, falta un índice para su filtro.
select
  relname as table_name,
  n_live_tup as estimated_rows,
  pg_size_pretty(pg_total_relation_size(relid)) as total_size,
  seq_scan,
  idx_scan,
  n_tup_ins,
  n_tup_upd,
  n_tup_del
from pg_stat_user_tables
order by pg_total_relation_size(relid) desc;

select
  relname as table_name,
  indexrelname as index_name,
  idx_scan,
  pg_size_pretty(pg_relation_size(indexrelid)) as index_size
from pg_stat_user_indexes
order by idx_scan asc, pg_relation_size(indexrelid) desc
limit 30;
