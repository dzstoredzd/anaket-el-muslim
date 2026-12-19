-- Orders from the landing page. Written only by the "order" Edge Function
-- (service key). Closed to the public: RLS on, no policies, no grants.
create table if not exists public.orders (
  id bigint generated always as identity primary key,
  ref text not null unique,
  created_at timestamptz not null default now(),
  name text not null,
  phone text not null,
  wilaya text not null,
  commune text not null,
  wilaya_id uuid,
  commune_id uuid,
  qty int not null check (qty between 1 and 5),
  product_dzd int not null,
  delivery_dzd int,
  total_dzd int not null,
  test boolean not null default false,
  zr_status text not null default 'pending',
  zr_parcel_id uuid,
  zr_tracking text,
  zr_error text,
  telegram_ok boolean
);
alter table public.orders enable row level security;
revoke all on public.orders from anon, authenticated;
-- New projects don't grant new tables to service_role by themselves.
grant select, insert, update on public.orders to service_role;
create index if not exists orders_phone_time on public.orders (phone, created_at desc);

-- 2026-12-19: delivery to a ZR office (stop desk) as well as home.
alter table public.orders
  add column if not exists delivery_type text not null default 'home' check (delivery_type in ('home', 'office')),
  add column if not exists desk_id uuid,
  add column if not exists desk text;
