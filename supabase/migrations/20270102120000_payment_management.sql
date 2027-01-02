-- Gestión completa de cuotas: registrar pago con soporte, reabrir, editar/reprogramar
-- y adjuntar comprobantes privados. Todas las operaciones validan rol en la base
-- y el trigger de auditoría existente registra los campos modificados.

create or replace function public.record_payment(
  p_payment_id uuid,
  p_paid_at date default null,
  p_method text default null,
  p_reference text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para registrar un pago.' using errcode = '42501';
  end if;

  select * into v_payment from public.payments where id = p_payment_id;
  if not found then
    raise exception 'No encontramos la cuota indicada.' using errcode = 'P0002';
  end if;
  if not private.has_studio_role(v_payment.studio_id, array['owner', 'admin', 'finance']) then
    raise exception 'Tu rol no permite registrar pagos en este estudio.' using errcode = '42501';
  end if;
  if v_payment.status not in ('pending', 'overdue') then
    raise exception 'Solo puedes registrar el pago de cuotas pendientes o vencidas.' using errcode = '22023';
  end if;
  if p_paid_at is not null and p_paid_at > current_date then
    raise exception 'La fecha de pago no puede estar en el futuro.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_method, ''))) > 80 then
    raise exception 'El método de pago no puede superar 80 caracteres.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reference, ''))) > 240 then
    raise exception 'La referencia de pago no puede superar 240 caracteres.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_notes, ''))) > 2000 then
    raise exception 'Las notas del pago no pueden superar 2000 caracteres.' using errcode = '22023';
  end if;

  update public.payments
  set
    status = 'paid',
    paid_at = coalesce(p_paid_at::timestamptz, now()),
    payment_method = coalesce(nullif(btrim(p_method), ''), payment_method),
    payment_reference = coalesce(nullif(btrim(p_reference), ''), payment_reference),
    notes = coalesce(nullif(btrim(p_notes), ''), notes)
  where studio_id = v_payment.studio_id and id = v_payment.id
  returning * into v_payment;

  return jsonb_build_object(
    'id', v_payment.id,
    'status', v_payment.status,
    'paid_at', v_payment.paid_at,
    'payment_method', v_payment.payment_method,
    'payment_reference', v_payment.payment_reference,
    'notes', v_payment.notes
  );
end;
$$;

create or replace function public.reopen_payment(p_payment_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para reabrir una cuota.' using errcode = '42501';
  end if;

  select * into v_payment from public.payments where id = p_payment_id;
  if not found then
    raise exception 'No encontramos la cuota indicada.' using errcode = 'P0002';
  end if;
  if not private.has_studio_role(v_payment.studio_id, array['owner', 'admin', 'finance']) then
    raise exception 'Tu rol no permite reabrir cuotas en este estudio.' using errcode = '42501';
  end if;
  if v_payment.status <> 'paid' then
    raise exception 'Solo puedes reabrir cuotas pagadas.' using errcode = '22023';
  end if;

  update public.payments
  set
    status = case when due_date < current_date then 'overdue' else 'pending' end,
    paid_at = null
  where studio_id = v_payment.studio_id and id = v_payment.id
  returning * into v_payment;

  return jsonb_build_object(
    'id', v_payment.id,
    'status', v_payment.status,
    'paid_at', v_payment.paid_at
  );
end;
$$;

create or replace function public.update_payment_installment(
  p_payment_id uuid,
  p_concept text,
  p_amount_minor bigint,
  p_due_date date
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
  v_schedule_total bigint;
  v_contract_amount bigint;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para editar una cuota.' using errcode = '42501';
  end if;

  select * into v_payment from public.payments where id = p_payment_id;
  if not found then
    raise exception 'No encontramos la cuota indicada.' using errcode = 'P0002';
  end if;
  if not private.has_studio_role(v_payment.studio_id, array['owner', 'admin', 'finance']) then
    raise exception 'Tu rol no permite editar cuotas en este estudio.' using errcode = '42501';
  end if;
  if v_payment.status not in ('pending', 'overdue') then
    raise exception 'Solo puedes editar cuotas pendientes o vencidas. Reabre la cuota si ya está pagada.' using errcode = '22023';
  end if;
  if p_concept is null or length(btrim(p_concept)) not between 1 and 240 then
    raise exception 'El concepto debe tener entre 1 y 240 caracteres.' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'El valor de la cuota debe ser mayor que cero.' using errcode = '22023';
  end if;
  if p_due_date is null then
    raise exception 'Selecciona una fecha de vencimiento válida.' using errcode = '22023';
  end if;

  update public.payments
  set
    concept = btrim(p_concept),
    amount_minor = p_amount_minor,
    due_date = p_due_date,
    status = case when p_due_date < current_date then 'overdue' else 'pending' end
  where studio_id = v_payment.studio_id and id = v_payment.id
  returning * into v_payment;

  select coalesce(sum(amount_minor), 0) into v_schedule_total
  from public.payments
  where studio_id = v_payment.studio_id
    and contract_id = v_payment.contract_id
    and status <> 'cancelled';

  select amount_minor into v_contract_amount
  from public.contracts
  where studio_id = v_payment.studio_id and id = v_payment.contract_id;

  return jsonb_build_object(
    'payment', jsonb_build_object(
      'id', v_payment.id,
      'concept', v_payment.concept,
      'amount_minor', v_payment.amount_minor,
      'due_date', v_payment.due_date,
      'status', v_payment.status
    ),
    'schedule_total_minor', v_schedule_total,
    'contract_amount_minor', v_contract_amount
  );
end;
$$;

revoke all on function public.record_payment(uuid, date, text, text, text) from public, anon;
revoke all on function public.reopen_payment(uuid) from public, anon;
revoke all on function public.update_payment_installment(uuid, text, bigint, date) from public, anon;
grant execute on function public.record_payment(uuid, date, text, text, text) to authenticated;
grant execute on function public.reopen_payment(uuid) to authenticated;
grant execute on function public.update_payment_installment(uuid, text, bigint, date) to authenticated;

-- Comprobantes de pago: reutiliza el bucket privado y la tabla files existente.
create table if not exists public.file_payments (
  studio_id uuid not null,
  file_id uuid not null,
  payment_id uuid not null,
  primary key (studio_id, file_id, payment_id),
  foreign key (studio_id, file_id) references public.files(studio_id, id) on delete cascade,
  foreign key (studio_id, payment_id) references public.payments(studio_id, id) on delete cascade
);
create index if not exists file_payments_payment_idx on public.file_payments (studio_id, payment_id, file_id);

alter table public.file_payments enable row level security;
revoke all on table public.file_payments from anon, authenticated;
grant select, insert, update, delete on public.file_payments to authenticated;

drop policy if exists file_payments_member_read on public.file_payments;
create policy file_payments_member_read on public.file_payments for select to authenticated
  using (private.is_studio_member(studio_id));
drop policy if exists file_payments_finance_insert on public.file_payments;
create policy file_payments_finance_insert on public.file_payments for insert to authenticated
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']));
drop policy if exists file_payments_finance_update on public.file_payments;
create policy file_payments_finance_update on public.file_payments for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']))
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']));
drop policy if exists file_payments_finance_delete on public.file_payments;
create policy file_payments_finance_delete on public.file_payments for delete to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']));
