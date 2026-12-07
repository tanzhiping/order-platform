/* ===== 主应用：任务接单大厅 =====
   流程：任意登录用户发布任务 → 大厅展示他人待接任务 → 接取 → 完成 */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "¥" + Number(n || 0).toLocaleString("zh-CN");
const maskPhone = (p) => p ? p.slice(0, 3) + "****" + p.slice(7) : "";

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

async function refreshUnread() {
  if (!state.user) return;
  try {
    const n = await DB.unreadCount(state.user.id);
    const badge = $("#bell-badge");
    if (badge) {
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.classList.toggle("hidden", n === 0);
    }
  } catch { /* 通知查询失败不阻塞页面 */ }
}

async function loadUser() {
  const { data: { session } } = await Auth.getSession();
  if (session?.user) {
    state.user = session.user;
    try {
      state.profile = await DB.getProfile(session.user.id);
    } catch { /* 档案未建好，忽略 */ }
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
    <a href="#/notifications" class="bell" title="通知">🔔<span id="bell-badge" class="bell-badge hidden">0</span></a>
    <a href="#/publish">发布任务</a>
    <a href="#/mine">我的任务</a>
    <a href="#/profile">${esc(maskPhone(state.user.phone || ""))}</a>
    <a href="#" id="logout">退出</a>`;
  refreshUnread();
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
  const isMine = state.user && t.provider_id === state.user.id;
  const canAccept = state.user && !isMine && t.status === "active";
  const order = await DB.getOrderForTask(id).catch(() => null);
  const takerState = order
    ? (order.status === "submitted" ? "已提交交付，等待发布方验收"
       : order.status === "completed" ? "已完成" : "开工中")
    : null;
  const takerLine = order
    ? `<p class="muted">接取人：${esc(order.taker?.nickname || "用户")} · ${takerState}</p>
       ${order.deliverable_url
         ? `<p class="muted"><a href="${esc(order.deliverable_url)}" target="_blank">查看证明材料</a></p>`
         : ""}`
    : "";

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
      ${takerLine}
      <p class="desc-full">${esc(t.description)}</p>

      ${canAccept
        ? `<h2>我来接取</h2>
           <form id="accept-form">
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
        await DB.acceptTask({
          task_id: t.id,
          taker_id: state.user.id,
          publisher_id: t.provider_id,
          note: new FormData(form).get("note") || null,
        });
        toast("接取成功，去「我的任务」开工");
        location.hash = "#/mine";
      } catch (err) { toast("接取失败：" + err.message); }
    };
  }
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

  const [published, accepted, pending] = await Promise.all([
    DB.myPublishedTasks(state.user.id).catch(() => []),
    DB.myAcceptedTasks(state.user.id).catch(() => []),
    DB.pendingOrders(state.user.id).catch(() => []),
  ]);
  // service_id → 接取记录（发布者侧）
  const orderByService = Object.fromEntries(pending.map((o) => [o.service_id, o]));

  view.innerHTML = `
    <h1>我的任务</h1>
    <h2 class="section-title">我发布的（${published.length}）</h2>
    <div id="pub-list" class="ord-list"></div>
    <h2 class="section-title">我接取的（${accepted.length}）</h2>
    <div id="acc-list" class="ord-list"></div>`;

  const STATUS_TAG = { active: "待接取", in_progress: "进行中", closed: "已关闭" };
  const ORD_TAG = { accepted: "进行中", submitted: "待验收", completed: "已完成" };

  const pubList = $("#pub-list");
  pubList.innerHTML = published.length
    ? published.map((t) => {
        const o = orderByService[t.id];
        return `
      <div class="ord-item">
        <div>
          <b>${esc(t.title)}</b>
          <span class="tag ${t.status === "active" ? "" : "off"}">${STATUS_TAG[t.status] || t.status}</span>
          <p class="muted">${money(t.price)} · ${esc(t.category)}</p>
          ${o ? `<p class="muted">接取人：${esc(o.taker?.nickname || "用户")} · ${
            o.status === "submitted" ? "已提交交付，待你验收"
            : o.status === "completed" ? "已完成" : "开工中"}</p>` : ""}
        </div>
        <div class="svc-ops">
          ${t.status === "active" || t.status === "in_progress"
            ? `<button data-close="${t.id}">关闭</button>`
            : o
              ? (o.status === "completed"
                  ? `<span class="muted ops-note">任务已完成，不可重新开放</span>`
                  : `<span class="muted ops-note">验收结束后可重新开放</span>`)
              : `<button data-reopen="${t.id}">重新开放</button>`}
          ${o && o.status === "submitted"
            ? `<button class="primary small" data-approve="${o.id}">验收通过</button>
               <button data-reject="${o.id}">驳回</button>`
            : ""}
          ${o && (o.status === "accepted" || o.status === "submitted")
            ? `<button disabled title="任务已被接取，验收结束前不可删除">删除</button>`
            : `<button data-del="${t.id}" class="danger">删除</button>`}
        </div>
      </div>`; }).join("")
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
  pubList.querySelectorAll("[data-approve]").forEach((b) => b.onclick = async () => {
    await DB.reviewOrder(b.dataset.approve, true, state.user.id);
    toast("验收通过，订单已完成");
    viewMine();
  });
  pubList.querySelectorAll("[data-reject]").forEach((b) => b.onclick = async () => {
    if (!confirm("驳回交付？订单回到进行中，接取人可以重新提交")) return;
    await DB.reviewOrder(b.dataset.reject, false, state.user.id);
    toast("已驳回");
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
            ORD_TAG[a.status] || a.status}</span>
          <p class="muted">悬赏 ${money(a.task?.price || 0)} · 接取于 ${
            new Date(a.created_at).toLocaleString("zh-CN")}</p>
          ${a.status === "submitted"
            ? `<p class="muted">已提交交付，等待发布方验收</p>` : ""}
          ${a.status === "completed"
            ? `<p class="muted">报酬 ${money(a.task?.price || 0)} 已确认</p>` : ""}
          ${a.deliverable_url
            ? `<p class="muted"><a href="${esc(a.deliverable_url)}" target="_blank">查看证明材料</a></p>` : ""}
          ${a.note ? `<p class="muted">备注：${esc(a.note)}</p>` : ""}
        </div>
        <div class="svc-ops">
          ${a.status === "accepted"
            ? `<label class="file-label">证明材料（拍照/上传，必填）
                 <input type="file" accept="image/*" capture="environment" data-file="${a.id}" required></label>
               <button class="primary small" data-submit="${a.id}">提交交付</button>`
            : ""}
        </div>
      </div>`).join("")
    : `<p class="empty">还没有接取的任务，<a href="#/">去大厅看看</a></p>`;
  accList.querySelectorAll("[data-submit]").forEach((b) => b.onclick = async () => {
    const fileInput = accList.querySelector(`input[data-file="${b.dataset.submit}"]`);
    const file = fileInput?.files?.[0] || null;
    if (!file) { toast("请先拍照或上传证明材料"); return; }
    try {
      await DB.submitOrder(b.dataset.submit, state.user.id, file);
      toast("证明材料已上传，等待发布方验收");
      viewMine();
    } catch (err) { toast("提交失败：" + err.message); }
  });
}

/* ---------- 视图：登录 / 注册（手机号 + 验证码/密码） ---------- */
function viewAuth(mode) {
  const view = $("#view");
  const isReg = mode === "register";
  let countdown = 0;
  let pwdMode = !isReg; // 登录默认密码模式，注册用验证码
  view.innerHTML = `
    <div class="auth-card">
      <h1>${isReg ? "注册" : "登录"}</h1>
      <form id="auth-form">
        <label>手机号<input name="phone" inputmode="numeric" maxlength="11" required placeholder="11 位手机号"></label>
        ${isReg
          ? `<label>验证码
              <div class="code-row">
                <input name="code" inputmode="numeric" maxlength="6" required placeholder="6 位验证码">
                <button type="button" id="send-code">获取验证码</button>
              </div></label>
            <label>密码<input name="password" type="password" required minlength="6" placeholder="至少 6 位"></label>`
          : `<label>密码<input name="password" type="password" required minlength="6" placeholder="手机号或密码错误就换验证码"></label>
            <label class="hidden" id="code-label">验证码
              <div class="code-row">
                <input name="code" inputmode="numeric" maxlength="6" placeholder="6 位验证码">
                <button type="button" id="send-code">获取验证码</button>
              </div>
            </label>`}
        ${isReg ? `<label>昵称<input name="nickname" required placeholder="别人看到的名字"></label>` : ""}
        <button class="primary" type="submit">${isReg ? "注册" : "登录"}</button>
      </form>
      ${!isReg ? `<p class="switch">
        <a href="#" id="toggle-mode">验证码登录</a>
      </p>` : ""}
      <p class="switch">
        ${isReg
          ? `已有账号？<a href="#/login">去登录</a>`
          : `没有账号？<a href="#/register">手机号注册</a>`}
      </p>
    </div>`;

  const sendBtn = $("#send-code");
  const codeLabel = $("#code-label");
  const pwdInput = view.querySelector('input[name="password"]');
  const toggleLink = $("#toggle-mode");

  function applyMode() {
    if (isReg) {
      // 注册：验证码和密码都显示
      pwdInput.classList.remove("hidden");
      pwdInput.setAttribute("required", "");
      if (codeLabel) codeLabel.classList.remove("hidden");
    } else if (pwdMode) {
      // 密码登录：只显示密码
      pwdInput.classList.remove("hidden");
      pwdInput.setAttribute("required", "");
      if (codeLabel) codeLabel.classList.add("hidden");
    } else {
      // 验证码登录：只显示验证码（移除 required 避免隐藏必填框拦提交）
      pwdInput.classList.add("hidden");
      pwdInput.removeAttribute("required");
      if (codeLabel) codeLabel.classList.remove("hidden");
    }
  }
  applyMode();
  if (toggleLink) {
    toggleLink.onclick = (e) => {
      e.preventDefault();
      pwdMode = !pwdMode;
      toggleLink.textContent = pwdMode ? "验证码登录" : "密码登录";
      applyMode();
    };
  }

  sendBtn.onclick = async () => {
    const phone = new FormData($("#auth-form")).get("phone");
    if (!/^1[3-9]\d{9}$/.test(phone)) { toast("请输入正确的手机号"); return; }
    sendBtn.disabled = true;
    try {
      const res = await Auth.sendCode(phone, isReg ? "register" : "login");
      if (res.error) throw new Error(res.error);
      if (res.demo) {
        toast(`演示模式：验证码 ${res.code}（接阿里云后真实发送）`);
      } else {
        toast("验证码已发送，请查收短信");
      }
      countdown = 60;
      const tick = () => {
        if (countdown <= 0) { sendBtn.disabled = false; sendBtn.textContent = "获取验证码"; return; }
        sendBtn.textContent = `${countdown}s`;
        countdown--;
        setTimeout(tick, 1000);
      };
      tick();
    } catch (e) {
      sendBtn.disabled = false;
      toast("发送失败：" + e.message);
    }
  };

  $("#auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const phone = String(fd.get("phone") || "");
    if (!/^1[3-9]\d{9}$/.test(phone)) { toast("请输入正确的手机号"); return; }
    try {
      if (isReg) {
        const code = String(fd.get("code") || "");
        if (!/^\d{6}$/.test(code)) { toast("请输入 6 位验证码"); return; }
        await Auth.register({
          phone,
          code,
          nickname: fd.get("nickname"),
          password: fd.get("password"),
        });
        toast("注册成功");
      } else {
          const password = String(fd.get("password") || "");
          const code = String(fd.get("code") || "");
          if (!pwdMode && !/^\d{6}$/.test(code)) {
            toast("请输入 6 位验证码"); return;
          }
          await Auth.login({ phone, password, code });
          toast("登录成功");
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

/* ---------- 视图：通知 ---------- */
async function viewNotifications() {
  const view = $("#view");
  if (!state.user) { location.hash = "#/login"; return; }
  let list;
  try { list = await DB.getNotifications(state.user.id); }
  catch { view.innerHTML = `<p class="error">通知加载失败</p>`; return; }

  view.innerHTML = `
    <h1>通知</h1>
    <div class="notif-ops"><button id="read-all">全部标为已读</button></div>
    <div id="notif-list" class="ord-list"></div>`;

  const items = $("#notif-list");
  items.innerHTML = list.length
    ? list.map((n) => `
      <div class="ord-item notif-item ${n.read ? "" : "unread"}" data-notif="${n.id}" data-goto="${n.task_id}">
        <div>
          <b>${esc(n.message)}</b>
          <p class="muted">${new Date(n.created_at).toLocaleString("zh-CN")}</p>
        </div>
        <span class="dot" title="${n.read ? "已读" : "未读"}"></span>
      </div>`).join("")
    : `<p class="empty">暂无通知</p>`;
  items.querySelectorAll("[data-goto]").forEach((el) =>
    el.onclick = async () => {
      // 点开即标记该条已读
      try { await DB.markNotificationRead(el.dataset.notif); } catch { /* 标记失败不挡跳转 */ }
      location.hash = "#/task/" + el.dataset.goto;
    });
  $("#read-all").onclick = async () => {
    await DB.markAllRead(state.user.id);
    toast("已全部标为已读");
    viewNotifications();
    renderNav();
  };
}

/* ---------- 路由 ---------- */
const routes = {
  "/": viewHome,
  "/login": () => viewAuth("login"),
  "/register": () => viewAuth("register"),
  "/task": (id) => viewTask(id),
  "/publish": viewPublish,
  "/mine": viewMine,
  "/profile": viewProfile,
  "/notifications": viewNotifications,
};

function router() {
  const parts = location.hash.replace(/^#/, "").split("/").filter(Boolean);
  const path = "/" + (parts[0] || "");
  const param = parts[1] || "";
  const handler = routes[path] || viewHome;
  handler(param);
  refreshUnread();
}

window.addEventListener("hashchange", router);
loadUser().then(() => {
  if (!location.hash) location.hash = "#/";
  router();
});
