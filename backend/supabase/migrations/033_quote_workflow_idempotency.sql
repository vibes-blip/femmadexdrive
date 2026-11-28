alter table public.orders
  add column if not exists quote_request_id uuid,
  add column if not exists route_geometry jsonb,
  add column if not exists quote_customer_response text,
  add column if not exists quote_customer_responded_at timestamptz,
  add column if not exists delivery_speed text not null default 'standard',
  add column if not exists pickup_deadline_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.orders'::regclass
      and conname='orders_delivery_speed_valid'
  ) then
    alter table public.orders
      add constraint orders_delivery_speed_valid
      check (delivery_speed in ('standard','fast'));
  elsif not exists (
    select 1 from pg_constraint
    where conrelid='public.orders'::regclass
      and conname='orders_delivery_speed_valid'
      and contype='c'
      and pg_get_constraintdef(oid) ilike '%standard%'
      and pg_get_constraintdef(oid) ilike '%fast%'
      and pg_get_constraintdef(oid) ilike '%delivery_speed%'
  ) then
    raise exception 'orders_delivery_speed_valid exists with an incompatible definition';
  end if;
  if exists (
    select 1 from public.orders
    where delivery_speed='fast' and coalesce(package_category,'medium')='bulky'
  ) then
    raise exception 'Existing fast bulky orders require manual review before applying quote idempotency';
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.orders'::regclass
      and conname='orders_quote_customer_response_valid'
  ) then
    alter table public.orders
      add constraint orders_quote_customer_response_valid
      check (quote_customer_response is null or quote_customer_response in ('accepted','rejected'));
  end if;
end
$$;

create unique index if not exists orders_customer_quote_request_uidx
  on public.orders(customer_id,quote_request_id)
  where quote_request_id is not null;

create or replace function public.clear_quote_response_after_price_change()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
begin
  if new.final_price is distinct from old.final_price
    and old.quote_customer_response is not null
    and new.payment_status='unpaid' then
    new.quote_customer_response:=null;
    new.quote_customer_responded_at:=null;
  end if;
  return new;
end
$$;

drop trigger if exists orders_clear_quote_response_after_price_change on public.orders;
create trigger orders_clear_quote_response_after_price_change
  before update of final_price on public.orders
  for each row execute function public.clear_quote_response_after_price_change();

create or replace function public.create_delivery_quote_with_request_id(
  p_customer_id uuid,
  p_quote_request_id uuid,
  p_requested_pickup_date date,
  p_route_geometry jsonb,
  p_quote_args jsonb
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  order_row public.orders;
  args record;
begin
  if p_customer_id is null or p_quote_request_id is null or p_requested_pickup_date is null
    or jsonb_typeof(p_quote_args) is distinct from 'object' then
    raise exception 'A valid quote request ID and payload are required';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_customer_id::text||':'||p_quote_request_id::text,0)
  );

  select * into order_row
  from public.orders
  where customer_id=p_customer_id and quote_request_id=p_quote_request_id
    and journey_type in ('local','same_state')
  for update;
  if order_row.id is not null then
    return jsonb_build_object('order',to_jsonb(order_row),'idempotentReplay',true);
  end if;

  select * into args
  from jsonb_to_record(p_quote_args) as x(
    p_pickup_address text,
    p_pickup_latitude double precision,
    p_pickup_longitude double precision,
    p_dropoff_address text,
    p_dropoff_latitude double precision,
    p_dropoff_longitude double precision,
    p_recipient_name text,
    p_recipient_phone text,
    p_goods_description text,
    p_weight_kg numeric,
    p_length_cm numeric,
    p_width_cm numeric,
    p_height_cm numeric,
    p_package_size text,
    p_package_category text,
    p_vehicle_type text,
    p_distance_meters numeric,
    p_duration_seconds numeric,
    p_suggested_price numeric,
    p_requires_manual_review boolean,
    p_delivery_speed text
  );

  if args.p_delivery_speed is null or args.p_delivery_speed not in ('standard','fast')
    or (args.p_delivery_speed='fast' and args.p_package_category not in ('small','medium')) then
    raise exception 'The selected delivery speed is not valid for this package';
  end if;

  order_row:=public.create_delivery_quote_with_category(
    p_customer_id,
    args.p_pickup_address,args.p_pickup_latitude,args.p_pickup_longitude,
    args.p_dropoff_address,args.p_dropoff_latitude,args.p_dropoff_longitude,
    args.p_recipient_name,args.p_recipient_phone,args.p_goods_description,
    args.p_weight_kg,args.p_length_cm,args.p_width_cm,args.p_height_cm,
    args.p_package_size,args.p_package_category,args.p_vehicle_type,
    args.p_distance_meters,args.p_duration_seconds,args.p_suggested_price,
    args.p_requires_manual_review
  );

  update public.orders
  set quote_request_id=p_quote_request_id,
      requested_pickup_date=p_requested_pickup_date,
      route_geometry=p_route_geometry,
      delivery_speed=args.p_delivery_speed
  where id=order_row.id and customer_id=p_customer_id
  returning * into order_row;
  if order_row.id is null then
    raise exception 'The quote request could not be linked to its saved delivery';
  end if;
  return jsonb_build_object('order',to_jsonb(order_row),'idempotentReplay',false);
end
$$;

create or replace function public.create_interstate_delivery_quote_with_request_id(
  p_customer_id uuid,
  p_quote_request_id uuid,
  p_requested_pickup_date date,
  p_route_geometry jsonb,
  p_quote_args jsonb
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  order_row public.orders;
  args record;
begin
  if p_customer_id is null or p_quote_request_id is null or p_requested_pickup_date is null
    or jsonb_typeof(p_quote_args) is distinct from 'object' then
    raise exception 'A valid quote request ID and payload are required';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_customer_id::text||':'||p_quote_request_id::text,0)
  );

  select * into order_row
  from public.orders
  where customer_id=p_customer_id and quote_request_id=p_quote_request_id
    and journey_type='interstate'
  for update;
  if order_row.id is not null then
    return jsonb_build_object('order',to_jsonb(order_row),'idempotentReplay',true);
  end if;

  select * into args
  from jsonb_to_record(p_quote_args) as x(
    p_route_id uuid,
    p_destination_station_id uuid,
    p_pickup_state text,
    p_destination_state text,
    p_destination_city text,
    p_service_tier text,
    p_pricing_version_id uuid,
    p_pickup_address text,
    p_pickup_latitude double precision,
    p_pickup_longitude double precision,
    p_recipient_name text,
    p_recipient_phone text,
    p_goods_description text,
    p_weight_kg numeric,
    p_length_cm numeric,
    p_width_cm numeric,
    p_height_cm numeric,
    p_package_size text,
    p_package_category text,
    p_vehicle_type text,
    p_distance_meters numeric,
    p_duration_seconds numeric,
    p_suggested_price numeric,
    p_min_delivery_days integer,
    p_max_delivery_days integer
  );

  order_row:=public.create_interstate_delivery_quote(
    p_customer_id,args.p_route_id,args.p_destination_station_id,
    args.p_pickup_state,args.p_destination_state,args.p_destination_city,
    args.p_service_tier,args.p_pricing_version_id,args.p_pickup_address,
    args.p_pickup_latitude,args.p_pickup_longitude,args.p_recipient_name,
    args.p_recipient_phone,args.p_goods_description,args.p_weight_kg,
    args.p_length_cm,args.p_width_cm,args.p_height_cm,args.p_package_size,
    args.p_package_category,args.p_vehicle_type,args.p_distance_meters,
    args.p_duration_seconds,args.p_suggested_price,args.p_min_delivery_days,
    args.p_max_delivery_days
  );

  update public.orders
  set quote_request_id=p_quote_request_id,
      requested_pickup_date=p_requested_pickup_date,
      route_geometry=p_route_geometry
  where id=order_row.id and customer_id=p_customer_id
  returning * into order_row;
  if order_row.id is null then
    raise exception 'The quote request could not be linked to its saved delivery';
  end if;
  return jsonb_build_object('order',to_jsonb(order_row),'idempotentReplay',false);
end
$$;

create or replace function public.respond_to_delivery_quote(
  p_order_id uuid,
  p_accept boolean
)
returns public.orders
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  order_row public.orders;
  quote_row public.delivery_quote_reviews;
  response_value text;
begin
  if auth.uid() is null or p_order_id is null or p_accept is null then
    raise exception 'A signed-in customer decision is required';
  end if;

  select * into order_row from public.orders
  where id=p_order_id and customer_id=auth.uid()
  for update;
  if order_row.id is null then
    raise exception 'Delivery quote not found';
  end if;
  if order_row.status not in ('approved','awaiting_payment')
    or order_row.payment_status<>'unpaid' then
    raise exception 'This delivery quote is no longer available for a customer decision';
  end if;

  select * into quote_row from public.delivery_quote_reviews
  where order_id=p_order_id and customer_id=auth.uid()
  for update;
  if quote_row.order_id is null or quote_row.status<>'approved'
    or quote_row.expires_at<=now() then
    raise exception 'This delivery quote is not approved or has expired';
  end if;

  response_value:=case when p_accept then 'accepted' else 'rejected' end;
  if order_row.quote_customer_response is not null then
    if order_row.quote_customer_response=response_value then return order_row; end if;
    raise exception 'A customer decision was already recorded for this quotation';
  end if;

  update public.orders
  set quote_customer_response=response_value,
      quote_customer_responded_at=now()
  where id=p_order_id
  returning * into order_row;

  insert into public.order_events(order_id,actor_id,event,note)
  values(
    p_order_id,auth.uid(),
    case when p_accept then 'quote_customer_accepted' else 'quote_customer_rejected' end,
    case when p_accept then 'Customer accepted the Operations-approved quotation'
      else 'Customer rejected the Operations-approved quotation' end
  );
  return order_row;
end
$$;

create or replace function public.prepare_approved_delivery_quote_payment(
  p_order_id uuid,
  p_customer_id uuid
)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  order_row public.orders;
  quote_row public.delivery_quote_reviews;
  claim_row public.delivery_coupon_claims;
begin
  if p_order_id is null or p_customer_id is null then return false; end if;
  select * into order_row from public.orders where id=p_order_id for update;
  if order_row.id is null or order_row.customer_id<>p_customer_id
    or order_row.payment_status<>'unpaid'
    or order_row.status not in ('approved','awaiting_payment')
    or order_row.quote_customer_response is distinct from 'accepted' then
    return false;
  end if;
  select * into quote_row from public.delivery_quote_reviews
  where order_id=p_order_id and customer_id=p_customer_id for update;
  if quote_row.order_id is null or quote_row.status<>'approved'
    or quote_row.approved_price is null or quote_row.approved_price<=0
    or quote_row.approved_price<>order_row.final_price
    or quote_row.expires_at is null or quote_row.expires_at<=now() then
    return false;
  end if;
  select * into claim_row from public.delivery_coupon_claims
  where order_id=p_order_id for update;
  if claim_row.id is not null and claim_row.status not in ('approved','redeemed','rejected') then
    return false;
  end if;
  if order_row.status='awaiting_payment' then
    update public.orders set status='approved'
    where id=p_order_id and customer_id=p_customer_id
      and status='awaiting_payment' and payment_status='unpaid';
    if not found then return false; end if;
  end if;
  return true;
end
$$;

revoke all on function public.create_delivery_quote_with_request_id(uuid,uuid,date,jsonb,jsonb)
  from public,anon,authenticated;
revoke all on function public.create_interstate_delivery_quote_with_request_id(uuid,uuid,date,jsonb,jsonb)
  from public,anon,authenticated;
revoke all on function public.respond_to_delivery_quote(uuid,boolean)
  from public,anon;
revoke all on function public.prepare_approved_delivery_quote_payment(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.create_delivery_quote_with_request_id(uuid,uuid,date,jsonb,jsonb)
  to service_role;
grant execute on function public.create_interstate_delivery_quote_with_request_id(uuid,uuid,date,jsonb,jsonb)
  to service_role;
grant execute on function public.respond_to_delivery_quote(uuid,boolean)
  to authenticated;
grant execute on function public.prepare_approved_delivery_quote_payment(uuid,uuid)
  to service_role;

notify pgrst,'reload schema';
