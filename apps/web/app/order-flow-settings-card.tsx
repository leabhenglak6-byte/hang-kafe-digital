"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@pos/shared";
import {
  ALL_FLOW_STEPS,
  getEnabledFlowSteps,
  saveOrderFlowSettings,
  useOrderFlowSettings,
  type OrderFlowSettings,
} from "./order-flow-settings";

export function OrderFlowSettingsCard({
  businessId,
  locale,
  onNotice,
  onError,
}: {
  businessId: string;
  locale: Locale;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}) {
  const t = (en: string, km: string) => (locale === "km" ? km : en);
  const saved = useOrderFlowSettings(businessId);
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<OrderFlowSettings>(saved);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(JSON.parse(savedKey) as OrderFlowSettings);
  }, [savedKey]);

  const labels: Record<keyof OrderFlowSettings, { title: string; desc: string }> = {
    waiting: {
      title: t("Waiting", "រង់ចាំ"),
      desc: t("New incoming orders start here", "ការបញ្ជាទិញថ្មីចាប់ផ្តើមនៅទីនេះ"),
    },
    preparing: {
      title: t("Preparing", "កំពុងរៀបចំ"),
      desc: t("Show while barista is making the order", "បង្ហាញពេលកំពុងឆុង ឬរៀបចំ"),
    },
    ready: {
      title: t("Ready", "រួចរាល់"),
      desc: t("Order is ready for pickup or table", "រួចរាល់សម្រាប់ប្រគល់"),
    },
    served: {
      title: t("Served", "បានបម្រើ"),
      desc: t("Final completed step", "ជំហានបញ្ចប់"),
    },
    cancelled: {
      title: t("Cancelled filter", "តម្រង បានបោះបង់"),
      desc: t("Show Cancelled tab on Orders page", "បង្ហាញផ្ទាំង បោះបង់ នៅទំព័រការបញ្ជាទិញ"),
    },
  };

  const enabledSteps = getEnabledFlowSteps(draft);

  const toggle = (key: keyof OrderFlowSettings) => {
    setDraft((current) => {
      const next = { ...current, [key]: !current[key] };
      // Prevent turning off all 4 workflow steps
      if (!ALL_FLOW_STEPS.some((s) => next[s])) return current;
      return next;
    });
  };

  const applyPreset = (preset: OrderFlowSettings) => setDraft(preset);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await saveOrderFlowSettings(businessId, draft);
      if (result.synced) {
        onError?.("");
        onNotice?.(t("Order status flow saved & synced online.", "បានរក្សាទុក និងធ្វើសមកាលកម្មអនឡាញ។"));
      } else {
        onError?.(result.error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h2>{t("Order status flow", "លំដាប់ស្ថានភាពការបញ្ជាទិញ")}</h2>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="miniBtn"
            onClick={() => applyPreset({ waiting: true, preparing: false, ready: false, served: true, cancelled: draft.cancelled })}
          >
            {t("Simple (Waiting → Served)", "សាមញ្ញ (រង់ចាំ → បានបម្រើ)")}
          </button>
          <button
            type="button"
            className="miniBtn"
            onClick={() => applyPreset({ waiting: true, preparing: true, ready: true, served: true, cancelled: true })}
          >
            {t("Full flow", "ពេញលេញ")}
          </button>
        </div>
      </div>

      <p className="subtitle" style={{ margin: 0 }}>
        {t("Choose which steps appear on the Orders page and kitchen progress bar.", "ជ្រើសរើសជំហានដែលត្រូវបង្ហាញនៅទំព័រការបញ្ជាទិញ។")}
      </p>

      {/* Live preview pill strip */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          padding: "10px 12px",
          borderRadius: 12,
          background: "#f5effd",
          border: "1px solid #e3d5f5",
          fontSize: "0.82rem",
          fontWeight: 700,
          color: "#4a2e78",
        }}
      >
        <span style={{ opacity: 0.7 }}>{t("Preview:", "មើលជាមុន៖")}</span>
        {enabledSteps.map((step, i) => (
          <span key={step} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ padding: "3px 9px", borderRadius: 999, background: "#ffffff", border: "1px solid #d9c9f0" }}>
              {labels[step].title}
            </span>
            {i < enabledSteps.length - 1 && <span aria-hidden="true">→</span>}
          </span>
        ))}
      </div>

      {/* Toggle rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(["waiting", "preparing", "ready", "served", "cancelled"] as const).map((key) => {
          const checked = draft[key];
          const isLastActive = key !== "cancelled" && checked && enabledSteps.length === 1;
          return (
            <label
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid #e7dff1",
                background: checked ? "#ffffff" : "#faf8fd",
                cursor: isLastActive ? "not-allowed" : "pointer",
                opacity: isLastActive ? 0.7 : 1,
              }}
            >
              <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <strong style={{ fontSize: "0.88rem", color: "#261a3b" }}>{labels[key].title}</strong>
                <small style={{ fontSize: "0.76rem", color: "#78698a" }}>{labels[key].desc}</small>
              </span>
              <input
                type="checkbox"
                checked={checked}
                disabled={isLastActive}
                onChange={() => toggle(key)}
                style={{ width: 20, height: 20, accentColor: "#65449a", cursor: isLastActive ? "not-allowed" : "pointer" }}
              />
            </label>
          );
        })}
      </div>

      <div className="settingsCardFoot">
        <button type="button" className="primaryBtn" disabled={busy} onClick={() => void save()}>
          {busy ? t("Saving…", "កំពុងរក្សាទុក…") : t("Save flow", "រក្សាទុកលំដាប់")}
        </button>
      </div>
    </section>
  );
}
