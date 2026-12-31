alter table public.payments
  add column if not exists payment_link text,
  add column if not exists payment_reference text,
  add column if not exists reminder_sent_at timestamptz;

alter table public.accounts_payable
  add column if not exists reminder_sent_at timestamptz;

create index if not exists payments_reference_idx on public.payments (studio_id, payment_reference) where payment_reference is not null;
