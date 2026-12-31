-- Allow deleting a contract to clean up its dependent rows.
-- Payments belong to the contract, so they should be removed with it.
alter table public.payments
  drop constraint if exists payments_studio_id_contract_id_fkey;

alter table public.payments
  add constraint payments_studio_id_contract_id_fkey
  foreign key (studio_id, contract_id)
  references public.contracts (studio_id, id)
  on delete cascade;

-- Events can outlive a contract; keep the event but detach the deleted contract.
alter table public.events
  drop constraint if exists events_studio_id_contract_id_fkey;

alter table public.events
  add constraint events_studio_id_contract_id_fkey
  foreign key (studio_id, contract_id)
  references public.contracts (studio_id, id)
  on delete set null;
