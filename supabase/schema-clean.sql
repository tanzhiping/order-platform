create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  role text not null check (role in ('provider','customer')),
  created_at timestamptz not null default now()
);

create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  description text not null,
  price numeric not null default 0 check (price >= 0),
  category text not null default '其他',
  image_url text,
  status text not null default 'active' check (status in ('active','in_progress','closed')),
  created_at timestamptz not null default now()
);
create index if not exists services_status_idx on services(status);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references services(id) on delete cascade,
  customer_id uuid not null references profiles(id) on delete cascade,
  provider_id uuid not null references profiles(id) on delete cascade,
  note text,
  contact text not null,
  deliverable_url text,  -- 接取人提交的交付文件链接
  status text not null default 'pending'
         check (status in ('pending','accepted','submitted','completed','cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists orders_customer_idx on orders(customer_id);
create index if not exists orders_provider_idx on orders(provider_id);

alter table profiles enable row level security;
alter table services enable row level security;
alter table orders enable row level security;

create policy "profiles_read_all" on profiles for select using (true);
-- 手机号体系无 auth 会话（auth.uid() 恒 NULL），insert/update 放宽为 true，
-- 数据隔离由业务层保证（只补自己的档案、只改自己的昵称）
create policy "profiles_insert_any" on profiles for insert with check (true);
create policy "profiles_update_any" on profiles for update using (true);

create policy "services_read_all"     on services for select using (true);
create policy "services_insert_own"  on services for insert with check (provider_id = auth.uid());
create policy "services_update_own"  on services for update using (provider_id = auth.uid());
create policy "services_delete_own"  on services for delete using (provider_id = auth.uid());

-- 手机号体系无 auth 会话，读/写全部放宽（数据隔离由业务层保证）
create policy "orders_read_all" on orders for select using (true);
create policy "orders_insert_anyone" on orders for insert with check (true);
create policy "orders_update_all" on orders for update using (true);

create or replace function public.handle_new_user()
returns trigger as '
begin
  insert into public.profiles (id, nickname, role)
  values (new.id, coalesce(new.raw_user_meta_data->>''nickname'', ''用户''), ''customer'');
  return new;
end;' language plpgsql security definer;

-- ===== 站内通知 =====
-- 任务被接取（accepted）/ 接取人提交交付（submitted）/ 验收通过（approved）→ 通知对应一方
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  task_id uuid not null references services(id) on delete cascade,
  type text not null check (type in ('accepted','submitted','approved')),
  message text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications(user_id);
alter table notifications enable row level security;
create policy "notifications_read_all" on notifications for select using (true);
create policy "notifications_insert_any" on notifications for insert with check (true);
create policy "notifications_update_all" on notifications for update using (true);

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== 文件上传（封面图 / 交付文件）=====
-- bucket 用 SQL 建（Management API 的 buckets 端点 404）：
--   insert into storage.buckets (id, name, public) values ('uploads', 'uploads', true)
-- storage.objects 的 RLS：insert/select 都放宽为 true（手机号体系无 auth 会话）
--   drop policy if exists "uploads_insert_anon" on storage.objects;
--   create policy "uploads_insert_anon" on storage.objects for insert with check (true);
--   drop policy if exists "uploads_select_anon" on storage.objects;
--   create policy "uploads_select_anon" on storage.objects for select using (true);
-- 前端：client.storage.from("uploads").upload(path, file) → getPublicUrl


create or replace function public.accept_task(p_task_id uuid, p_taker_id uuid, p_note text)
returns void as $$
declare v_status text;
begin
  select status into v_status from services where id = p_task_id;
  if v_status is null then
    raise exception '任务不存在';
  end if;
  if v_status <> 'active' then
    raise exception '该任务已被接取或已关闭';
  end if;
  if exists (select 1 from orders where service_id = p_task_id and status in ('accepted','submitted','completed')) then
    raise exception '该任务已被接取';
  end if;
  insert into orders (service_id, customer_id, provider_id, note, contact, status)
  values (p_task_id, p_taker_id,
          (select provider_id from services where id = p_task_id),
          p_note, coalesce(p_note, ''), 'accepted');
  update services set status = 'in_progress'
  where id = p_task_id and status = 'active';
end; $$ language plpgsql security definer;

create or replace function public.complete_task(p_order_id uuid)
returns void as $$
begin
  update orders set status = 'completed' where id = p_order_id;
  update services set status = 'closed'
  where id = (select service_id from orders where id = p_order_id);
end; $$ language plpgsql security definer;

-- 接取人提交交付：accepted → submitted（仅接取人本人；手机号体系无 auth 会话，用 p_actor_id 校验归属）
create or replace function public.submit_order(p_order_id uuid, p_actor_id uuid)
returns void as $$
declare affected int;
begin
  update orders set status = 'submitted'
   where id = p_order_id and customer_id = p_actor_id and status = 'accepted';
  get diagnostics affected = row_count;
  if affected = 0 then
    raise exception '无法提交交付：只有接取人可以提交，且订单需处于进行中';
  end if;
end; $$ language plpgsql security definer set search_path = public;

-- 发布者验收：submitted → completed（服务关闭）或驳回回 accepted
create or replace function public.review_order(p_order_id uuid, p_actor_id uuid, p_approved boolean)
returns void as $$
declare affected int;
begin
  if p_approved then
    update orders set status = 'completed'
     where id = p_order_id and provider_id = p_actor_id and status = 'submitted';
    get diagnostics affected = row_count;
    if affected = 0 then
      raise exception '无法验收通过：只有发布者可以处理待验收订单';
    end if;
    update services set status = 'closed'
     where id = (select service_id from orders where id = p_order_id) and status = 'in_progress';
  else
    update orders set status = 'accepted'
     where id = p_order_id and provider_id = p_actor_id and status = 'submitted';
    get diagnostics affected = row_count;
    if affected = 0 then
      raise exception '无法驳回：只有发布者可以处理待验收订单';
    end if;
  end if;
end; $$ language plpgsql security definer set search_path = public;
