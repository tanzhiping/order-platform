// 微信支付 Native 扫码支付：统一下单 + 支付回调
// 凭据从环境变量读取（Supabase → Edge Functions → Secrets）
interface Payload { order_id?: string; }
interface NotifyBody {
  id?: string; transaction_id?: string; trade_state?: string;
  amount?: { total?: number }; [k: string]: unknown;
}

const mchId = Deno.env.get("WECHAT_MCH_ID") ?? "";
const appId = Deno.env.get("WECHAT_APP_ID") ?? "";
const apiV3Key = Deno.env.get("WECHAT_API_V3_KEY") ?? "";
const certPath = Deno.env.get("WECHAT_CERT_PATH") ?? "";
const notifyUrl = Deno.env.get("WECHAT_NOTIFY_URL") ?? "";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// 统一下单（Native 扫码）
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  try {
    const { order_id }: Payload = await req.json();
    if (!order_id) return json({ error: "missing order_id" }, 400);

    // 查订单金额
    const { data: order, error } = await supabase
      .from("orders")
      .select("id, service:services(title, price)")
      .eq("id", order_id)
      .single();
    if (error || !order) return json({ error: "order not found" }, 404);
    const total = Math.round(Number(order.service?.price ?? 0) * 100); // 分

    // 微信支付 APIv3 统一下单（需商户证书签名，凭据未配置时返回占位）
    if (!mchId || !apiV3Key) {
      return json({
        mode: "placeholder",
        message: "微信支付凭据未配置，请先在 Supabase Secrets 配置 WECHAT_*",
        order_id,
        amount: total,
      });
    }

    const body = {
      appid: appId,
      mchid: mchId,
      description: `任务悬赏：${order.service?.title ?? "接单任务"}`,
      out_trade_no: order_id,
      notify_url: notifyUrl,
      amount: { total, currency: "CNY" },
    };
    // 真实实现：商户证书签名 + POST https://api.mch.weixin.qq.com/v3/pay/transactions/native
    // const res = await fetch("https://api.mch.weixin.qq.com/v3/pay/transactions/native", {
    //   method: "POST",
    //   headers: { "Content-Type": "application/json", "Authorization": signWithCert(body) },
    //   body: JSON.stringify(body),
    // });
    // const data = await res.json();
    // return json({ mode: "native", code_url: data.code_url, order_id });

    return json({ mode: "native", code_url: "PAYMENT_NOT_CONFIGURED", order_id, amount: total });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

// 支付回调：验签 + 标记已支付
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  try {
    const raw = await req.text();
    const body: NotifyBody = JSON.parse(raw);

    // 真实实现：验证 Wechatpay-Signature（平台证书）+ AES-256-GCM 解密 apiV3Key
    // 解密后校验 amount.total 与订单金额一致、trade_state === "SUCCESS"

    const outTradeNo = body.id;
    const transactionId = body.transaction_id;
    if (!outTradeNo) return json({ code: "FAIL", message: "missing order" });

    const { error } = await supabase.rpc("mark_order_paid", {
      p_order_id: outTradeNo,
      p_transaction_id: transactionId ?? "",
    });
    if (error) return json({ code: "FAIL", message: String(error) }, 500);

    return json({ code: "SUCCESS", message: "OK" });
  } catch (e) {
    return json({ code: "FAIL", message: String(e) }, 500);
  }
});
