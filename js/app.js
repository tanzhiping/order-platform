/* ===== 主应用：路由 + 视图 ===== */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "¥" + Number(n || 0).toLocaleString("zh-CN");

function toast(msg) {
  let t = $("#toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 2500);
}

/* ---------- 全局状态 ---------- */
const state = { user: null, profile: null };

async function loadUser() {
  const { data: { session } } = await Auth.getSession();
  if (session?.user) {
    try {
      state.user = session.user;
      state.profile = await DB.getProfile(session.user.id);
    } catch (e) { /* 档案尚未建好（老用户），忽略 */ }
  }
  renderNav();
}

async function requireLogin() {
  if (!state.user) {
    location.hash = "#/login";
    return false;
  }
  return true;
}

function renderNav() {
  const nav = $("#nav-auth");
  if (!state.user) {
    nav.innerHTML = `<a href="#/login">登录 / 注册</a>`;
    return;
  }
  const isProvider = state.profile?.role === "provider";
  nav.innerHTML = `
    <a href="#/orders">我的订单</a>
    ${isProvider ? `<a href="#/provider">工作台</a>` : `<a href="#/become-provider">成为服务者</a>`}
    <a href="#/profile">${esc(state.user.email)}</a>
    <a href="#" id="logout">退出</a>`;
  $("#logout").onclick = async (e) => {
    e.preventDefault();
    await Auth.signOut();
    state.user = null; state.profile = null;
    location.hash = "#/";
    renderNav();
  };
}

/* ---------- 视图：首页（市场） ---------- */
const CATEGORIES = ["设计", "写作", "翻译", "编程", "视频", "摄影", "生活服务", "其他"];

async function viewHome() {
  const view = $("#view");
  view.innerHTML = `
    <section class="hero">
      <h1>找到靠谱的服务者，下单省心</h1>
      <div class="search-row">
        <input id="kw" placeholder="搜索服务，如：LOGO设计">
        <button id="go-search">搜索</button>
      </div>
      <div class="chips" id="cats"></div>
    </section>
    <section id="list-wrap">
      <h2 class="section-title">全部服务</h2>
      <section id="list" class="grid"><p class="loading">加载中…</p></section>
    </section>`;

  let category = "";
  const chips = $("#cats");
  chips.innerHTML = `<button class="chip ${category === "" ? "on" : ""}" data-c="">全部</button>` +
    CATEGORIES.map((c) =>
      `<button class="chip ${c === category ? "on" : ""}" data-c="${esc(c)}">${esc(c)}</button>`
    ).join("");
  chips.onclick = (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;
    category = btn.dataset.c;
    chips.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", b === btn));
    renderList();
  };
  $("#go-search").onclick = renderList;
  $("#kw").addEventListener("keydown", (e) => { if (e.key === "Enter") renderList(); });

  async function renderList() {
    const list = $("#list");
    list.innerHTML = `<p class="loading">加载中…</p>`;
    try {
      const kw = $("#kw").value.trim();
      const items = await DB.listServices({ keyword: kw, category });
      if (!items.length) {
        list.innerHTML = `<p class="empty">还没有服务，<a href="#/become-provider">第一个发布服务</a></p>`;
        return;
      }
      list.innerHTML = items.map(cardHtml).join("");
      list.querySelectorAll("[data-goto]").forEach((a) =>
        a.onclick = () => { location.hash = "#/service/" + a.dataset.goto; });
    } catch (e) {
      list.innerHTML = `<p class="error">加载失败：${esc(e.message)}</p>`;
    }
  }
  renderList();
}

function cardHtml(s) {
  const img = s.image_url
    ? `<img src="${esc(s.image_url)}" alt="">`
    : `<div class="ph">📦</div>`;
  return `
    <article class="card" data-goto="${s.id}">
      ${img}
      <div class="card-body">
        <h3>${esc(s.title)}</h3>
        <p class="desc">${esc(s.description.slice(0, 60))}${s.description.length > 60 ? "…" : ""}</p>
        <div class="card-foot">
          <span class="price">${money(s.price)}</span>
          <span class="who">${esc(s.provider?.nickname || "服务者")} · ${esc(s.category)}</span>
        </div>
      </div>
    </article>`;
}

/* ---------- 视图：服务详情 + 下单 ---------- */
async function viewService(id) {
  const view = $("#view");
  view.innerHTML = `<p class="loading">加载中…</p>`;
  let s;
  try { s = await DB.getService(id); }
  catch { view.innerHTML = `<p class="error">服务不存在或已下架</p>`; return; }

  const img = s.image_url
    ? `<img src="${esc(s.image_url)}" class="big-img" alt="">`
    : "";
  view.innerHTML = `
    ${img}
    <div class="detail">
      <h1>${esc(s.title)}</h1>
      <div class="meta">
        <span class="price big">${money(s.price)}</span>
        <span>${esc(s.category)}</span> ·
        <span>服务者：${esc(s.provider?.nickname || "匿名")}</span>
      </div>
      <p class="desc-full">${esc(s.description)}</p>

      <h2>我要下单</h2>
      <form id="order-form">
        <label>联系方式（手机/微信）
          <input name="contact" required placeholder="怎么联系到你">
        </label>
        <label>需求备注
          <textarea name="note" rows="4" placeholder="描述你的需求、交付时间等"></textarea>
        </label>
        <button class="primary" type="submit">提交订单</button>
      </form>
    </div>`;

  $("#order-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (!state.user) { location.hash = "#/login"; return; }
    try {
      const order = await DB.createOrder({
        service_id: s.id,
        customer_id: state.user.id,
        provider_id: s.provider_id,
        note: fd.get("note") || null,
        contact: fd.get("contact"),
      });
      toast("下单成功，等待服务者接单");
      location.hash = "#/orders";
    } catch (err) { toast("下单失败：" + err.message); }
  };
}

/* ---------- 视图：登录 / 注册 ---------- */
function viewAuth(mode) {
  const view = $("#view");
  const isReg = mode === "register";
  view.innerHTML = `
    <div class="auth-card">
      <h1>${isReg ? "注册" : "登录"}</h1>
      <form id="auth-form">
        <label>邮箱<input type="email" name="email" required></label>
        <label>密码<input type="password" name="password" required minlength="6"></label>
        ${isReg ? `<label>昵称<input name="nickname" required placeholder="别人看到的名字"></label>` : ""}
        <button class="primary" type="submit">${isReg ? "注册" : "登录"}</button>
      </form>
      <p class="switch">
        ${isReg
          ? `已有账号？<a href="#/login">去登录</a>`
          : `没有账号？<a href="#/register">免费注册</a>`}
      </p>
    </div>`;

  $("#auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const email = fd.get("email"), password = fd.get("password");
    try {
      let res;
      if (isReg) {
        res = await Auth.signUp({
          email, password,
          options: { data: { nickname: fd.get("nickname") } },
        });
        if (res.data?.error || !res.data?.user)
          throw new Error(res.data?.error?.message || "注册失败");
        toast("注册成功");
      } else {
        res = await Auth.signInWithPassword({ email, password });
        if (res.data?.error || !res.data?.user)
          throw new Error(res.data?.error?.message || "邮箱或密码错误");
        toast("登录成功");
      }
      // 关键：刷新本地登录态，否则后续 requireLogin 全部失败
      await loadUser();
      location.hash = "#/";
    } catch (err) { toast(err.message || "操作失败"); }
  };
}

/* ---------- 视图：成为服务者 ---------- */
async function viewBecomeProvider() {
  const view = $("#view");
  if (!(await requireLogin())) return;
  if (state.profile?.role === "provider") {
    view.innerHTML = `<p class="empty">你已经是服务者了，<a href="#/provider">去工作台</a></p>`;
    return;
  }
  view.innerHTML = `
    <div class="auth-card">
      <h1>成为服务者</h1>
      <p>开启后你就可以发布服务、接收订单。</p>
      <button class="primary" id="go-provider">开启服务者身份</button>
      <p class="switch"><a href="#/">返回首页</a></p>
    </div>`;
  $("#go-provider").onclick = async () => {
    try {
      await DB.updateProfile(state.user.id, { role: "provider" });
      state.profile = await DB.getProfile(state.user.id);
      toast("已开启，去发布你的第一个服务吧");
      location.hash = "#/provider";
    } catch (e) { toast(e.message); }
  };
}

/* ---------- 视图：服务者工作台 ---------- */
async function viewProvider() {
  const view = $("#view");
  if (!(await requireLogin())) return;
  if (state.profile?.role !== "provider") { location.hash = "#/become-provider"; return; }

  const services = await DB.myServices(state.user.id).catch(() => []);
  const orders = await DB.myOrdersAsProvider(state.user.id).catch(() => []);
  const pending = orders.filter((o) => o.status === "pending").length;

  view.innerHTML = `
    <h1>工作台</h1>
    <div class="stat-row">
      <div class="stat"><b>${services.length}</b><span>在售服务</span></div>
      <div class="stat"><b>${orders.length}</b><span>总订单</span></div>
      <div class="stat"><b>${pending}</b><span>待接单</span></div>
    </div>

    <h2>发布新服务</h2>
    <form id="svc-form" class="svc-form">
      <label>标题<input name="title" required placeholder="如：LOGO设计"></label>
      <label>描述<textarea name="description" rows="3" required placeholder="服务内容、交付标准"></textarea></label>
      <div class="row2">
        <label>价格<input name="price" type="number" min="0" step="0.01" required placeholder="0"></label>
        <label>分类<select name="category">${CATEGORIES.map((c) =>
          `<option>${esc(c)}</option>`).join("")}</select></label>
      </div>
      <label>封面图链接（可选）<input name="image_url" placeholder="https://…"></label>
      <button class="primary" type="submit">发布</button>
    </form>

    <h2>我的服务</h2>
    <div id="svc-list" class="svc-list"></div>

    <h2>收到的订单</h2>
    <div id="ord-list" class="ord-list"></div>`;

  const svcList = $("#svc-list");
  svcList.innerHTML = services.length
    ? services.map((s) => `
      <div class="svc-item">
        <div>
          <b>${esc(s.title)}</b>
          <span class="tag ${s.status === "closed" ? "off" : ""}">${s.status === "closed" ? "已关闭" : "在售"}</span>
          <p class="muted">${money(s.price)} · ${esc(s.category)}</p>
        </div>
        <div class="svc-ops">
          <button data-close="${s.id}">${s.status === "closed" ? "重新上架" : "关闭"}</button>
          <button data-del="${s.id}" class="danger">删除</button>
        </div>
      </div>`).join("")
    : `<p class="empty">还没有发布服务</p>`;
  svcList.querySelectorAll("[data-close]").forEach((b) => b.onclick = async () => {
    const s = services.find((x) => x.id === b.dataset.close);
    await DB.updateService(s.id, { status: s.status === "closed" ? "active" : "closed" });
    viewProvider();
  });
  svcList.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("删除这个服务？关联订单也会删除。")) return;
    await DB.deleteService(b.dataset.del);
    viewProvider();
  });

  $("#svc-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await DB.createService({
      provider_id: state.user.id,
      title: fd.get("title"),
      description: fd.get("description"),
      price: Number(fd.get("price")),
      category: fd.get("category"),
      image_url: fd.get("image_url") || null,
    });
    toast("发布成功");
    viewProvider();
  };

  const ordList = $("#ord-list");
  ordList.innerHTML = orders.length
    ? orders.map(orderRowHtml).join("")
    : `<p class="empty">暂时没有订单</p>`;
  ordList.querySelectorAll("[data-accept]").forEach((b) => b.onclick = async () => {
    await DB.setOrderStatus(b.dataset.accept, "accepted");
    toast("已接单");
    viewProvider();
  });
  ordList.querySelectorAll("[data-complete]").forEach((b) => b.onclick = async () => {
    await DB.setOrderStatus(b.dataset.complete, "completed");
    toast("已标记完成");
    viewProvider();
  });
}

const STATUS_TEXT = { pending: "待接单", accepted: "已接单", completed: "已完成", cancelled: "已取消" };

function orderRowHtml(o) {
  const btns = o.status === "pending"
    ? `<button class="primary small" data-accept="${o.id}">接单</button>`
    : o.status === "accepted"
      ? `<button class="small" data-complete="${o.id}">标记完成</button>`
      : "";
  return `
    <div class="ord-item">
      <div>
        <b>${esc(o.service?.title || "已删除的服务")}</b>
        <span class="tag">${STATUS_TEXT[o.status] || o.status}</span>
        <p class="muted">${esc(o.service?.price ? money(o.service.price) : "")} · ${
          new Date(o.created_at).toLocaleString("zh-CN")}</p>
        <p class="muted">联系：${esc(o.contact)}</p>
        ${o.note ? `<p class="muted">备注：${esc(o.note)}</p>` : ""}
      </div>
      <div>${btns}</div>
    </div>`;
}

/* ---------- 视图：我的订单（客户视角） ---------- */
async function viewOrders() {
  const view = $("#view");
  if (!(await requireLogin())) return;
  const orders = state.profile?.role === "provider"
    ? await DB.myOrdersAsProvider(state.user.id).catch(() => [])
    : await DB.myOrdersAsCustomer(state.user.id).catch(() => []);
  view.innerHTML = `<h1>我的订单</h1>` +
    (orders.length
      ? `<div class="ord-list">${orders.map(orderRowHtml).join("")}</div>`
      : `<p class="empty">还没有订单，<a href="#/">去逛逛</a></p>`);
}

/* ---------- 视图：个人资料 ---------- */
function viewProfile() {
  const view = $("#view");
  if (!(state.user)) { location.hash = "#/login"; return; }
  view.innerHTML = `
    <div class="auth-card">
      <h1>个人资料</h1>
      <form id="pf-form">
        <label>昵称<input name="nickname" required value="${esc(state.profile?.nickname || "")}"></label>
        <p class="muted">身份：${state.profile?.role === "provider" ? "服务者" : "客户"}</p>
        <button class="primary" type="submit">保存</button>
      </form>
      <p class="switch"><a href="#/">返回首页</a></p>
    </div>`;
  $("#pf-form").onsubmit = async (e) => {
    e.preventDefault();
    const nickname = new FormData(e.target).get("nickname");
    try {
      await DB.updateProfile(state.user.id, { nickname });
      state.profile = await DB.getProfile(state.user.id);
      renderNav();
      toast("已保存");
    } catch (err) { toast(err.message); }
  };
}

/* ---------- 路由 ---------- */
const routes = {
  "/": viewHome,
  "/login": () => viewAuth("login"),
  "/register": () => viewAuth("register"),
  "/service": (id) => viewService(id),
  "/become-provider": viewBecomeProvider,
  "/provider": viewProvider,
  "/orders": viewOrders,
  "/profile": viewProfile,
};

function router() {
  const hash = location.hash.replace(/^#/, "") || "/";
  const parts = hash.split("/").filter(Boolean);
  const path = "/" + (parts[0] || "");
  const param = parts[1] || "";
  const handler = routes[path] || viewHome;
  handler(param);
}

window.addEventListener("hashchange", router);
loadUser().then(() => {
  if (!location.hash) location.hash = "#/";
  router();
});
