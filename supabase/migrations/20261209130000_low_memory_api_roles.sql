begin;

-- Segunda pasada de guardrails de memoria para el plan Free (Nano, 512 MB).
--
-- La migración anterior fijó work_mem = 4MB por rol, pero el valor por defecto
-- del servidor era 2184kB: en la práctica ese cambio subió el consumo por
-- backend. Aquí se baja a 1MB, suficiente para una base de ~15 MB cuyos
-- listados ya están cubiertos por índices. temp_buffers y hash_mem_multiplier
-- se reducen para que cada sesión de API reserve menos memoria al ordenar o
-- hashear, y se desactiva el paralelismo por consulta: en una base tan pequeña
-- los workers paralelos solo añaden procesos y memoria comprometida.

alter role authenticator set work_mem = '1MB';
alter role authenticated set work_mem = '1MB';
alter role anon set work_mem = '1MB';
alter role service_role set work_mem = '1MB';

alter role authenticator set temp_buffers = '1MB';
alter role authenticated set temp_buffers = '1MB';
alter role anon set temp_buffers = '1MB';
alter role service_role set temp_buffers = '1MB';

alter role authenticator set hash_mem_multiplier = 1;
alter role authenticated set hash_mem_multiplier = 1;
alter role anon set hash_mem_multiplier = 1;
alter role service_role set hash_mem_multiplier = 1;

alter role authenticator set max_parallel_workers_per_gather = 0;
alter role authenticated set max_parallel_workers_per_gather = 0;
alter role anon set max_parallel_workers_per_gather = 0;
alter role service_role set max_parallel_workers_per_gather = 0;

commit;
