-- Allow the bimonthly interval used by recurring contract schedules.
alter table public.contracts
  drop constraint if exists contracts_payment_frequency_check;

alter table public.contracts
  add constraint contracts_payment_frequency_check
  check (
    payment_frequency is null
    or payment_frequency in (
      'unico',
      'diario',
      'semanal',
      'quincenal',
      'mensual',
      'bimestral',
      'trimestral',
      'semestral',
      'anual',
      'personalizado'
    )
  );
