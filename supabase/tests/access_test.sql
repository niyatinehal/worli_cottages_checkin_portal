-- Proves who can read and write what. Any failure raises an error; everything is rolled back.
-- Run: npx supabase db query --remote --yes -f supabase/tests/access_test.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-9000-000000000001', 'rls-host@example.com'),
  ('00000000-0000-4000-9000-000000000002', 'rls-stranger@example.com');
insert into public.hosts (id, name, email, role)
values ('00000000-0000-4000-9000-000000000001', 'Test Host', 'rls-host@example.com', 'owner');
insert into storage.objects (bucket_id, name) values ('guest-ids', 'test/secret.jpg');

do $$
declare
  t text; n int; who text; blocked boolean; off text;
  tables text[] := array['hosts','bookings','guests','id_documents','consents','visa_checks','access_log','rate_limits','import_problems','coupons','coupon_claims','stay_options','stay_orders'];
begin
  insert into public.import_problems (message_id, subject, reason, received_at) values ('rls-test', 's', 'r', now());
  insert into public.coupons (id, code, label, discount_percent) values ('00000000-0000-4000-9000-000000000041', 'RLSTEST', 'Test', 10);
  insert into public.coupon_claims (coupon_id, reference, check_in, check_out, guests, discount_percent)
  values ('00000000-0000-4000-9000-000000000041', 'RLSTEST-2222', '2030-01-01', '2030-01-02', 2, 10);
  insert into public.stay_orders (stay_option_id, check_in, check_out, adults, stay_amount, total_amount, hold_until)
  select id, '2032-01-01', '2032-01-02', 1, 100, 100, now() from public.stay_options where is_home;
  -- The fixtures exist, so the zero counts below mean "hidden", not "empty".
  if (select count(*) from public.bookings where confirmation_code like 'HMTEST%') < 3 then raise exception 'seed missing'; end if;

  select string_agg(relname, ', ') into off from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relrowsecurity;
  if off is not null then raise exception 'RLS is off on: %', off; end if;
  if (select public from storage.buckets where id = 'guest-ids') then raise exception 'bucket is public'; end if;

  -- anon: every verb refused on every table
  foreach t in array tables loop
    if has_table_privilege('anon', 'public.'||t, 'select,insert,update,delete,truncate') then
      raise exception 'anon has a grant on %', t; end if;
  end loop;

  -- Helper functions are for the server only, bar the three the dashboard calls.
  select string_agg(p.proname, ', ') into off from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (has_function_privilege('anon', p.oid, 'execute') or (has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname not in ('save_booking', 'mark_visas_checked', 'reopen_checkin')));
  if off is not null then raise exception 'callable from a browser: %', off; end if;

  foreach who in array array['anon','stranger','host'] loop
    perform set_config('request.jwt.claims', case who
      when 'anon' then '{"role":"anon"}'
      when 'stranger' then '{"role":"authenticated","sub":"00000000-0000-4000-9000-000000000002"}'
      else '{"role":"authenticated","sub":"00000000-0000-4000-9000-000000000001"}' end, true);
    execute 'set local role ' || case who when 'anon' then 'anon' else 'authenticated' end;

    foreach t in array tables loop
      blocked := false; n := 0;
      begin execute format('select count(*) from public.%I', t) into n;
      exception when insufficient_privilege then blocked := true; end;
      if who = 'anon' and not blocked then raise exception 'anon can query %', t; end if;
      if who = 'stranger' and n > 0 then raise exception 'non-host sees % rows in %', n, t; end if;
      if t in ('access_log','rate_limits') and not blocked then raise exception '% can query %', who, t; end if;
      if who = 'host' and t not in ('access_log','rate_limits') and n = 0 then raise exception 'host cannot read %', t; end if;
    end loop;

    select count(*) into n from storage.objects where bucket_id = 'guest-ids';
    if n > 0 then raise exception '% can see files directly', who; end if;

    blocked := false;
    begin insert into storage.objects (bucket_id, name) values ('guest-ids', 'test/x.jpg');
    exception when insufficient_privilege then blocked := true; end;
    if not blocked then raise exception '% can add files directly', who; end if;

    blocked := false;
    begin insert into public.bookings (confirmation_code, lead_name, check_in, check_out, adults)
      values ('HMTESTRLS', 'X', '2030-01-01', '2030-01-02', 1);
    exception when insufficient_privilege then blocked := true; end;
    if blocked <> (who <> 'host') then raise exception '% booking insert wrong', who; end if;

    blocked := false;
    begin insert into public.coupons (code, label, discount_percent) values ('RLSTEST2', 'Test', 10);
    exception when insufficient_privilege then blocked := true; end;
    if blocked <> (who <> 'host') then raise exception '% coupon insert wrong', who; end if;
    n := 0;
    begin update public.coupon_claims set status = 'booked' where reference = 'RLSTEST-2222'; get diagnostics n = row_count;
    exception when insufficient_privilege then null; end;
    if (n = 1) <> (who = 'host') then raise exception '% claim update wrong', who; end if;

    if who = 'host' then
      -- Only one coupon is on the site at a time.
      insert into public.coupons (code, label, discount_percent, on_site) values ('RLSTEST3', 'Test', 10, true);
      update public.coupons set on_site = true where code = 'RLSTEST';
      if (select string_agg(code, ',') from public.coupons where on_site) <> 'RLSTEST' then raise exception 'wrong coupon on the site'; end if;
    end if;

    -- Hosts set prices, but nobody can touch an order from a browser: it stands for money.
    n := 0;
    begin update public.stay_options set weekday_price = 100 where is_home; get diagnostics n = row_count;
    exception when insufficient_privilege then null; end;
    if (n = 1) <> (who = 'host') then raise exception '% price update wrong', who; end if;
    blocked := false;
    begin update public.stay_orders set total_amount = 1; exception when insufficient_privilege then blocked := true; end;
    if not blocked then raise exception '% can change orders', who; end if;

    -- The dashboard's functions obey the same rules.
    blocked := false;
    begin perform public.save_booking('00000000-0000-4000-8000-000000000003', 'Demo', '2030-01-01', '2030-01-02', 1, 'direct', null);
    exception when insufficient_privilege or no_data_found then blocked := true; end;
    if blocked <> (who <> 'host') then raise exception '% save_booking wrong', who; end if;
    blocked := false;
    begin perform public.reopen_checkin('00000000-0000-4000-8000-000000000001');
    exception when insufficient_privilege then blocked := true; end;
    if blocked <> (who <> 'host') then raise exception '% reopen_checkin wrong', who; end if;
    if who <> 'anon' then perform public.mark_visas_checked('00000000-0000-4000-8000-000000000002'); end if;

    -- Nobody signed in can promote themselves to host.
    blocked := false;
    begin insert into public.hosts (id, name, email) values ('00000000-0000-4000-9000-000000000002', 'X', 'x@example.com');
    exception when insufficient_privilege then blocked := true; end;
    if not blocked then raise exception '% can add hosts', who; end if;

    n := 0;
    begin update public.bookings set notes = 'x' where confirmation_code = 'HMTEST0001'; get diagnostics n = row_count;
    exception when insufficient_privilege then null; end;
    if (n = 1) <> (who = 'host') then raise exception '% booking update wrong', who; end if;

    reset role;
  end loop;

  -- The stranger's call did nothing; only the host's counted.
  if (select checked_by from public.visa_checks where booking_id = '00000000-0000-4000-8000-000000000002')
    is distinct from '00000000-0000-4000-9000-000000000001' then raise exception 'visa check credited wrongly'; end if;

  -- Retention date is right, and follows a changed check-out.
  update public.bookings set check_in = '2030-08-29', check_out = '2030-08-31' where confirmation_code = 'HMTEST0001';
  select count(*) into n from public.id_documents d join public.guests g on g.id = d.guest_id
  where g.booking_id = '00000000-0000-4000-8000-000000000001' and d.delete_after = '2031-02-28';
  if n <> 4 then raise exception 'delete_after did not follow check_out'; end if;
end $$;

rollback;
select 'all access tests passed' as result;
