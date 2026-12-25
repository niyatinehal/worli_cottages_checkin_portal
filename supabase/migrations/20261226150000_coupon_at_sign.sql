-- Coupon codes may contain @, e.g. TEST@30.
alter table public.coupons drop constraint coupons_code_check;
alter table public.coupons add constraint coupons_code_check check (code ~ '^[A-Z0-9@]{3,20}$');
