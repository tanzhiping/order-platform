# 接单平台交接文档（yingbangbang.cn）

## 已上线
- 站点：https://www.yingbangbang.cn（HTTPS 强制已开）
- 仓库：GitHub `tanzhiping/order-platform`（Pages 服务 gh-pages 分支；main 是源码副本）
- 本地：`/root/workspace/order-platform`（git 分支 master）
- Supabase 项目 `order-platform`（ref: `zwkhferqubmohdzqqvzz`，首尔节点，免费档）

## 核心流程（已完成）
手机号注册（验证码+密码，**同一手机号只能注册一个用户**——phone_auth register 查重）→ 发布任务（封面图**本地上传**，
Storage bucket `uploads`，路径 covers/）→ 大厅只显示**他人**待接任务（搜索+分类）→ 接取（填备注，
RPC `accept_task`：插 orders + 任务置 in_progress，**带状态查重防重复接取**）→ 接取人在「我的任务」点
**提交交付**（RPC `submit_order`：accepted → submitted，可**上传本地交付文件**，路径 deliverables/，
URL 存 orders.deliverable_url）→ 发布者**验收通过/驳回**（RPC `review_order`：submitted → completed +
服务关闭，或驳回回 accepted 供重新提交）→ 登录双模式：密码（默认）/验证码。
**接取后到验收结束前任务不可删除**（前端按钮禁用 + deleteTask 查活跃订单拦截）。
2026-12-06 两轮迭代：交付验收流程 + 上传/禁删/防重接取。

## 认证（手机号体系，邮箱已废弃）
邮箱体系废弃原因：supabase.co 国内不可达。手机号体系：
- `phone_users`（phone → profile_id, password）；`sms_codes`（验证码，RLS 已关，函数内部校验）
- `phone_auth` RPC（SECURITY DEFINER，5 参数版：register/login_code/login_password）
- Edge Function `sms-send`：演示模式（码回传页面）/阿里云（配 ALIYUN_* Secrets 后真实发送）
- 前端：手机号+验证码/密码界面，session 存 localStorage（phone_session）
- profiles 的 auth.users 外键已删除；手机用户 profile 用 gen_random_uuid()
- ⚠️ 关键教训：手机号体系**没有真实 Supabase auth 会话，`auth.uid()` 恒为 NULL**！
  2026-12-06 之前 accept_task 没校验归属所以没炸；新写的 submit_order/review_order
  第一版用 auth.uid() 做归属校验，线上必失败。已全部改为显式传 `p_actor_id` 参数。
  以后写 SECURITY DEFINER 函数一律传 actor_id，别用 auth.uid()。

## 数据库结构
- profiles（id uuid 主键,nickname,role）；services（任务：status active/in_progress/closed，image_url）
- orders（接取记录：status pending/accepted/**submitted**/completed/cancelled，**deliverable_url**）；phone_users；sms_codes
- Storage bucket `uploads`（public，SQL 建：insert into storage.buckets…；storage.objects RLS insert/select 均 true）
- 函数：accept_task / complete_task / submit_order(p_order_id, p_actor_id) /
  review_order(p_order_id, p_actor_id, p_approved) / phone_auth / is_email_confirmed
- RLS：services、orders、profiles 的读/写策略均已放宽为 using(true)（手机号用户无 auth 会话，
  数据隔离由业务层保证——大厅只看别人的任务、我的任务按 profile_id 过滤）。
  ⚠️ 2026-12-06 教训：凡是 `auth.uid()` 的 RLS 策略对手机号用户都等于拒绝（auth.uid() 恒 NULL），
  profiles 的 insert/update 曾因此拦住发布兜底补建，报「new row violates row-level security
  policy for table "profiles"」；orders 的 update 也曾拦交付文件 URL 写入（PATCH 204 但 0 行生效，
  无报错——**RLS 拦截可能不报错只静默失效**）。已全部放宽；以后加策略别用 auth.uid()。

## 凭据（新会话需要用户重新提供）
- GitHub Token：用户自己生成（Settings → Developer settings → Tokens，只勾 repo）
- Supabase PAT：supabase.com/dashboard/account/tokens 生成（Full access）
- anon key / service_role key：见本对话历史或 Supabase Dashboard → Settings → API

## 部署流程
```bash
cd /root/workspace/order-platform
git add -A && git commit -m "..."
git remote set-url origin https://x-access-token:<GITHUB_TOKEN>@github.com/tanzhiping/order-platform.git
git push origin master:gh-pages   # 网络不稳，失败重试几次
git remote set-url origin https://github.com/tanzhiping/order-platform.git
# 等 1-2 分钟 Pages 重建，浏览器验证
```
Edge Function 部署：`SUPABASE_ACCESS_TOKEN=<PAT> npx supabase functions deploy <name> --project-ref zwkhferqubmohdzqqvzz --no-verify-jwt --yes`
SQL 迁移：POST https://api.supabase.com/v1/projects/zwkhferqubmohdzqqvzz/database/query
（一次一条语句；`$$` 函数体别用 split(";") 拆）

## 环境备忘
- 本机无 curl/wget，下载用 python urllib；外网慢，git push 常 TLS 中断需重试
- playwright 在 /tmp/pwtest（chromium 已装）；域名 anycast 偶发不通，脚本要带 goto 重试
- 测试数据用完即清：删 services/orders/profiles 级联 + phone_users + auth.users（按手机号 like 过滤）。
  ⚠️ 2026-12-06 起数据库里有**用户自己的测试任务**（标题「1」「2」「3」「4」），清理时按标题排除，别误删
- ⚠️ supabase.co 从国内访问很慢：Storage 上传一次约 30-40 秒，测试脚本要等够（waitNewToast 模式），
  短等待会误判「没生效」；toast 可能残留上一步文案，以数据库查询为准
- 验证码演示模式：阿里云凭据未配。真实短信需用户开通阿里云短信（AccessKey+签名+模板）
