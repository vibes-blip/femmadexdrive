create or replace function public.set_order_price(p_order_id uuid, p_price numeric)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  order_row public.orders;
  quote_row public.delivery_quote_reviews;
begin
  if public.current_user_role() not in ('admin','supervisor') then
    raise exception 'Operations access required';
  end if;
  if p_price is null or p_price <= 0 or p_price <> round(p_price) then
    raise exception 'Price must be a positive whole-naira amount';
  end if;

  select * into quote_row
  from public.delivery_quote_reviews
  where order_id = p_order_id
  for update;

  if quote_row.order_id is not null then
    if quote_row.status <> 'pending_admin_review' or quote_row.expires_at <= now() then
      raise exception 'This delivery quote is no longer awaiting review';
    end if;

    update public.delivery_quote_reviews
    set approved_price = p_price,
        status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where order_id = p_order_id;

    update public.orders
    set final_price = p_price,
        status = 'approved'
    where id = p_order_id
      and status in ('pending_admin_review','awaiting_payment')
      and payment_status = 'unpaid'
    returning * into order_row;

    if order_row.id is null then
      raise exception 'Delivery quote cannot be approved in its current state';
    end if;

    insert into public.order_events(order_id,actor_id,event,note)
    values (
      p_order_id,
      auth.uid(),
      case when p_price = quote_row.suggested_price then 'quote_approved' else 'quote_price_adjusted' end,
      'Suggested price ₦' || quote_row.suggested_price::text || '; approved price ₦' || p_price::text
    );
    return order_row;
  end if;

  update public.orders
  set final_price = p_price,
      status = case when payment_status = 'paid' then status else 'awaiting_payment' end
  where id = p_order_id
    and payment_status in ('unpaid','failed')
    and status in ('price_review','awaiting_payment')
  returning * into order_row;

  if order_row.id is null then
    raise exception 'Delivery price cannot be changed after payment or dispatch';
  end if;

  insert into public.order_events(order_id,actor_id,event,note)
  values(order_row.id,auth.uid(),'price_changed','Operations updated final price');
  return order_row;
end
$$;

revoke execute on function public.set_order_price(uuid,numeric) from public, anon;
grant execute on function public.set_order_price(uuid,numeric) to authenticated;

notify pgrst, 'reload schema';
