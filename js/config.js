/* 本地演示：mock: true，数据存在浏览器 localStorage，无需任何账号即可跑通全流程。
   接真实库：把 mock 改成 false，并填 url / anonKey（见 README）。 */
window.SUPABASE_CONFIG = {
  mock: true,
  url: "https://你的项目号.supabase.co",
  anonKey: "你的 anon public key",
};
