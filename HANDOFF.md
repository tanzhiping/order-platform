# 接单平台交接文档（yingbangbang.cn）

## 已上线
- 站点：https://www.yingbangbang.cn（HTTPS 强制已开）
- 代码仓库：GitHub `tanzhiping/order-platform`（Pages 服务 gh-pages 分支；main 是源码副本）
- 本地工作目录：`/root/workspace/order-platform`（git 分支 master）
- 数据库：Supabase 项目 `order-platform`（ref: `zwkhferqubmohdzqqvzz`，首尔节点，免费档）
  - anon key / service_role key / PAT 在本对话历史里；PAT 也可在 Supabase → Account settings → Access Tokens 找到

## 业务流程（已完成）
发布任务（任意登录用户）→ 任务大厅只显示**他人**的待接任务（搜索+分类）→ 接取（填备注，
走 RPC `accept_task`：插 orders + 服务置 in_progress）→ 「我的任务」分我发布的/我接取的 →
接取者可标记完成（RPC `complete_task`）。RLS：orders 买卖双方各见自己；services 全读、
本人写。

## 注册/登录（已改为手机号）
**邮箱注册登录已废弃**（supabase.co 国内不可达）。现为手机号 + 短信验证码：
- `phone_users` 表（phone → profile_id）；`sms_codes` 表（验证码，RLS 已关，函数内部校验）
- `phone_auth` RPC（SECURITY DEFINER）：验证码校验 → register/login 两分支，手机号用户档案用
  gen_random_uuid() 生成（profiles 的 auth.users 外键已删除，手机/邮箱用户共存）
- Edge Function `sms-send`：演示模式（码回传页面）/ 阿里云短信（配 ALIYUN_* Secrets 后真实发送）
- 前端：手机号+验证码界面，60 秒倒计时；session 存 localStorage（phone_session）
- 注意：profiles_id_fkey 已删，测试清理 profiles 时要排除真实用户（auth.users 回填法）

## 已移除（勿重建）
支付相关全部移除（用户明确要求）：无支付页、无 Edge Function、orders 无 payment_status 列。
人工收款模式。

## 关键文件
- `js/app.js` 路由+视图；`js/db.js` 数据层（mock/真实双实现）；`js/auth.js` 认证封装；
  `js/config.js` Supabase 连接（mock:false 真实模式）；`js/supabase.min.js` 自托管（jsdelivr
  国内会挂，别换回 CDN）；`supabase/schema-clean.sql` 建表存档；`supabase/functions/` 已空。

## 部署流程（改完代码后）
```bash
cd /root/workspace/order-platform
git add -A && git commit -m "..."
git remote set-url origin https://x-access-token:<GITHUB_TOKEN>@github.com/tanzhiping/order-platform.git
git push origin master:gh-pages   # 网络不稳，失败重试几次
git remote set-url origin https://github.com/tanzhiping/order-platform.git
# 等 1-2 分钟 Pages 重建，浏览器验证
```
GitHub Token 在本对话历史（ghp_0zR2...，用完建议轮换）。

## 环境备忘
- 本机无 curl/wget，下载用 python urllib；外网慢，git push 常 TLS 中断需重试
- 验证用 playwright 在 /tmp/pwtest（chromium 已装）；域名 anycast 偶发不通，脚本要带 goto 重试
- Supabase SQL API 一次只跑一条语句；`$$` 函数体里的分号别用 split(";") 拆
- 用户手机浏览器实测优先；测试数据用完即清（delete from profiles 级联清空）
