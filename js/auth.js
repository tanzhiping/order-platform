/* 手机号认证：注册（验证码）+ 登录（密码 / 验证码双模式） */
const Auth = (() => {
  const SESSION_KEY = "phone_session";

  function sendCode(phone, purpose) {
    const fnUrl = (window.SUPABASE_CONFIG.url || "") + "/functions/v1/sms-send";
    return fetch(fnUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": window.SUPABASE_CONFIG.anonKey },
      body: JSON.stringify({ phone, purpose }),
    }).then((r) => r.json());
  }

  function rpc(action, params) {
    const client = supabase.createClient(
      window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
    return client.rpc("phone_auth", {
      p_action: action,
      p_phone: params.phone,
      p_code: params.code || null,
      p_password: params.password || null,
      p_nickname: params.nickname || null,
    });
  }

  async function register({ phone, code, nickname, password }) {
    if (!window.SUPABASE_CONFIG.mock) {
      const { data, error } = await rpc("register", { phone, code, nickname, password });
      if (error) throw new Error(error.message);
      if (!data.ok) throw new Error(data.error || "注册失败");
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        phone, profile_id: data.profile_id, nickname: nickname || "用户",
      }));
      return { user: { id: data.profile_id, phone } };
    }
    // mock 模式
    const users = JSON.parse(localStorage.getItem("phone_users") || "{}");
    if (users[phone]) throw new Error("该手机号已注册");
    const id = "mock-" + Math.random().toString(36).slice(2, 10);
    users[phone] = { id, nickname: nickname || "用户", password: password || "" };
    localStorage.setItem("phone_users", JSON.stringify(users));
    localStorage.setItem(SESSION_KEY, JSON.stringify({ phone, profile_id: id, nickname: users[phone].nickname }));
    return { user: { id, phone } };
  }

  async function login({ phone, code, password }) {
    if (!window.SUPABASE_CONFIG.mock) {
      const action = password ? "login_password" : "login_code";
      const { data, error } = await rpc(action, { phone, code, password });
      if (error) throw new Error(error.message);
      if (!data.ok) throw new Error(data.error || "登录失败");
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        phone, profile_id: data.profile_id,
      }));
      return { user: { id: data.profile_id, phone } };
    }
    // mock 模式
    const users = JSON.parse(localStorage.getItem("phone_users") || "{}");
    const u = users[phone];
    if (password) {
      if (!u || u.password !== password) throw new Error("手机号或密码错误");
    } else {
      if (!u) throw new Error("该手机号未注册");
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify({ phone, profile_id: u.id, nickname: u.nickname }));
    return { user: { id: u.id, phone } };
  }

  async function getSession() {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return { data: { session: null } };
    try {
      const s = JSON.parse(raw);
      return { data: { session: { user: { id: s.profile_id, phone: s.phone } } } };
    } catch {
      return { data: { session: null } };
    }
  }

  function signOut() {
    localStorage.removeItem(SESSION_KEY);
  }

  return { sendCode, register, login, getSession, signOut };
})();
