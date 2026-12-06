// 短信验证码：演示模式（码回传页面）/ 阿里云短信（真实发送）
// 凭据：ALIYUN_ACCESS_KEY_ID / SECRET / SIGN_NAME / TEMPLATE_CODE（Secrets，缺省走演示模式）
import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_ANON_KEY") ?? "",
);

const accessKey = Deno.env.get("ALIYUN_ACCESS_KEY_ID") ?? "";
const accessSecret = Deno.env.get("ALIYUN_ACCESS_KEY_SECRET") ?? "";
const signName = Deno.env.get("ALIYUN_SIGN_NAME") ?? "";
const templateCode = Deno.env.get("ALIYUN_TEMPLATE_CODE") ?? "";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

// 阿里云 RPC 签名（HMAC-SHA1）
function aliSign(params: Record<string, string>): string {
  const sorted = Object.keys(params).sort();
  const canonical = sorted.map((k) => `${k}=${params[k]}`).join("&");
  const stringToSign = "GET&%2F&" + encodeURIComponent(canonical);
  const key = accessSecret + "&";
  const hmac = new HmacSync("sha1", new TextEncoder().encode(key));
  hmac.update(new TextEncoder().encode(stringToSign));
  return btoa(String.fromCharCode(...new Uint8Array(hmac.digest())));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
      },
    });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  let body: { phone?: string; purpose?: string };
  try { body = await req.json(); } catch { return json({ error: "invalid json" }, 400); }
  const phone = String(body.phone ?? "");
  const purpose = String(body.purpose ?? "login");
  if (!/^1[3-9]\d{9}$/.test(phone)) return json({ error: "手机号格式不对" }, 400);

  const code = String(Math.floor(100000 + Math.random() * 900000));

  // 存验证码（5 分钟有效）
  const { error } = await supabase.from("sms_codes").upsert({
    phone, code, expires_at: new Date(Date.now() + 5 * 60000).toISOString(), used: false,
  }, { onConflict: "phone" });
  if (error) return json({ error: String(error) }, 500);

  if (accessKey && accessSecret && signName && templateCode) {
    // 真实发送：阿里云短信
    const params: Record<string, string> = {
      Format: "JSON", Version: "2017-05-25", AccessKeyId: accessKey,
      SignatureMethod: "HMAC-SHA1", Timestamp: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      SignatureVersion: "1.0", SignatureNonce: crypto.randomUUID(),
      Action: "SendSms", RegionId: "cn-hangzhou",
      PhoneNumbers: phone, SignName: signName, TemplateCode: templateCode,
      TemplateParam: JSON.stringify({ code }),
    };
    params.Signature = aliSign(params);
    const qs = new URLSearchParams(params).toString();
    const r2 = await fetch("https://dysmsapi.aliyuncs.com/?" + qs);
    const data = await r2.json();
    if (data.Code !== "OK") return json({ error: data.Message || "发送失败", detail: data }, 502);
    return json({ ok: true, demo: false });
  }

  // 演示模式：码直接回传（未接阿里云时）
  return json({ ok: true, demo: true, code, phone: phone.slice(0, 3) + "****" + phone.slice(7) });
});
