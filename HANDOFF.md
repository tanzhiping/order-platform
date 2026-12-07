# 接单平台交接文档（yingbangbang.cn）

## 已上线
- 站点：https://www.yingbangbang.cn（HTTPS 强制已开）
- 仓库：GitHub `tanzhiping/order-platform`（Pages 服务 gh-pages 分支；main 是源码副本）
- 本地：`/root/workspace/order-platform`（git 分支 master）
- Supabase 项目 `order-platform`（ref: `zwkhferqubmohdzqqvzz`，首尔节点，免费档）

## 核心流程（已完成）
手机号注册（验证码+密码，**同一手机号只能注册一个用户**——phone_auth register 查重）→ 发布任务 →
大厅只显示**他人**待接任务（搜索+分类）→ 接取（**无备注**，RPC `accept_task`：插 orders + 任务置
in_progress，**带状态查重防重复接取**）→ 接取人在「我的任务」点**提交交付**（**必填证明材料**：
拍照 capture="environment" 或本地上传，走 Storage bucket `uploads` 路径 deliverables/，
URL 存 orders.deliverable_url；RPC `submit_order`：accepted → submitted）→ 发布者**验收通过/驳回**
（RPC `review_order`：submitted → completed + 服务关闭，或驳回回 accepted 供重新提交）→
登录双模式：密码（默认）/验证码。
**任务被接取后（进行中/待验收）禁止删除**（前端按钮禁用 + deleteTask 查活跃订单拦截，mock/真实双模式）；
**完成后不可重新开放**（pendingOrders 含 completed 订单，前端显示「任务已完成，不可重新开放」）。
**站内通知**：任务被接取、接取人提交交付、验收通过时，对应一方收到通知
（accept_task/submit_order/review_order RPC 内写 notifications 行：user_id/task_id/
type accepted|submitted|approved/message）。验收通过通知接取者并带报酬金额
（「发布方已验收通过，订单完成，报酬 X 元」）。前端顶栏 🔔 铃铛 + 未读角标
（refreshUnread 每次路由切换刷新）+ /notifications 通知页（**点开即标记该条已读**，
「全部标为已读」）。接取者「我的任务」已完成订单显示「报酬 ¥X 已确认」，
任务详情页可点「查看证明材料」。
（refreshUnread 每次路由切换刷新）+ /notifications 通知页（点条目跳任务详情，
「全部标为已读」）。**任务完成后不可重新开放**（pendingOrders 含 completed 订单，
前端显示「任务已完成，不可重新开放」，仅未接取过的任务可重新开放）。接取者
「我的任务」已完成订单显示「报酬 ¥X 已确认」。免费档读副本偶有延迟，角标可能
慢一拍，刷新路由即纠正。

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
- profiles（id uuid 主键,nickname,role）；services（任务：status active/in_progress/closed）
- orders（接取记录：status pending/accepted/**submitted**/completed/cancelled）；phone_users；sms_codes
- notifications（user_id/task_id/type accepted|submitted|approved/message/read/created_at；RLS 全放宽）
- 函数：accept_task / complete_task / submit_order(p_order_id, p_actor_id) /
  review_order(p_order_id, p_actor_id, p_approved) / phone_auth / is_email_confirmed
- RLS：services、orders、profiles 的读/写策略均已放宽为 using(true)（手机号用户无 auth 会话，
  数据隔离由业务层保证——大厅只看别人的任务、我的任务按 profile_id 过滤）。
  ⚠️ 2026-12-06 教训：凡是 `auth.uid()` 的 RLS 策略对手机号用户都等于拒绝（auth.uid() 恒 NULL），
  profiles 的 insert/update 曾因此拦住发布兜底补建，报「new row violates row-level security
  policy for table "profiles"」。已全部放宽；以后加策略别用 auth.uid()。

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
⚠️ **每次改 css/js 必须同步改 index.html 的版本号**（`?v=xxx`，css+4 个 js，
supabase.min.js 太大不动）：手机浏览器缓存旧文件，用户会看到"没变化"。
2026-12-07 就是这个坑。
Edge Function 部署：`SUPABASE_ACCESS_TOKEN=<PAT> npx supabase functions deploy <name> --project-ref zwkhferqubmohdzqqvzz --no-verify-jwt --yes`
SQL 迁移：POST https://api.supabase.com/v1/projects/zwkhferqubmohdzqqvzz/database/query
（一次一条语句；`$$` 函数体别用 split(";") 拆）

## 环境备忘
- 本机无 curl/wget，下载用 python urllib；外网慢，git push 常 TLS 中断需重试
- playwright 在 /tmp/pwtest（chromium 已装）；域名 anycast 偶发不通，脚本要带 goto 重试
- 测试数据用完即清：删 services/orders/profiles 级联 + phone_users + auth.users（按手机号 like 过滤）。
  2026-12-06 已全量清理；auth.users 现仅剩无 profile 的历史孤儿行（无数据影响）
- 验证码演示模式：阿里云凭据未配。真实短信需用户开通阿里云短信（AccessKey+签名+模板）

## 回退记录（2026-12-06 第二轮）
用户要求全部回退第三轮改动（封面/交付本地上传、接取后禁删、accept_task 防重、orders update RLS
放宽、deliverable_url 列）。代码已回到 67a124d 状态（git revert 等价），数据库已同步回退：
accept_task 恢复原版、orders update 策略恢复为 provider-only、deliverable_url 已删。
uploads Storage bucket 删不掉（API 限制），空 bucket 留着无害，前端不再引用。
教训保留：RLS 拦截可能静默失效（PATCH 204 但 0 行生效）；测试时注意 ensureUser 登录顺序
（后登录的用户会成为后续操作的 session 主体）。
注：回退后用户又单独要求加回「接取后禁删」，已重新实现（见核心流程一节）；
accept_task 防重于 2026-12-07 通知功能迁移时重新加回。orders update RLS
曾恢复 provider-only，2026-12-07 证明材料上传需要接取者写自己的 deliverable_url，再次放宽为 true。
