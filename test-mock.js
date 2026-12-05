/* mock 数据层自动化测试：node test-mock.js */
const fs = require("fs");

// 浏览器全局对象打桩
global.window = {};
global.localStorage = {
  _s: {},
  getItem(k) { return k in this._s ? this._s[k] : null; },
  setItem(k, v) { this._s[k] = String(v); },
  removeItem(k) { delete this._s[k]; },
};
global.crypto = { randomUUID: () => "uuid-" + Math.random().toString(36).slice(2, 10) };
global.alert = (m) => { throw new Error("alert: " + m); };

const src = ["js/config.js", "js/auth.js", "js/db.js"]
  .map((f) => fs.readFileSync(f, "utf8")).join("\n");
const { DB, Auth } = new Function(src + "\nreturn { DB, Auth };")();

const assert = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exit(1); } };

(async () => {
  // 1. 注册服务者
  await Auth.signUp({ email: "prov@demo.com", password: "123456", options: { data: { nickname: "小明" } } });
  const { data: { session } } = await Auth.getSession();
  assert(session.user.email === "prov@demo.com", "登录态");
  let p = await DB.getProfile(session.user.id);
  assert(p.nickname === "小明" && p.role === "customer", "注册自动建档案");

  // 2. 开通服务者并发布服务
  await DB.updateProfile(p.id, { role: "provider" });
  const svc = await DB.createService({
    provider_id: p.id, title: "LOGO设计", description: "极简风LOGO",
    price: 200, category: "设计",
  });
  const svc2 = await DB.createService({
    provider_id: p.id, title: "翻译", description: "中英互译",
    price: 80, category: "写作",
  });

  // 3. 市场列表：搜索 + 分类
  let list = await DB.listServices({});
  assert(list.length === 2 && list[0].provider.nickname === "小明", "列表带服务者昵称");
  list = await DB.listServices({ keyword: "LOGO" });
  assert(list.length === 1 && list[0].title === "LOGO设计", "关键词搜索");
  list = await DB.listServices({ category: "写作" });
  assert(list.length === 1 && list[0].title === "翻译", "分类过滤");

  // 4. 客户下单
  const order = await DB.createOrder({
    service_id: svc.id, customer_id: "cust-1", provider_id: p.id,
    note: "要蓝色", contact: "13800000000",
  });
  assert(order.status === "pending", "新订单为待接单");

  // 5. 服务者接单 → 完成
  await DB.setOrderStatus(order.id, "accepted");
  await DB.setOrderStatus(order.id, "completed");
  const provOrders = await DB.myOrdersAsProvider(p.id);
  assert(provOrders.length === 1 && provOrders[0].status === "completed", "服务者订单列表");
  assert(provOrders[0].service.title === "LOGO设计" && provOrders[0].service.price === 200, "订单带服务快照");
  const custOrders = await DB.myOrdersAsCustomer("cust-1");
  assert(custOrders.length === 1 && custOrders[0].service.title === "LOGO设计", "客户订单列表");

  // 6. 下架服务后不再展示，订单保留
  await DB.updateService(svc.id, { status: "closed" });
  list = await DB.listServices({});
  assert(list.length === 1 && list[0].title === "翻译", "下架后隐藏");

  // 7. 错误路径
  let threw = false;
  try { await DB.createOrder({ service_id: "不存在", customer_id: "c", provider_id: "p" }); }
  catch { threw = true; }
  assert(threw, "下单不存在服务应报错");
  threw = false;
  try { await Auth.signInWithPassword({ email: "prov@demo.com", password: "wrong" }); }
  catch { threw = true; }
  assert(threw, "错误密码登录应报错");

  console.log("MOCK DB TESTS PASSED ✓");
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });
