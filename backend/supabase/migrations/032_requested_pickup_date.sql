alter table public.orders
  add column if not exists requested_pickup_date date;

create index if not exists orders_requested_pickup_date_idx
  on public.orders(requested_pickup_date, status)
  where requested_pickup_date is not null;

notify pgrst, 'reload schema';
