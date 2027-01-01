"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@pos/shared";
import { getSupabaseBrowserClient } from "../lib/supabase";

export function TelegramAlertSettingsCard({ businessId, locale, onError, onNotice }: {
  businessId: string;
  locale: Locale;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [chatId, setChatId] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [report, setReport] = useState("");
  const km = locale === "km";

  useEffect(() => {
    let active = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("businesses").select("telegram_chat_id, telegram_alerts_enabled").eq("id", businessId).maybeSingle();
      if (!active) return;
      if (error) { onError("Run migration 0025_telegram_alert_settings.sql to enable Telegram alerts."); return; }
      setChatId(String(data?.telegram_chat_id ?? ""));
      setEnabled(Boolean(data?.telegram_alerts_enabled));
      setReady(true);
    };
    void load();
    return () => { active = false; };
  }, [businessId, onError]);

  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !chatId.trim()) { onError(km ? "បញ្ចូល Telegram Chat ID ជាមុន។" : "Enter a Telegram chat ID first."); return; }
    setBusy(true); onError(""); onNotice("");
    const { error } = await client.from("businesses").update({ telegram_chat_id: chatId.trim(), telegram_alerts_enabled: enabled })
      .eq("id", businessId).select("telegram_chat_id").single();
    setBusy(false);
    if (error) { onError(error.message); return; }
    onNotice(km ? "បានរក្សាទុកការកំណត់ Telegram។" : "Telegram settings saved.");
  };

  const send = async (action: "test" | "daily_report") => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true); setReport(""); onError(""); onNotice("");
    try {
      const { data: sessionData } = await client.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sign in again to use Telegram settings.");
      const response = await fetch("/api/telegram/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ businessId, action }),
      });
      const result = await response.json() as { ok?: boolean; error?: string; message?: string };
      if (!response.ok || !result.ok) throw new Error(result.error || "Telegram request failed.");
      setReport(result.message || (action === "test" ? "Test message sent." : "Daily report sent."));
    } catch (error) {
      onError(error instanceof Error ? error.message : "Telegram request failed.");
    } finally { setBusy(false); }
  };

  return <section className="card telegramSettingsCard">
    <div className="telegramSettingsHead"><div><h2>Telegram alerts</h2><p>{km ? "ការជូនដំណឹង និងរបាយការណ៍ POS" : "POS alerts and daily sales report"}</p></div>
      <span className={enabled ? "telegramState on" : "telegramState"}>{enabled ? (km ? "បើក" : "On") : (km ? "បិទ" : "Off")}</span></div>
    {!ready ? <p className="subtitle">Loading Telegram settings…</p> : <>
      <label className="fieldRow">Telegram chat ID
        <input inputMode="numeric" value={chatId} onChange={event => setChatId(event.target.value.trim())} placeholder="Example: -1001234567890"/>
      </label>
      <label className="telegramEnabledToggle"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)}/>
        {km ? "បើកការជូនដំណឹងអំពីការបញ្ជាទិញ និងការទូទាត់" : "Send order and payment alerts"}</label>
      <p className="telegramSecretHint">Set <code>TELEGRAM_BOT_TOKEN</code> as a Cloudflare Worker secret. The bot token is never saved in the browser or database.</p>
      <div className="telegramSettingsActions">
        <button type="button" className="primaryBtn" disabled={busy || !chatId.trim()} onClick={() => void save()}>{busy ? "Saving…" : (km ? "រក្សាទុក" : "Save")}</button>
        <button type="button" disabled={busy || !chatId.trim()} onClick={() => void send("test")}>{km ? "សាកល្បង" : "Send test"}</button>
        <button type="button" disabled={busy || !chatId.trim()} onClick={() => void send("daily_report")}>{km ? "ផ្ញើរបាយការណ៍ថ្ងៃនេះ" : "Send today’s report"}</button>
      </div>
      {report && <p className="telegramReportResult" role="status">{report}</p>}
    </>}
  </section>;
}
