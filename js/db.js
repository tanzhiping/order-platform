/* 数据访问层：mock 模式（localStorage 本地演示）或真实 Supabase */
const DB = (() => {
  const useMock = () => !!(window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.mock);

  /* ============ mock 实现（接口与真实版一致） ============ */
  function createMockDb() {
    const read = (k) => JSON.parse(localStorage.getItem(k) || "[]");
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const uid = () =>
      (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + Math.random());
    const profiles = () => read("profiles");
    const nickOf = (id) => profiles().find((p) => p.id === id)?.nickname || "服务者";

    async function getProfile(id) {
      let p = profiles().find((x) => x.id === id);
      if (!p) { // 模拟注册触发器：首次访问自动建档案
        const users = JSON.parse(localStorage.getItem("mock_users") || "{}");
        const email = localStorage.getItem("mock_email") || "";
        p = {
          id,
          nickname: users[Object.keys(users).find((e) => users[e].id === id)]?.nickname
            || email.split("@")[0] || "用户",
          role: "customer",
          created_at: new Date().toISOString(),
        };
        const list = profiles();
        list.push(p);
        write("profiles", list);
      }
      return p;
    }
    async function updateProfile(id, patch) {
      const list = profiles();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("用户不存在");
      list[i] = { ...list[i], ...patch };
      write("profiles", list);
    }

    async function listServices({ keyword = "", category = "" } = {}) {
      return read("services")
        .filter((s) => s.status === "active")
        .filter((s) => !keyword || s.title.includes(keyword)
          || (s.description || "").includes(keyword))
        .filter((s) => !category || s.category === category)
        .map((s) => ({ ...s, provider: { nickname: nickOf(s.provider_id) } }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    async function getService(id) {
      const s = read("services").find((x) => x.id === id);
      if (!s) throw new Error("服务不存在");
      return { ...s, provider: { nickname: nickOf(s.provider_id) } };
    }
    async function createService(body) {
      const svc = { id: uid(), status: "active", created_at: new Date().toISOString(), ...body };
      const list = read("services"); list.push(svc); write("services", list);
      return svc;
    }
    async function updateService(id, patch) {
      const list = read("services");
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("服务不存在");
      list[i] = { ...list[i], ...patch }; write("services", list);
    }
    async function deleteService(id) {
      write("services", read("services").filter((s) => s.id !== id));
      write("orders", read("orders").filter((o) => o.service_id !== id));
    }
    async function myServices(uid) {
      return read("services")
        .filter((s) => s.provider_id === uid)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    async function createOrder(body) {
      const svc = read("services").find((s) => s.id === body.service_id);
      if (!svc) throw new Error("服务不存在");
      const order = { id: uid(), status: "pending", created_at: new Date().toISOString(), ...body };
      const list = read("orders"); list.push(order); write("orders", list);
      return order;
    }
    async function setOrderStatus(id, status) {
      const list = read("orders");
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("订单不存在");
      list[i].status = status; write("orders", list);
    }
    async function myOrdersAsProvider(uid) {
      return read("orders")
        .filter((o) => o.provider_id === uid)
        .map((o) => ({
          ...o,
          service: (() => { const s = read("services").find((x) => x.id === o.service_id);
            return s ? { title: s.title, price: s.price } : null; })(),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    async function myOrdersAsCustomer(uid) {
      return read("orders")
        .filter((o) => o.customer_id === uid)
        .map((o) => ({
          ...o,
          service: (() => { const s = read("services").find((x) => x.id === o.service_id);
            return s ? { title: s.title } : null; })(),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    return {
      getProfile, updateProfile,
      listServices, getService, createService, updateService, deleteService, myServices,
      createOrder, setOrderStatus, myOrdersAsProvider, myOrdersAsCustomer,
    };
  }

  /* ============ 真实 Supabase 实现 ============ */
  function createRealDb(client) {
    async function getProfile(uid) {
      const { data, error } = await client.from("profiles").select("*").eq("id", uid).single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function updateProfile(uid, patch) {
      const { error } = await client.from("profiles").update(patch).eq("id", uid);
      if (error) throw new Error(error.message);
    }
    async function listServices({ keyword = "", category = "" } = {}) {
      let q = client.from("services")
        .select("*, provider:profiles(nickname)")
        .eq("status", "active")
        .order("created_at", { ascending: false });
      if (keyword) {
        q = q.or(`title.ilike.%${keyword}%,description.ilike.%${keyword}%`);
      }
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function getService(id) {
      const { data, error } = await client
        .from("services")
        .select("*, provider:profiles(nickname)")
        .eq("id", id).single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function createService(body) {
      const { data, error } = await client.from("services").insert(body).select().single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function updateService(id, patch) {
      const { error } = await client.from("services").update(patch).eq("id", id);
      if (error) throw new Error(error.message);
    }
    async function deleteService(id) {
      const { error } = await client.from("services").delete().eq("id", id);
      if (error) throw new Error(error.message);
    }
    async function myServices(uid) {
      const { data, error } = await client
        .from("services").select("*").eq("provider_id", uid)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function createOrder(body) {
      const { data, error } = await client.from("orders").insert(body).select().single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function setOrderStatus(id, status) {
      const { error } = await client.from("orders").update({ status }).eq("id", id);
      if (error) throw new Error(error.message);
    }
    async function myOrdersAsProvider(uid) {
      const { data, error } = await client
        .from("orders")
        .select("*, service:services(title, price)")
        .eq("provider_id", uid)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function myOrdersAsCustomer(uid) {
      const { data, error } = await client
        .from("orders")
        .select("*, service:services(title)")
        .eq("customer_id", uid)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    return {
      getProfile, updateProfile,
      listServices, getService, createService, updateService, deleteService, myServices,
      createOrder, setOrderStatus, myOrdersAsProvider, myOrdersAsCustomer,
    };
  }

  if (useMock()) return createMockDb();

  if (!window.SUPABASE_CONFIG || !window.SUPABASE_CONFIG.url) {
    alert("缺少 js/config.js，请按 README 配置 Supabase 项目信息");
    throw new Error("missing supabase config");
  }
  const client = supabase.createClient(
    window.SUPABASE_CONFIG.url,
    window.SUPABASE_CONFIG.anonKey
  );
  return createRealDb(client);
})();
