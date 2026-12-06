/* ===== Supabase 建表语句（在 Supabase SQL Editor 里整段执行）=====

-- 1. 用户档案（注册时自动创建，区分服务者/客户）
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  role text not null check (role in ('provider','customer')),
  created_at timestamptz not null default now()
);

-- 2. 服务（服务者发布的接单项目）
create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  description text not null,
  price numeric not null default 0 check (price >= 0),
  category text not null default '其他',
  image_url text,
  status text not null default 'active' check (status in ('active','closed')),
  created_at timestamptz not null default now()
);
create index if not exists services_status_idx on services(status);

-- 3. 订单
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references services(id) on delete cascade,
  customer_id uuid not null references profiles(id) on delete cascade,
  provider_id uuid not null references profiles(id) on delete cascade,
  note text,
  contact text not null,
  status text not null default 'pending'
         check (status in ('pending','accepted','completed','cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists orders_customer_idx on orders(customer_id);
create index if not exists orders_provider_idx on orders(provider_id);

-- ===== 权限（RLS）=====
alter table profiles enable row level security;
alter table services enable row level security;
alter table orders enable row level security;

-- profiles：所有人可看；本人可改
create policy "profiles_read_all" on profiles for select using (true);
-- 手机号体系无 auth 会话（auth.uid() 恒 NULL），insert/update 放宽为 true
create policy "profiles_insert_any" on profiles for insert with check (true);
create policy "profiles_update_any" on profiles for update using (true);

-- services：所有人可看上架的；服务者只管自己的
create policy "services_read_all"     on services for select using (true);
create policy "services_insert_own"  on services for insert with check (provider_id = auth.uid());
create policy "services_update_own"  on services for update using (provider_id = auth.uid());
create policy "services_delete_own"  on services for delete using (provider_id = auth.uid());

-- orders：买卖双方都能看自己的；客户下单；服务者改状态
create policy "orders_read_parties" on orders for select
  using (customer_id = auth.uid() or provider_id = auth.uid());
create policy "orders_insert_customer" on orders for insert
  with check (customer_id = auth.uid());
create policy "orders_update_provider" on orders for update
  using (provider_id = auth.uid());

-- ===== 注册时自动建档案（trigger）=====
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, nickname, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'nickname', '用户'), 'customer');
  return new;
end; $$ language plpgsql security definer;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== 索引之外：更新服务者订单视图用到的状态机由前端控制 =====
*/
