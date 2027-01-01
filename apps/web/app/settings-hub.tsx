"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { Locale } from "@pos/shared";
import { WorkspaceIcon } from "./workspace-icon";
import { PRODUCT_CARD_THEMES, type ProductCardTheme } from "./product-card-theme";
import "./settings-hub.css";

type SettingsSectionKey = "store" | "display" | "printing" | "alerts";

export function SettingsHub({
  locale,
  isOwner,
  canManageCatalog,
  busy,
  settingsRate,
  setSettingsRate,
  settingsTaxBps,
  setSettingsTaxBps,
  onSaveBusinessSettings,
  productCardTheme,
  productThemeDraft,
  setProductThemeDraft,
  onSaveProductCardTheme,
  publicMenuCard,
  sellLayoutCard,
  cashierThemeCard,
  printerRoutingCard,
  receiptPrintCard,
  orderFlowCard,
  telegramAlertCard,
  paymentTypesCard,
}: {
  locale: Locale;
  isOwner: boolean;
  canManageCatalog: boolean;
  busy: boolean;
  settingsRate: string;
  setSettingsRate: (v: string) => void;
  settingsTaxBps: string;
  setSettingsTaxBps: (v: string) => void;
  onSaveBusinessSettings: (e: FormEvent) => Promise<void>;
  productCardTheme: ProductCardTheme;
  productThemeDraft: ProductCardTheme;
  setProductThemeDraft: (theme: ProductCardTheme) => void;
  onSaveProductCardTheme: () => Promise<void>;
  publicMenuCard?: ReactNode;
  sellLayoutCard?: ReactNode;
  cashierThemeCard?: ReactNode;
  printerRoutingCard?: ReactNode;
  receiptPrintCard?: ReactNode;
  orderFlowCard?: ReactNode;
  telegramAlertCard?: ReactNode;
  paymentTypesCard?: ReactNode;
}) {
  const t = (en: string, km: string) => (locale === "km" ? km : en);

  const sections: Array<{
    key: SettingsSectionKey;
    icon: "revenue" | "layout" | "receipt" | "orders";
    title: string;
    subtitle: string;
  }> = [
    {
      key: "store",
      icon: "revenue",
      title: t("Store & Finance", "ហាង និងហិរញ្ញវត្ថុ"),
      subtitle: t("Currency, tax & payments", "រូបិយប័ណ្ណ ពន្ធ និងការទូទាត់"),
    },
    ...(isOwner
      ? [
          {
            key: "display" as const,
            icon: "layout" as const,
            title: t("Menu & Display", "ម៉ឺនុយ និងរូបរាង"),
            subtitle: t("Public QR, layout & themes", "ម៉ឺនុយ QR និងស្បែក"),
          },
          {
            key: "printing" as const,
            icon: "receipt" as const,
            title: t("Printing & Kitchen", "ការព្រីន និងផ្ទះបាយ"),
            subtitle: t("Receipts & printer routing", "វិក្កយបត្រ និងម៉ាស៊ីនព្រីន"),
          },
          {
            key: "alerts" as const,
            icon: "orders" as const,
            title: t("Alerts", "ការជូនដំណឹង"),
            subtitle: t("Telegram notifications", "ការជូនដំណឹង Telegram"),
          },
        ]
      : []),
  ];

  const [active, setActive] = useState<SettingsSectionKey>("store");
  const currentSection = sections.find((s) => s.key === active) ?? sections[0]!;
  const taxPercent = (() => {
    const val = Number.parseFloat(settingsTaxBps);
    if (!Number.isFinite(val)) return "0.0%";
    return `${(val / 100).toFixed(1)}%`;
  })();

  return (
    <div className="settingsHub">
      {/* Category Navigation (Sidebar on desktop, scrollable pills on mobile) */}
      <nav className="settingsNav" aria-label={t("Settings categories", "ប្រភេទការកំណត់")}>
        {sections.map((section) => (
          <button
            key={section.key}
            type="button"
            className="settingsNavBtn"
            aria-pressed={currentSection.key === section.key}
            onClick={() => setActive(section.key)}
          >
            <span className="settingsNavIcon">
              <WorkspaceIcon name={section.icon} size={18} />
            </span>
            <span className="settingsNavText">
              <strong>{section.title}</strong>
              <small>{section.subtitle}</small>
            </span>
          </button>
        ))}
      </nav>

      {/* Active Settings Pane */}
      <div className="settingsContent">
        <div className="settingsSectionHead">
          <h2>{currentSection.title}</h2>
          <p>{currentSection.subtitle}</p>
        </div>

        {currentSection.key === "store" && (
          <>
            {isOwner && (
              <form className="card" onSubmit={onSaveBusinessSettings}>
                <h2>{t("Business Settings", "ការកំណត់ហាង")}</h2>
                <div className="settingsBizGrid">
                  <div className="fieldRow">
                    <label htmlFor="settingsRate">{t("Exchange Rate (KHR per 1 USD)", "អត្រាប្តូរប្រាក់ (KHR ក្នុង 1 USD)")}</label>
                    <input
                      id="settingsRate"
                      type="number"
                      min={100}
                      value={settingsRate}
                      onChange={(event) => setSettingsRate(event.target.value)}
                    />
                  </div>
                  <div className="fieldRow">
                    <div className="settingsFieldHead">
                      <label htmlFor="settingsTaxBps">{t("Tax Rate (basis points)", "អត្រាពន្ធ (bps)")}</label>
                      <span className="settingsPercentPill">= {taxPercent}</span>
                    </div>
                    <input
                      id="settingsTaxBps"
                      type="number"
                      min={0}
                      max={10000}
                      value={settingsTaxBps}
                      onChange={(event) => setSettingsTaxBps(event.target.value)}
                    />
                  </div>
                </div>
                <div className="settingsCardFoot">
                  <button type="submit" className="primaryBtn" disabled={busy}>
                    {busy ? t("Saving…", "កំពុងរក្សាទុក…") : t("Save Settings", "រក្សាទុកការកំណត់")}
                  </button>
                </div>
              </form>
            )}
            {canManageCatalog && paymentTypesCard}
          </>
        )}

        {currentSection.key === "display" && isOwner && (
          <>
            {publicMenuCard}
            {sellLayoutCard}
            <section className="card">
              <h2>{t("Product card theme", "រូបរាងកាតផលិតផល")}</h2>
              <div className="productThemeChoices">
                {PRODUCT_CARD_THEMES.map((theme) => (
                  <label key={theme} className={productThemeDraft === theme ? "selected" : ""}>
                    <input
                      type="radio"
                      name="productCardTheme"
                      checked={productThemeDraft === theme}
                      onChange={() => setProductThemeDraft(theme)}
                    />
                    <span className={`productThemePreview ${theme}`} aria-hidden="true">
                      <i />
                      <b />
                      <b />
                    </span>
                    {theme === "pastel"
                      ? t("Soft pastel", "ពណ៌ស្រាល")
                      : theme === "classic"
                        ? t("Classic white", "ស បុរាណ")
                        : t("Compact list", "បញ្ជីបង្រួម")}
                  </label>
                ))}
              </div>
              <div className="settingsCardFoot">
                <button
                  type="button"
                  className="primaryBtn"
                  disabled={busy || productThemeDraft === productCardTheme}
                  onClick={() => void onSaveProductCardTheme()}
                >
                  {busy ? t("Saving…", "កំពុងរក្សាទុក…") : t("Save product card theme", "រក្សាទុករូបរាង")}
                </button>
              </div>
            </section>
            {cashierThemeCard}
          </>
        )}

        {currentSection.key === "printing" && isOwner && (
          <>
            {orderFlowCard}
            {receiptPrintCard}
            {printerRoutingCard}
          </>
        )}

        {currentSection.key === "alerts" && isOwner && telegramAlertCard}
      </div>
    </div>
  );
}
