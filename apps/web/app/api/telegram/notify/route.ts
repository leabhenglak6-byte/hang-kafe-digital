import { createClient } from "@supabase/supabase-js";
import { getCloudflareContext } from "@opennextjs/cloudflare";

type TelegramAction = "test" | "daily_report" | "order_submitted" | "payment_received";
type RuntimeBindings = { TELEGRAM_BOT_TOKEN?: string };

function botToken(): string {
  try {
    const context = getCloudflareContext() as unknown as { env?: RuntimeBindings };
    if (context.env?.TELEGRAM_BOT_TOKEN) return context.env.TELEGRAM_BOT_TOKEN;
  } catch { /* Local Next development reads the same secret from its environment. */ }
  return process.env.TELEGRAM_BOT_TOKEN ?? "";
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !supabaseUrl || !anonKey) return Response.json({ ok: false, error: "Sign in to use Telegram settings." }, { status: 401 });

  let body: { businessId?: string; action?: TelegramAction; receipt?: string; amountKhr?: number };
  try { body = await request.json(); }
  catch { return Response.json({ ok: false, error: "Invalid request." }, { status: 400 }); }
  const { businessId, action } = body;
  if (!businessId || !action || !["test", "daily_report", "order_submitted", "payment_received"].includes(action)) {
    return Response.json({ ok: false, error: "Choose a valid Telegram action." }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user) return Response.json({ ok: false, error: "Your session expired. Sign in again." }, { status: 401 });
  const { data: membership, error: memberError } = await supabase.from("memberships").select("role")
    .eq("business_id", businessId).eq("user_id", authData.user.id).eq("is_active", true).maybeSingle();
  if (memberError || !membership) return Response.json({ ok: false, error: "You do not have access to this business." }, { status: 403 });
  if ((action === "test" || action === "daily_report") && !["owner", "manager"].includes(String(membership.role))) {
    return Response.json({ ok: false, error: "Only an owner or manager can send Telegram reports." }, { status: 403 });
  }

  const { data: business, error: businessError } = await supabase.from("businesses")
    .select("name, telegram_chat_id, telegram_alerts_enabled").eq("id", businessId).maybeSingle();
  if (businessError || !business) return Response.json({ ok: false, error: "Could not load Telegram settings." }, { status: 400 });
  if ((action === "order_submitted" || action === "payment_received") && !business.telegram_alerts_enabled) {
    return Response.json({ ok: true, message: "Telegram alerts are turned off; no message was sent." });
  }
  const chatId = String(business.telegram_chat_id ?? "").trim();
  if (!chatId) return Response.json({ ok: false, error: "Save a Telegram chat ID in Settings first." }, { status: 400 });
  const secret = botToken();
  if (!secret) return Response.json({ ok: false, error: "Set TELEGRAM_BOT_TOKEN as a Cloudflare Worker secret, then restart local development." }, { status: 503 });

  let message = "";
  if (action === "test") {
    message = `✅ ${business.name} POS Telegram connection is working.`;
  } else if (action === "order_submitted") {
    const amount = Math.max(0, Math.round(Number(body.amountKhr) || 0));
    message = `🧾 New order ${String(body.receipt ?? "").slice(0, 50)}\n${business.name}\nTotal: ${amount.toLocaleString("en-US")} KHR\nPayment: Unpaid · Kitchen: Pending`;
  } else if (action === "payment_received") {
    const amount = Math.max(0, Math.round(Number(body.amountKhr) || 0));
    message = `💵 Payment received for ${String(body.receipt ?? "").slice(0, 50)}\n${business.name}\nAmount: ${amount.toLocaleString("en-US")} KHR`;
  } else {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const value = (kind: string) => parts.find(part => part.type === kind)?.value ?? "";
    const day = `${value("year")}-${value("month")}-${value("day")}`;
    const start = new Date(`${day}T00:00:00+07:00`).toISOString();
    const end = new Date(Date.parse(start) + 86_400_000).toISOString();
    const { data: sales, error } = await supabase.from("sales")
      .select("status,payment_status,total_amount,paid_amount,refunded_amount,currency,exchange_rate_khr_per_usd")
      .eq("business_id", businessId).gte("sold_at", start).lt("sold_at", end).neq("status", "voided");
    if (error) return Response.json({ ok: false, error: `Could not load today’s report: ${error.message}` }, { status: 400 });
    const rows = sales ?? [];
    const toKhr = (amount: number, currency: string, rate: number) => currency === "USD" ? amount * rate : amount;
    const total = rows.reduce((sum, sale) => sum + toKhr(Number(sale.paid_amount ?? 0), sale.currency, Number(sale.exchange_rate_khr_per_usd ?? 4100)), 0);
    const refunds = rows.reduce((sum, sale) => sum + toKhr(Number(sale.refunded_amount ?? 0), sale.currency, Number(sale.exchange_rate_khr_per_usd ?? 4100)), 0);
    const unpaid = rows.filter(sale => sale.payment_status === "unpaid").length;
    message = `📊 Daily POS report · ${day}\n${business.name}\nOrders: ${rows.length}\nPaid: ${Math.round(total).toLocaleString("en-US")} KHR\nRefunds: ${Math.round(refunds).toLocaleString("en-US")} KHR\nUnpaid: ${unpaid}`;
  }

  const telegramResponse = await fetch(`https://api.telegram.org/bot${secret}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true }),
  });
  const telegramResult = await telegramResponse.json() as { ok?: boolean; description?: string };
  if (!telegramResponse.ok || !telegramResult.ok) return Response.json({ ok: false, error: telegramResult.description ?? "Telegram could not send this message." }, { status: 502 });
  return Response.json({ ok: true, message: action === "daily_report" ? "Today’s report sent to Telegram." : action === "test" ? "Test message sent to Telegram." : "Telegram alert sent." });
}
