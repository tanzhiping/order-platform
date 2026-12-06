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

## 注册/登录
**邮箱验证已关闭**（autoconfirm 开）：国内网络打不开 supabase.co（被墙超时），
验证链接永远打不开，邮箱验证对国内用户不可用。历史账号已全部确认。
注册即通过、登录直接进应用。如果未来要做邮箱验证，需国内可达的自建验证通道。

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
