-- Momentum Hub, David 2026-12-28: $527/month is the regular rate (/yeseee) and
-- $248/month is the 5-day rate (/yeseee-now, reached only with a live ?rate= code).
-- Both open and keep the same apps as the old $250 plan, 3424955, whose route stays
-- so cancellations from anyone on it still resolve.
insert into public.systeme_product_routes (price_plan_id, product_key, app_keys, active, keep_months, keep_app_keys)
values
  (3688932, 'momentum_hub_527', array['eee', 'boardroom'], true, 12, array['navigator', 'boardroom', 'storysculpt']),
  (3688928, 'momentum_hub_248', array['eee', 'boardroom'], true, 12, array['navigator', 'boardroom', 'storysculpt'])
on conflict (price_plan_id) do nothing;
