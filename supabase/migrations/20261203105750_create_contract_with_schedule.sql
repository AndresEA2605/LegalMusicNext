-- Keep contract creation and its payment schedule in one RLS-scoped transaction.
create or replace function public.create_contract_with_schedule(
  p_studio_id uuid,
  p_title text,
  p_contract_type text,
  p_person_id uuid,
  p_amount_minor bigint,
  p_currency text,
  p_start_date date,
  p_end_date date,
  p_status text,
  p_description text,
  p_payment_frequency text,
  p_installment_minor bigint,
  p_first_installment_minor bigint,
  p_payment_day smallint,
  p_custom_days smallint,
  p_payments jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_contract_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para crear un contrato.' using errcode = '42501';
  end if;
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' then
    raise exception 'El calendario de pagos no es válido.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payments) > 500 then
    raise exception 'El calendario no puede tener más de 500 cuotas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payments) > 0 and (
    p_amount_minor is null
    or exists (
      select 1
      from jsonb_to_recordset(p_payments) as payment(
        concept text,
        amount_minor bigint,
        due_date date
      )
      where nullif(btrim(payment.concept), '') is null
        or payment.amount_minor is null
        or payment.amount_minor <= 0
        or payment.due_date is null
    )
    or (
      select coalesce(sum(payment.amount_minor), 0)
      from jsonb_to_recordset(p_payments) as payment(
        concept text,
        amount_minor bigint,
        due_date date
      )
    ) <> p_amount_minor
  ) then
    raise exception 'Las cuotas deben sumar el valor total del contrato.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payments) > 0
    and not private.has_studio_role(p_studio_id, array['owner', 'admin', 'finance']) then
    raise exception 'Tu rol no permite crear el calendario de pagos de este contrato.' using errcode = '42501';
  end if;

  insert into public.contracts (
    studio_id, title, contract_type, person_id, amount_minor, currency,
    start_date, end_date, status, description, payment_frequency,
    installment_minor, first_installment_minor, payment_day, custom_days, created_by
  ) values (
    p_studio_id, p_title, p_contract_type, p_person_id, p_amount_minor, p_currency,
    p_start_date, p_end_date, p_status, p_description, p_payment_frequency,
    p_installment_minor, p_first_installment_minor, p_payment_day, p_custom_days, auth.uid()
  ) returning id into v_contract_id;

  if jsonb_array_length(p_payments) > 0 then
    insert into public.payments (
      studio_id, contract_id, concept, amount_minor, currency, due_date, status, created_by
    )
    select
      p_studio_id,
      v_contract_id,
      payment.concept,
      payment.amount_minor,
      p_currency,
      payment.due_date,
      'pending',
      auth.uid()
    from jsonb_to_recordset(p_payments) as payment(
      concept text,
      amount_minor bigint,
      due_date date
    );
  end if;

  return v_contract_id;
end;
$$;

revoke all on function public.create_contract_with_schedule(
  uuid, text, text, uuid, bigint, text, date, date, text, text, text, bigint, bigint, smallint, smallint, jsonb
) from public, anon;
grant execute on function public.create_contract_with_schedule(
  uuid, text, text, uuid, bigint, text, date, date, text, text, text, bigint, bigint, smallint, smallint, jsonb
) to authenticated;
