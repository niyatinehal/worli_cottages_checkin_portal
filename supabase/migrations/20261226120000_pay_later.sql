-- Bookings before online payment is connected: the guest reserves, the host arranges payment and marks it paid.

-- requested: reserved without online payment. Holds the dates until hold_until, like "held".
alter table public.stay_orders drop constraint stay_orders_status_check;
alter table public.stay_orders add constraint stay_orders_status_check
  check (status in ('held', 'requested', 'expired', 'paid', 'refund_due', 'refunded', 'cancelled'));
-- Paid outside the website, so any refund is made by hand too.
alter table public.stay_orders add column paid_by_hand boolean not null default false;
alter table public.stay_orders drop constraint stay_orders_paid;
alter table public.stay_orders add constraint stay_orders_paid
  check (status not in ('paid', 'refund_due', 'refunded', 'cancelled') or payment_id is not null or paid_by_hand);
drop index public.stay_orders_dates_idx;
create index stay_orders_dates_idx on public.stay_orders (check_in, check_out) where status in ('held', 'requested', 'paid');

-- The next three are as before, with "requested" treated like "held".
create or replace function private.stay_taken(p_option uuid, p_check_in date, p_check_out date, p_except uuid) returns boolean
language sql stable set search_path = '' as $$
  with wanted as (select id, is_home from public.stay_options where id = p_option),
  held as (
    select b.stay_option_id as option_id from public.bookings b
    where b.source = 'direct' and b.status <> 'cancelled' and b.check_in < p_check_out and b.check_out > p_check_in
    union all
    select o.stay_option_id from public.stay_orders o
    where o.status in ('held', 'requested') and o.hold_until > now() and o.id is distinct from p_except
      and o.check_in < p_check_out and o.check_out > p_check_in)
  select exists (select 1 from held h cross join wanted w left join public.stay_options s on s.id = h.option_id
                 where h.option_id is null or w.is_home or s.is_home or h.option_id = w.id);
$$;

create or replace function public.coupon_uses(p_coupon uuid) returns int
language sql stable set search_path = '' as $$
  select ((select count(*) from public.stay_orders where coupon_id = p_coupon
             and (status = 'paid' or (status in ('held', 'requested') and hold_until > now())))
        + (select count(*) from public.coupon_claims where coupon_id = p_coupon and status = 'booked'))::int;
$$;

create or replace function private.clear_order_contacts() returns void
language sql set search_path = '' as $$
  update public.stay_orders set status = 'expired' where status in ('held', 'requested') and hold_until < now() - interval '1 hour';
  update public.stay_orders set guest_name = null, phone = null, email = null
  where guest_name is not null and ((status = 'expired' and updated_at < now() - interval '1 day')
    or (status not in ('held', 'requested') and (check_out + interval '6 months')::date < current_date));
$$;

-- The host has been paid outside the website. Makes the booking, once. Returns confirmed | taken | the order's status.
create function public.mark_order_paid(p_order uuid) returns text
language plpgsql set search_path = '' as $$
declare o public.stay_orders; v_booking uuid;
begin
  perform pg_advisory_xact_lock(7260001);
  select * into o from public.stay_orders where id = p_order for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if o.status <> 'requested' then return o.status; end if;
  if private.stay_taken(o.stay_option_id, o.check_in, o.check_out, o.id) then return 'taken'; end if;
  insert into public.bookings (source, lead_name, check_in, check_out, adults, children, contact_phone, stay_option_id)
  values ('direct', o.guest_name, o.check_in, o.check_out, o.adults, o.children, o.phone, o.stay_option_id) returning id into v_booking;
  update public.stay_orders set status = 'paid', paid_by_hand = true, booking_id = v_booking where id = o.id;
  return 'confirmed';
end $$;
revoke all on function public.mark_order_paid(uuid) from public, anon, authenticated;
grant execute on function public.mark_order_paid(uuid) to service_role;
