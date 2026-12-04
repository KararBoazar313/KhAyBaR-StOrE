-- Khaybar Store backend blueprint
-- Apply only to a dedicated Khaybar Supabase project after owner approval.
create extension if not exists pgcrypto;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  website_url text,
  integration_mode text not null default 'manual' check (integration_mode in ('manual','api')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  category text not null,
  supplier_id uuid references public.suppliers(id),
  cost_toman bigint not null check (cost_toman >= 0),
  markup_toman bigint not null default 0 check (markup_toman >= 0),
  sale_toman bigint generated always as (cost_toman + markup_toman) stored,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  customer_contact text,
  product_id uuid references public.products(id),
  product_name_snapshot text not null,
  supplier_id uuid references public.suppliers(id),
  game_player_id text not null,
  quantity integer not null default 1 check (quantity > 0),
  amount_toman bigint not null check (amount_toman >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','failed','refunded')),
  fulfillment_status text not null default 'not_submitted' check (fulfillment_status in ('not_submitted','submitted','processing','delivered','failed','manual_review')),
  supplier_order_ref text,
  delivery_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null,
  provider_ref text,
  idempotency_key text not null unique,
  event_type text not null,
  verified boolean not null default false,
  payload_safe jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  supplier_code text not null,
  supplier_order_ref text,
  event_type text not null,
  verified boolean not null default false,
  customer_visible boolean not null default false,
  details_safe jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx on public.orders(user_id, created_at desc);
create index if not exists orders_status_idx on public.orders(payment_status, fulfillment_status);
create index if not exists supplier_events_order_idx on public.supplier_events(order_id, created_at desc);

alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.payment_events enable row level security;
alter table public.supplier_events enable row level security;

-- Public catalogue only. All writes and supplier/payment operations must go through
-- authenticated server-side functions; never expose service-role keys in the browser.
create policy "active products are readable" on public.products
  for select to anon, authenticated using (active = true);

create policy "customers read their own orders" on public.orders
  for select to authenticated using (user_id = (select auth.uid()));

create policy "customers read visible supplier updates" on public.supplier_events
  for select to authenticated using (
    customer_visible = true and exists (
      select 1 from public.orders o
      where o.id = supplier_events.order_id and o.user_id = (select auth.uid())
    )
  );

-- No client-facing policies on suppliers, payment_events, or write operations.
-- Admin access is intentionally server-side until a trusted staff-role model is configured.
