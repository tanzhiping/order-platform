/* ===== 主应用：任务接单大厅 =====
   流程：任意登录用户发布任务 → 大厅展示他人待接任务 → 接取 → 完成 */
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

function showVerifyPanel(email) {
  const view = $("#view");
  view.innerHTML = `
    <div class="auth-card">
      <h1>验证邮件已发送</h1>
      <p class="muted">我们给 <b>${esc(email)}</b> 发了一封验证邮件，
        点击邮件里的链接完成验证，然后回来登录。</p>
      <p class="switch"><a href="#/login">去登录</a></p>
    </div>`;
}

async function loadUser() {
  const { data: { session } } = await Auth.getSession();
  if (session?.user) {
    state.user = session.user;
    // 邮箱验证强制：未验证的会话直接踢出
    const confirmed = await DB.checkEmailConfirmed(session.user.email).catch(() => true);
    if (confirmed) {
      try {
        state.profile = await DB.getProfile(session.user.id);
      } catch { /* 档案未建好，忽略 */ }
    } else {
      await Auth.signOut();
      state.user = null; state.profile = null;
      renderNav();
      if (location.hash === "/" || location.hash === "") {
        showVerifyPanel(session.user.email);
      }
      return;
    }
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
  nav.innerHTML = `
    <a href="#/publish">发布任务</a>
    <a href="#/mine">我的任务</a>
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

/* ---------- 视图：任务大厅 ---------- */
const CATEGORIES = ["设计", "写作", "翻译", "编程", "视频", "摄影", "生活服务", "其他"];

async function viewHome() {
  const view = $("#view");
  view.innerHTML = `
    <section class="hero">
      <h1>发布任务 · 大厅接单</h1>
      <div class="search-row">
        <input id="kw" placeholder="搜索任务，如：LOGO设计">
        <button id="go-search">搜索</button>
      </div>
      <div class="chips" id="cats"></div>
    </section>
    <section id="list-wrap">
      <h2 class="section-title">待接取任务</h2>
      <section id="list" class="grid"><p class="loading">加载中…</p></section>
    </section>`;

  let category = "";
  const chips = $("#cats");
  chips.innerHTML = `<button class="chip on" data-c="">全部</button>` +
    CATEGORIES.map((c) =>
      `<button class="chip" data-c="${esc(c)}">${esc(c)}</button>`).join("");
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
      // 大厅只显示别人的待接任务
      const items = await DB.listTasks({ keyword: kw, category, excludeUid: state.user?.id });
      if (!items.length) {
        list.innerHTML = `<p class="empty">大厅暂无任务，<a href="#/publish">去发布第一个</a></p>`;
        return;
      }
      list.innerHTML = items.map(taskCardHtml).join("");
      list.querySelectorAll("[data-goto]").forEach((a) =>
        a.onclick = () => { location.hash = "#/task/" + a.dataset.goto; });
    } catch (e) {
      list.innerHTML = `<p class="error">加载失败：${esc(e.message)}</p>`;
    }
  }
  renderList();
}

function taskCardHtml(t) {
  const img = t.image_url
    ? `<img src="${esc(t.image_url)}" alt="">`
    : `<div class="ph">📋</div>`;
  return `
    <article class="card" data-goto="${t.id}">
      ${img}
      <div class="card-body">
        <h3>${esc(t.title)}</h3>
        <p class="desc">${esc(t.description.slice(0, 60))}${t.description.length > 60 ? "…" : ""}</p>
        <div class="card-foot">
          <span class="price">${money(t.price)}</span>
          <span class="who">${esc(t.publisher?.nickname || "匿名")} · ${esc(t.category)}</span>
        </div>
      </div>
    </article>`;
}

/* ---------- 视图：任务详情 + 接取 ---------- */
async function viewTask(id) {
  const view = $("#view");
  view.innerHTML = `<p class="loading">加载中…</p>`;
  let t;
  try { t = await DB.getTask(id); }
  catch { view.innerHTML = `<p class="error">任务不存在或已关闭</p>`; return; }

  const img = t.image_url
    ? `<img src="${esc(t.image_url)}" class="big-img" alt="">`
    : "";
  const isMine = state.user && t.publisher_id === state.user.id;
  const canAccept = state.user && !isMine && t.status === "active";

  view.innerHTML = `
    ${img}
    <div class="detail">
      <h1>${esc(t.title)}</h1>
      <div class="meta">
        <span class="price big">${money(t.price)}</span>
        <span>${esc(t.category)}</span> ·
        <span>发布者：${esc(t.publisher?.nickname || "匿名")}</span>
        <span class="tag">${t.status === "active" ? "待接取" : t.status === "closed" ? "已关闭" : "进行中"}</span>
      </div>
      <p class="desc-full">${esc(t.description)}</p>

      ${canAccept
        ? `<h2>我来接取</h2>
           <form id="accept-form">
             <label>接单备注（可选）
               <textarea name="note" rows="3" placeholder="说明你打算怎么做、交付时间"></textarea>
             </label>
             <button class="primary" type="submit">接取这个任务</button>
           </form>`
        : !state.user
          ? `<p class="empty"><a href="#/login">登录</a>后即可接取任务</p>`
          : isMine
            ? `<p class="empty">这是你发布的任务，在<a href="#/mine">我的任务</a>里查看进度</p>`
            : `<p class="empty">该任务已被接取或关闭</p>`}
    </div>`;

  const form = $("#accept-form");
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const a = await DB.acceptTask({
          task_id: t.id,
          taker_id: state.user.id,
          publisher_id: t.publisher_id,
          note: new FormData(form).get("note") || null,
        });
        toast("接取成功，请完成支付");
        // 进入支付流程（RPC 返回 uuid 字符串或 {id} 对象，兼容两者）
        const orderId = typeof a === "string" ? a : a?.id;
        location.hash = "#/pay/" + orderId;
      } catch (err) { toast("接取失败：" + err.message); }
    };
  }
}

/* ---------- 视图：支付（微信扫码） ---------- */
async function viewPay(orderId) {
  const view = $("#view");
  if (!state.user) { location.hash = "#/login"; return; }

  view.innerHTML = `
    <div class="auth-card">
      <h1>支付悬赏</h1>
      <p class="muted">请使用微信扫码完成支付，付款后自动确认。</p>
      <div id="pay-amount" class="price big" style="text-align:center;margin:12px 0"></div>
      <div id="qr-box" class="qr-box"><p class="loading">生成支付二维码…</p></div>
      <p id="pay-status" class="muted" style="text-align:center"></p>
      <p class="switch"><a href="#/mine">稍后再付</a></p>
    </div>`;

  let codeUrl = "";
  try {
    const fnUrl = (window.SUPABASE_CONFIG.url || "") + "/functions/v1/wechat-pay";
    const res = await fetch(fnUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": window.SUPABASE_CONFIG.anonKey },
      body: JSON.stringify({ order_id: orderId }),
    });
    const data = await res.json();
    $("#pay-amount").textContent = money(data.amount ?? 0);
    if (data.mode === "native" && data.code_url && !data.code_url.includes("NOT_CONFIGURED")) {
      codeUrl = data.code_url;
      $("#qr-box").innerHTML =
        `<img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(codeUrl)}" alt="支付二维码">`;
      $("#pay-status").textContent = "等待支付…";
    } else {
      $("#qr-box").innerHTML = `<p class="empty">${esc(data.message || "微信支付未配置")}</p>`;
      $("#pay-status").textContent = "当前为演示模式：支付功能待商户凭据接入";
    }
  } catch (e) {
    $("#qr-box").innerHTML = `<p class="error">支付接口调用失败：${esc(e.message)}</p>`;
  }

  // 轮询支付状态（每 2 秒，最多 5 分钟）
  const started = Date.now();
  const timer = setInterval(async () => {
    if (Date.now() - started > 300000) { clearInterval(timer); return; }
    try {
      const { data, error } = await DB.getOrderPayment(orderId);
      if (error || !data) return;
      if (data.payment_status === "paid") {
        clearInterval(timer);
        toast("支付成功");
        location.hash = "#/mine";
      }
    } catch { /* 忽略轮询错误 */ }
  }, 2000);
}

/* ---------- 视图：发布任务 ---------- */
function viewPublish() {
  const view = $("#view");
  if (!state.user) { location.hash = "#/login"; return; }
  view.innerHTML = `
    <div class="auth-card">
      <h1>发布任务</h1>
      <form id="task-form">
        <label>任务标题<input name="title" required placeholder="如：帮我设计一个LOGO"></label>
        <label>任务描述<textarea name="description" rows="4" required placeholder="详细说明需求、交付标准"></textarea></label>
        <div class="row2">
          <label>悬赏金额<input name="price" type="number" min="0" step="0.01" required placeholder="0"></label>
          <label>分类<select name="category">${CATEGORIES.map((c) =>
            `<option>${esc(c)}</option>`).join("")}</select></label>
        </div>
        <label>封面图链接（可选）<input name="image_url" placeholder="https://…"></label>
        <button class="primary" type="submit">发布到大厅</button>
      </form>
      <p class="switch"><a href="#/">返回大厅</a></p>
    </div>`;

  $("#task-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await DB.createTask({
        publisher_id: state.user.id,
        title: fd.get("title"),
        description: fd.get("description"),
        price: Number(fd.get("price")),
        category: fd.get("category"),
        image_url: fd.get("image_url") || null,
      });
      toast("已发布到大厅");
      location.hash = "#/";
    } catch (err) { toast("发布失败：" + err.message); }
  };
}

/* ---------- 视图：我的任务（我发布的 + 我接取的） ---------- */
async function viewMine() {
  const view = $("#view");
  if (!(await requireLogin())) return;

  const [published, accepted] = await Promise.all([
    DB.myPublishedTasks(state.user.id).catch(() => []),
    DB.myAcceptedTasks(state.user.id).catch(() => []),
  ]);

  view.innerHTML = `
    <h1>我的任务</h1>
    <h2 class="section-title">我发布的（${published.length}）</h2>
    <div id="pub-list" class="ord-list"></div>
    <h2 class="section-title">我接取的（${accepted.length}）</h2>
    <div id="acc-list" class="ord-list"></div>`;

  const pubList = $("#pub-list");
  pubList.innerHTML = published.length
    ? published.map((t) => `
      <div class="ord-item">
        <div>
          <b>${esc(t.title)}</b>
          <span class="tag ${t.status === "active" ? "" : "off"}">${
            t.status === "active" ? "待接取" : t.status === "closed" ? "已关闭" : "进行中"}</span>
          <p class="muted">${money(t.price)} · ${esc(t.category)}</p>
        </div>
        <div class="svc-ops">
          ${t.status === "active"
            ? `<button data-close="${t.id}">关闭</button>`
            : `<button data-reopen="${t.id}">重新开放</button>`}
          <button data-del="${t.id}" class="danger">删除</button>
        </div>
      </div>`).join("")
    : `<p class="empty">还没有发布过任务，<a href="#/publish">去发布</a></p>`;
  pubList.querySelectorAll("[data-close]").forEach((b) => b.onclick = async () => {
    await DB.updateTask(b.dataset.close, { status: "closed" });
    toast("已关闭");
    viewMine();
  });
  pubList.querySelectorAll("[data-reopen]").forEach((b) => b.onclick = async () => {
    await DB.updateTask(b.dataset.reopen, { status: "active" });
    toast("已重新开放");
    viewMine();
  });
  pubList.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("删除这个任务？")) return;
    await DB.deleteTask(b.dataset.del);
    toast("已删除");
    viewMine();
  });

  const accList = $("#acc-list");
  accList.innerHTML = accepted.length
    ? accepted.map((a) => `
      <div class="ord-item">
        <div>
          <b>${esc(a.task?.title || "任务已删除")}</b>
          <span class="tag ${a.status === "completed" ? "off" : ""}">${
            { pending: "待开工", accepted: "进行中", completed: "已完成" }[a.status] || a.status}</span>
          ${a.payment_status === "paid"
            ? `<span class="tag">已支付</span>`
            : a.payment_status === "unpaid"
              ? `<span class="tag off">未支付</span>` : ""}
          <p class="muted">悬赏 ${money(a.task?.price || 0)} · 接取于 ${
            new Date(a.created_at).toLocaleString("zh-CN")}</p>
          ${a.note ? `<p class="muted">备注：${esc(a.note)}</p>` : ""}
        </div>
        <div class="svc-ops">
          ${a.status !== "completed"
            ? `<button class="primary small" data-done="${a.id}">标记完成</button>`
            : ""}
        </div>
      </div>`).join("")
    : `<p class="empty">还没有接取的任务，<a href="#/">去大厅看看</a></p>`;
  accList.querySelectorAll("[data-done]").forEach((b) => b.onclick = async () => {
    await DB.setAcceptanceStatus(b.dataset.done, "completed");
    toast("已标记完成");
    viewMine();
  });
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
        // 邮箱验证模式：注册后不自动登录，提示去邮箱点确认链接
        const card = document.querySelector(".auth-card");
        if (card) {
          card.innerHTML = `
            <h1>验证邮件已发送</h1>
            <p class="muted">我们给 <b>${esc(email)}</b> 发了一封验证邮件，
              点击邮件里的链接完成验证，然后回来登录。</p>
            <p class="switch"><a href="#/login">去登录</a></p>`;
        }
        toast("注册成功，请查收邮件");
        return;
      } else {
        res = await Auth.signInWithPassword({ email, password });
        if (res.data?.error || !res.data?.user) {
          // 客户端可能吞掉 email_not_confirmed 错误，统一先查验证状态
          const confirmed = await DB.checkEmailConfirmed(email);
          if (!confirmed) {
            toast("邮箱还没验证，请先到邮箱点击确认链接");
            return;
          }
          throw new Error(res.data?.error?.message || "邮箱或密码错误");
        }
        toast("登录成功");
        // 邮箱验证强制：未验证的登录直接踢回验证面板
        const confirmed = await DB.checkEmailConfirmed(email);
        if (!confirmed) {
          await Auth.signOut();
          showVerifyPanel(email);
          return;
        }
      }
      await loadUser();
      location.hash = "#/";
    } catch (err) { toast(err.message || "操作失败"); }
  };
}

/* ---------- 视图：个人资料 ---------- */
function viewProfile() {
  const view = $("#view");
  if (!state.user) { location.hash = "#/login"; return; }
  view.innerHTML = `
    <div class="auth-card">
      <h1>个人资料</h1>
      <form id="pf-form">
        <label>昵称<input name="nickname" required value="${esc(state.profile?.nickname || "")}"></label>
        <button class="primary" type="submit">保存</button>
      </form>
      <p class="switch"><a href="#/">返回大厅</a></p>
    </div>`;
  $("#pf-form").onsubmit = async (e) => {
    e.preventDefault();
    const nickname = new FormData(e.target).get("nickname");
    try {
      await DB.updateProfile(state.user.id, { nickname });
      state.profile = await DB.getProfile(state.user.id);
      toast("已保存");
    } catch (err) { toast(err.message); }
  };
}

/* ---------- 路由 ---------- */
const routes = {
  "/": viewHome,
  "/login": () => viewAuth("login"),
  "/register": () => viewAuth("register"),
  "/task": (id) => viewTask(id),
  "/pay": (id) => viewPay(id),
  "/publish": viewPublish,
  "/mine": viewMine,
  "/profile": viewProfile,
};

function router() {
  const parts = location.hash.replace(/^#/, "").split("/").filter(Boolean);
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
