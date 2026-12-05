# 接单平台（多用户市场）

有域名、没服务器也能跑：**纯静态前端 + Supabase 免费数据库**，部署到 GitHub Pages，域名解析即可上线。

## 功能

- 客户：注册/登录 → 浏览服务（搜索、分类）→ 提交订单 → 查看订单状态
- 服务者：注册后一键开通 → 发布/编辑/下架服务 → 接单/标记完成
- 订单状态机：待接单 → 已接单 → 已完成（客户取消可后续加）
- 权限：Supabase RLS 保护，买卖双方各只能看到自己的订单

## 一、初始化数据库（5 分钟）

1. 注册 [supabase.com](https://supabase.com)（免费档够用），新建项目
2. 左侧 SQL Editor，把 `supabase/schema-clean.sql` 整段粘贴执行（建表 + RLS + 注册自动建档案的触发器）
3. 设置 → API，复制 **Project URL** 和 **anon public key**
4. Authentication → Settings，把 **Confirm email** 暂时关掉（测试期免邮箱验证；正式上线再打开）

## 二、配置

`js/config.js` 默认 `mock: true`：数据存在浏览器 localStorage，**无需任何账号**，注册→发布→下单→接单全流程直接可玩，填个邮箱密码就行。

接真实库：把 `mock` 改成 `false`，并填 Supabase 的 url / anon key（见下一步）。

## 三、部署上线（GitHub Pages）

```bash
cd order-platform
git init && git add . && git commit -m "init"
# 在 GitHub 建仓库后：
git remote add origin git@github.com:<你>/<仓库>.git
git push -u origin main
```

仓库 Settings → Pages → Source 选 `main` 分支、目录 `/ (root)`，几分钟后拿到
`https://<用户名>.github.io/<仓库>/`。

## 四、绑定你的域名

DNS 服务商（域名在哪买就在哪改）加两条记录：

| 类型 | 主机记录 | 值 |
|---|---|---|
| CNAME | www | `<用户名>.github.io` |
| A | @ | 146.75.199.230（或跟随 GitHub 官方文档的 IP 列表） |

GitHub 仓库 Settings → Pages → Custom domain 填入你的域名，勾选 Enforce HTTPS。
（想省事也可以把 DNS 托管到 Cloudflare，用它的 Workers 静态托管，步骤类似。）

## 五、可选增强（后续迭代）

- 支付/担保：接入 Stripe 或微信支付（需营业执照，先人工收款也行）
- 评价系统、站内 IM、消息通知（Supabase Realtime 免费档支持）
- 图片上传：改用 Supabase Storage 存服务封面图

## 目录结构

```
order-platform/
├── index.html          入口
├── css/style.css       样式
├── js/config.js        Supabase 配置（部署前填写）
├── js/db.js            数据访问层
├── js/app.js           路由 + 视图
└── supabase/schema.sql 建表语句 + RLS
```
