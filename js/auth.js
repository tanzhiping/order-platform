/* 认证封装：mock 模式用 localStorage（免注册直接玩），否则走真实 Supabase */
const Auth = (() => {
  const useMock = () => !!(window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.mock);
  // 真实模式的 Supabase 客户端（UMD 全局只有 createClient，auth 在 client 实例上）
  const realClient = () => supabase.createClient(
    window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey
  );

  async function getSession() {
    if (useMock()) {
      const uid = localStorage.getItem("mock_uid");
      const email = localStorage.getItem("mock_email");
      return {
        data: { session: uid ? { user: { id: uid, email } } : null },
      };
    }
    return realClient().auth.getSession();
  }

  async function signUp({ email, password, options }) {
    if (useMock()) {
      const users = JSON.parse(localStorage.getItem("mock_users") || "{}");
      if (users[email]) throw new Error("该邮箱已注册");
      const id = "mock-" + Math.random().toString(36).slice(2, 10);
      users[email] = {
        id,
        password, // 仅本地演示用，不上传任何服务器
        nickname: options?.data?.nickname || email.split("@")[0] || "用户",
      };
      localStorage.setItem("mock_users", JSON.stringify(users));
      localStorage.setItem("mock_uid", id);
      localStorage.setItem("mock_email", email);
      return { data: { user: { id, email } }, user: { id, email } };
    }
    return realClient().auth.signUp({ email, password, options });
  }

  async function signInWithPassword({ email, password }) {
    if (useMock()) {
      const users = JSON.parse(localStorage.getItem("mock_users") || "{}");
      const u = users[email];
      if (!u || u.password !== password) throw new Error("邮箱或密码错误");
      localStorage.setItem("mock_uid", u.id);
      localStorage.setItem("mock_email", email);
      return { data: { user: { id: u.id, email } }, user: { id: u.id, email } };
    }
    return realClient().auth.signInWithPassword({ email, password });
  }

  // 重发验证邮件：对未验证的已注册邮箱再调 signUp，Supabase 会重发确认邮件
  async function resendConfirmation(email) {
    if (useMock()) return;
    return realClient().auth.signUp({
      email,
      password: "Resend-" + Math.random().toString(36).slice(2, 10),
    });
  }

  async function signOut() {
    if (useMock()) {
      localStorage.removeItem("mock_uid");
      localStorage.removeItem("mock_email");
      return;
    }
    return realClient().auth.signOut();
  }

  return { getSession, signUp, signInWithPassword, signOut };
})();
