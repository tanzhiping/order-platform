/* 数据访问层：任务接单大厅（mock 模式 localStorage / 真实 Supabase） */
const DB = (() => {
  const useMock = () => !!(window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.mock);

  /* ============ mock 实现 ============ */
  function createMockDb() {
    const read = (k) => JSON.parse(localStorage.getItem(k) || "[]");
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const uid = () =>
      (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + Math.random());
    const tasks = () => read("services");
    const accs = () => read("orders");
    const nickOf = (id) =>
      read("profiles").find((p) => p.id === id)?.nickname || "用户";

    async function getProfile(id) {
      let p = read("profiles").find((x) => x.id === id);
      if (!p) {
        const users = JSON.parse(localStorage.getItem("mock_users") || "{}");
        const email = localStorage.getItem("mock_email") || "";
        p = {
          id,
          nickname: users[Object.keys(users).find((e) => users[e].id === id)]?.nickname
            || email.split("@")[0] || "用户",
          role: "customer",
          created_at: new Date().toISOString(),
        };
        const list = read("profiles");
        list.push(p);
        write("profiles", list);
      }
      return p;
    }
    async function updateProfile(id, patch) {
      const list = read("profiles");
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("用户不存在");
      list[i] = { ...list[i], ...patch };
      write("profiles", list);
    }

    // 大厅任务：只显示 active 的、排除自己的
    async function listTasks({ keyword = "", category = "", excludeUid } = {}) {
      return tasks()
        .filter((t) => t.status === "active")
        .filter((t) => t.provider_id !== excludeUid)
        .filter((t) => !keyword || t.title.includes(keyword)
          || (t.description || "").includes(keyword))
        .filter((t) => !category || t.category === category)
        .map((t) => ({ ...t, publisher: { nickname: nickOf(t.provider_id) } }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    async function getTask(id) {
      const t = tasks().find((x) => x.id === id);
      if (!t) throw new Error("任务不存在");
      return { ...t, publisher: { nickname: nickOf(t.provider_id) } };
    }
    async function createTask(body) {
      const t = { id: uid(), status: "active", created_at: new Date().toISOString(),
        ...body, provider_id: body.publisher_id };
      delete t.publisher_id;
      const list = tasks(); list.push(t); write("services", list);
      return t;
    }
    async function updateTask(id, patch) {
      const list = tasks();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("任务不存在");
      list[i] = { ...list[i], ...patch }; write("services", list);
    }
    async function deleteTask(id) {
      if (await hasActiveOrder(id)) throw new Error("任务已被接取，验收结束前不可删除");
      write("services", tasks().filter((t) => t.id !== id));
      write("orders", accs().filter((o) => o.service_id !== id));
    }
    async function hasActiveOrder(taskId) {
      return accs().some((o) => o.service_id === taskId
        && (o.status === "accepted" || o.status === "submitted"));
    }
    async function uploadFile(file, folder) {
      // mock 模式：data URL 直接当链接
      if (file) {
        return await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.onerror = rej;
          fr.readAsDataURL(file);
        });
      }
      return null;
    }
    async function myPublishedTasks(uid) {
      return tasks()
        .filter((t) => t.provider_id === uid)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    async function acceptTask(body) {
      const t = tasks().find((s) => s.id === body.task_id);
      if (!t) throw new Error("任务不存在");
      if (t.status !== "active") throw new Error("任务已被接取或已关闭");
      // 一个任务只能被一个人接取
      if (accs().some((o) => o.service_id === body.task_id && o.status !== "cancelled")) {
        throw new Error("该任务已被接取");
      }
      const a = { ...body, id: uid(), status: "accepted",
        created_at: new Date().toISOString(),
        service_id: body.task_id,
        customer_id: body.taker_id,
        provider_id: body.publisher_id };
      const list = accs(); list.push(a); write("orders", list);
      // 任务进入进行中
      await updateTask(body.task_id, { status: "in_progress" });
      return a;
    }
    async function setAcceptanceStatus(id, status) {
      const list = accs();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("接取记录不存在");
      list[i].status = status; write("orders", list);
      // 完成时把任务也标记掉
      if (status === "completed") {
        const t = accs().find((x) => x.id === id);
        if (t) await updateTask(t.service_id, { status: "closed" });
      }
    }
    async function submitOrder(id, uid, deliverable) {
      const list = accs();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("接取记录不存在");
      if (list[i].status !== "accepted") throw new Error("当前状态不可提交交付");
      if (list[i].customer_id !== uid) throw new Error("只有接取人可以提交交付");
      list[i].status = "submitted";
      if (deliverable) list[i].deliverable_url = await uploadFile(deliverable, "deliverables");
      write("orders", list);
    }
    async function reviewOrder(id, approved, uid) {
      const list = accs();
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("接取记录不存在");
      if (list[i].status !== "submitted") throw new Error("该订单不在待验收状态");
      if (list[i].provider_id !== uid) throw new Error("只有发布者可以验收");
      if (approved) {
        list[i].status = "completed"; write("orders", list);
        const t = accs().find((x) => x.id === id);
        if (t) await updateTask(t.service_id, { status: "closed" });
      } else {
        list[i].status = "accepted"; write("orders", list);
      }
    }
    // 发布者视角：等我验收的订单（进行中 / 待验收）
    async function pendingOrders(uid) {
      return accs()
        .filter((o) => o.provider_id === uid && (o.status === "accepted" || o.status === "submitted"))
        .map((o) => {
          const t = tasks().find((x) => x.id === o.service_id);
          return { ...o, task: t ? { title: t.title, price: t.price } : null,
                   taker: read("profiles").find((x) => x.id === o.customer_id)?.nickname || "用户" };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    async function getOrderForTask(taskId) {
      const o = accs().find((x) => x.service_id === taskId
        && (x.status === "accepted" || x.status === "submitted"));
      if (!o) return null;
      const t = tasks().find((x) => x.id === taskId);
      const taker = read("profiles").find((x) => x.id === o.customer_id)?.nickname || "用户";
      return { ...o, task: t ? { title: t.title } : null, taker };
    }
    async function myAcceptedTasks(uid) {
      return accs()
        .filter((o) => o.customer_id === uid)
        .map((o) => {
          const t = tasks().find((x) => x.id === o.service_id);
          return { ...o, task: t ? { title: t.title, price: t.price } : null };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    // mock 模式不做真实邮箱验证
    async function checkEmailConfirmed() { return true; }

    return {
      getProfile, updateProfile,
      listTasks, getTask, createTask, updateTask, deleteTask, myPublishedTasks,
      acceptTask, setAcceptanceStatus, submitOrder, reviewOrder,
      myAcceptedTasks, pendingOrders, getOrderForTask,
      hasActiveOrder, uploadFile,
      checkEmailConfirmed,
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
    async function listTasks({ keyword = "", category = "", excludeUid } = {}) {
      let q = client.from("services")
        .select("*, publisher:profiles(nickname)")
        .eq("status", "active")
        .order("created_at", { ascending: false });
      if (excludeUid) q = q.neq("provider_id", excludeUid);
      if (keyword) {
        q = q.or(`title.ilike.%${keyword}%,description.ilike.%${keyword}%`);
      }
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function getTask(id) {
      const { data, error } = await client
        .from("services")
        .select("*, publisher:profiles(nickname)")
        .eq("id", id).single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function createTask(body) {
      // 列名统一用 provider_id（=发布者）
      const row = { ...body, provider_id: body.publisher_id };
      delete row.publisher_id;
      // 兜底：注册早于建档触发器的老账号可能没有档案行，先补上
      const { data: prof } = await client
        .from("profiles").select("id").eq("id", row.provider_id).maybeSingle();
      if (!prof) {
        const { error } = await client.from("profiles")
          .insert({ id: row.provider_id, nickname: "用户", role: "customer" });
        if (error) throw new Error(error.message);
      }
      const { data, error } = await client.from("services").insert(row).select().single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function updateTask(id, patch) {
      const { error } = await client.from("services").update(patch).eq("id", id);
      if (error) throw new Error(error.message);
    }
    async function deleteTask(id) {
      // 验收结束前（有进行中/待验收订单）不允许删除
      const { data: active } = await client
        .from("orders")
        .select("id")
        .eq("service_id", id)
        .in("status", ["accepted", "submitted"])
        .limit(1);
      if (active && active.length) throw new Error("任务已被接取，验收结束前不可删除");
      const { error } = await client.from("services").delete().eq("id", id);
      if (error) throw new Error(error.message);
    }
    async function hasActiveOrder(taskId) {
      const { data } = await client
        .from("orders")
        .select("id")
        .eq("service_id", taskId)
        .in("status", ["accepted", "submitted"])
        .limit(1);
      return !!(data && data.length);
    }
    async function uploadFile(file, folder) {
      if (!file) return null;
      const ext = (file.name.split(".").pop() || "bin").toLowerCase();
      const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await client.storage.from("uploads").upload(path, file, {
        upsert: false,
        contentType: file.type || "application/octet-stream",
      });
      if (error) throw new Error("文件上传失败：" + error.message);
      return client.storage.from("uploads").getPublicUrl(path).data.publicUrl;
    }
    async function myPublishedTasks(uid) {
      const { data, error } = await client
        .from("services").select("*").eq("provider_id", uid)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function acceptTask(body) {
      // 走 SECURITY DEFINER 函数：插接取记录 + 任务置为进行中（绕过 RLS 的跨用户更新）
      const { data, error } = await client.rpc("accept_task", {
        p_task_id: body.task_id,
        p_taker_id: body.taker_id,
        p_note: body.note,
      });
      if (error) throw new Error(error.message);
      return data;
    }
    async function setAcceptanceStatus(id, status) {
      if (status === "completed") {
        const { error } = await client.rpc("complete_task", { p_order_id: id });
      } else {
        const { error } = await client.from("orders").update({ status }).eq("id", id);
      }
      if (error) throw new Error(error.message);
    }
    async function submitOrder(id, uid, deliverableFile) {
      const { error } = await client.rpc("submit_order", { p_order_id: id, p_actor_id: uid });
      if (error) throw new Error(error.message);
      if (deliverableFile) {
        const url = await uploadFile(deliverableFile, "deliverables");
        const { error: e2 } = await client.from("orders").update({ deliverable_url: url }).eq("id", id);
        if (e2) throw new Error(e2.message);
      }
    }
    async function reviewOrder(id, approved, uid) {
      const { error } = await client.rpc("review_order", {
        p_order_id: id, p_approved: approved, p_actor_id: uid,
      });
      if (error) throw new Error(error.message);
    }
    // 发布者视角：等我验收的订单（进行中 / 待验收）
    async function pendingOrders(uid) {
      const { data, error } = await client
        .from("orders")
        .select("*, task:services(title, price), taker:profiles!customer_id(nickname)")
        .eq("provider_id", uid)
        .in("status", ["accepted", "submitted"])
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function getOrderForTask(taskId) {
      const { data, error } = await client
        .from("orders")
        .select("*, taker:profiles!customer_id(nickname)")
        .eq("service_id", taskId)
        .in("status", ["accepted", "submitted"])
        .limit(1);
      if (error) throw new Error(error.message);
      return data?.[0] || null;
    }
    async function myAcceptedTasks(uid) {
      const { data, error } = await client
        .from("orders")
        .select("*, task:services(title, price)")
        .eq("customer_id", uid)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    async function checkEmailConfirmed(email) {
      const { data, error } = await client.rpc("is_email_confirmed", { p_email: email });
      if (error) return true; // 查不到就放行，避免误拦
      return !!data;
    }
    return {
      getProfile, updateProfile,
      listTasks, getTask, createTask, updateTask, deleteTask, myPublishedTasks,
      acceptTask, setAcceptanceStatus, submitOrder, reviewOrder,
      myAcceptedTasks, pendingOrders, getOrderForTask,
      hasActiveOrder, uploadFile,
      checkEmailConfirmed,
    };
  }

  if (useMock()) return createMockDb();

  if (!window.SUPABASE_CONFIG || !window.SUPABASE_CONFIG.url) {
    alert("缺少 js/config.js，请按 README 配置 Supabase 项目信息");
    throw new Error("missing supabase config");
  }
  const client = supabase.createClient(
    window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey
  );
  return createRealDb(client);
})();
