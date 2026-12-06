# 接单平台交接文档（yingbangbang.cn）

## 已上线
- 站点：https://www.yingbangbang.cn（HTTPS 强制已开）
- 仓库：GitHub `tanzhiping/order-platform`（Pages 服务 gh-pages 分支；main 是源码副本）
- 本地：`/root/workspace/order-platform`（git 分支 master）
- Supabase 项目 `order-platform`（ref: `zwkhferqubmohdzqqvzz`，首尔节点，免费档）

## 核心流程（已完成）
手机号注册（验证码+密码）→ 发布任务 → 大厅只显示**他人**待接任务（搜索+分类）→ 接取（填备注，
RPC `accept_task`：插 orders + 任务置 in_progress）→ 「我的任务」分我发布的/我接取的 → 标记完成。
登录双模式：密码登录（默认）/ 验证码登录（切换）。

## 认证（手机号体系，邮箱已废弃）
邮箱体系废弃原因：supabase.co 国内不可达。手机号体系：
- `phone_users`（phone → profile_id, password）；`sms_codes`（验证码，RLS 已关，函数内部校验）
- `phone_auth` RPC（SECURITY DEFINER，5 参数版：register/login_code/login_password）
- Edge Function `sms-send`：演示模式（码回传页面）/阿里云（配 ALIYUN_* Secrets 后真实发送）
- 前端：手机号+验证码/密码界面，session 存 localStorage（phone_session）
- profiles 的 auth.users 外键已删除；手机用户 profile 用 gen_random_uuid()

## 数据库结构
- profiles（id uuid 主键,nickname,role）；services（任务：status active/in_progress/closed）
- orders（接取记录）；phone_users；sms_codes
- 函数：accept_task / complete_task / phone_auth / is_email_confirmed
- RLS：services 和 orders 的读/写策略已放宽为 using(true)（手机号用户无 auth 会话，
  数据隔离由业务层保证——大厅只看别人的任务、我的任务按 profile_id 过滤）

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
- 测试数据用完即清；清理 profiles 时排除真实用户（auth.users 回填法）
- 验证码演示模式：阿里云凭据未配。真实短信需用户开通阿里云短信（AccessKey+签名+模板）
