/* 手机号认证：短信验证码（演示模式码回传页面，接阿里云后真实发送） */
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

  async function register({ phone, code, nickname }) {
    // 真实模式：RPC 完成验证+建档
    if (!window.SUPABASE_CONFIG.mock) {
      const client = supabase.createClient(
        window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
      const { data, error } = await client.rpc("phone_auth", {
        p_action: "register", p_phone: phone, p_code: code, p_nickname: nickname,
      });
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
    users[phone] = { id, nickname: nickname || "用户" };
    localStorage.setItem("phone_users", JSON.stringify(users));
    localStorage.setItem(SESSION_KEY, JSON.stringify({ phone, profile_id: id, nickname: users[phone].nickname }));
    return { user: { id, phone } };
  }

  async function login({ phone, code }) {
    if (!window.SUPABASE_CONFIG.mock) {
      const client = supabase.createClient(
        window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
      const { data, error } = await client.rpc("phone_auth", {
        p_action: "login", p_phone: phone, p_code: code,
      });
      if (error) throw new Error(error.message);
      if (!data.ok) throw new Error(data.error || "登录失败");
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        phone, profile_id: data.profile_id,
        nickname: (await client.from("profiles").select("nickname").eq("id", data.profile_id).single()).data?.nickname || "用户",
      }));
      return { user: { id: data.profile_id, phone } };
    }
    // mock 模式
    const users = JSON.parse(localStorage.getItem("phone_users") || "{}");
    const u = users[phone];
    if (!u) throw new Error("该手机号未注册");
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
