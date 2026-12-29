"use client";

import { useState } from "react";
import {
  DEFAULT_KHR_PER_USD,
  ROLE_PERMISSIONS,
  USER_ROLES,
  calculateOrderTotals,
  calculateTenderSettlement,
  formatMoney,
  tShared,
  type Currency,
  type Locale,
} from "@pos/shared";
import { tokens } from "@pos/ui";

export function PosFoundationPreview() {
  const [locale, setLocale] = useState<Locale>("en");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [unitPriceRaw, setUnitPriceRaw] = useState("250");
  const [quantityRaw, setQuantityRaw] = useState("2");
  const [exchangeRateRaw, setExchangeRateRaw] = useState(String(DEFAULT_KHR_PER_USD));
  const [taxBpsRaw, setTaxBpsRaw] = useState("1000");
  const [paidUsdRaw, setPaidUsdRaw] = useState("1000");
  const [paidKhrRaw, setPaidKhrRaw] = useState("0");

  const unitAmount = Math.max(0, Number.parseInt(unitPriceRaw, 10) || 0);
  const quantity = Math.max(1, Number.parseInt(quantityRaw, 10) || 1);
  const exchangeRate = Math.max(100, Number.parseInt(exchangeRateRaw, 10) || DEFAULT_KHR_PER_USD);
  const taxRateBps = Math.min(10_000, Math.max(0, Number.parseInt(taxBpsRaw, 10) || 0));
  const paidUsd = Math.max(0, Number.parseInt(paidUsdRaw, 10) || 0);
  const paidKhr = Math.max(0, Number.parseInt(paidKhrRaw, 10) || 0);

  const totals = calculateOrderTotals({
    lines: [{ unitAmount, quantity }],
    taxRateBps,
    currency,
    exchangeRate,
  });

  const settlement = calculateTenderSettlement(
    totals.totalAmount,
    currency,
    [
      { currency: "USD", amount: paidUsd },
      { currency: "KHR", amount: paidKhr },
    ],
    exchangeRate,
  );

  return (
    <main>
      <header>
        <div>
          <p className="eyebrow">HANG KAFE · PHASE 1 FOUNDATION</p>
          <h1>{tShared("app.name", locale)}</h1>
          <p className="subtitle">{tShared("app.tagline", locale)}</p>
        </div>
        <div className="localeToggle" role="group" aria-label={tShared("common.language", locale)}>
          <button
            type="button"
            aria-pressed={locale === "en"}
            onClick={() => setLocale("en")}
          >
            {tShared("common.english", locale)}
          </button>
          <button
            type="button"
            aria-pressed={locale === "km"}
            onClick={() => setLocale("km")}
          >
            ភាសាខ្មែរ
          </button>
        </div>
      </header>

      <div className="grid">
        <section className="card" style={{ borderTop: `3px solid ${tokens.color.accent}` }}>
          <h2>Shared Order &amp; Dual-Currency Calculator</h2>
          <div className="fieldRow">
            <label htmlFor="currency">{tShared("common.currency", locale)}</label>
            <select
              id="currency"
              value={currency}
              onChange={(event) => {
                const next = event.target.value as Currency;
                setCurrency(next);
                setUnitPriceRaw(next === "USD" ? "250" : "10000");
                setPaidUsdRaw(next === "USD" ? "1000" : "0");
                setPaidKhrRaw(next === "KHR" ? "25000" : "0");
              }}
            >
              <option value="USD">USD (cents)</option>
              <option value="KHR">KHR (whole riel)</option>
            </select>
          </div>
          <div className="fieldRow">
            <label htmlFor="unitAmount">
              Unit amount ({currency === "USD" ? "cents" : "riel"})
            </label>
            <input
              id="unitAmount"
              type="number"
              min={0}
              value={unitPriceRaw}
              onChange={(event) => setUnitPriceRaw(event.target.value)}
            />
          </div>
          <div className="fieldRow">
            <label htmlFor="quantity">Quantity</label>
            <input
              id="quantity"
              type="number"
              min={1}
              value={quantityRaw}
              onChange={(event) => setQuantityRaw(event.target.value)}
            />
          </div>
          <div className="fieldRow">
            <label htmlFor="taxBps">Tax rate (basis points, 1000 = 10%)</label>
            <input
              id="taxBps"
              type="number"
              min={0}
              max={10000}
              value={taxBpsRaw}
              onChange={(event) => setTaxBpsRaw(event.target.value)}
            />
          </div>
          <div className="fieldRow">
            <label htmlFor="exchangeRate">Exchange rate (KHR per 1 USD)</label>
            <input
              id="exchangeRate"
              type="number"
              min={100}
              value={exchangeRateRaw}
              onChange={(event) => setExchangeRateRaw(event.target.value)}
            />
          </div>

          <div className="metricRow">
            <span>{tShared("pos.subtotal", locale)}</span>
            <strong>{formatMoney(totals.subtotalAmount, currency, locale)}</strong>
          </div>
          <div className="metricRow">
            <span>{tShared("pos.tax", locale)}</span>
            <strong>{formatMoney(totals.taxAmount, currency, locale)}</strong>
          </div>
          <div className="metricRow metricTotal">
            <span>{tShared("pos.total", locale)}</span>
            <span>{formatMoney(totals.totalAmount, currency, locale)}</span>
          </div>
          <div className="metricRow">
            <span>Converted ({totals.convertedCurrency})</span>
            <strong>
              {formatMoney(totals.convertedTotalAmount, totals.convertedCurrency, locale)}
            </strong>
          </div>
        </section>

        <section className="card" style={{ borderTop: `3px solid ${tokens.color.accentWarm}` }}>
          <h2>Split-Tender Cash Settlement</h2>
          <p className="subtitle" style={{ marginBottom: 14 }}>
            Combine USD (cents) and KHR (riel) cash using integer math from <code>@pos/shared</code>.
          </p>
          <div className="fieldRow">
            <label htmlFor="paidUsd">Tendered USD (cents)</label>
            <input
              id="paidUsd"
              type="number"
              min={0}
              value={paidUsdRaw}
              onChange={(event) => setPaidUsdRaw(event.target.value)}
            />
          </div>
          <div className="fieldRow">
            <label htmlFor="paidKhr">Tendered KHR (riel)</label>
            <input
              id="paidKhr"
              type="number"
              min={0}
              value={paidKhrRaw}
              onChange={(event) => setPaidKhrRaw(event.target.value)}
            />
          </div>

          <div className="metricRow">
            <span>{tShared("pos.paid", locale)}</span>
            <strong>{formatMoney(settlement.paidAmountInDueCurrency, currency, locale)}</strong>
          </div>
          <div className="metricRow">
            <span>
              {settlement.isSettled
                ? tShared("pos.change", locale)
                : tShared("pos.remaining", locale)}
            </span>
            <strong>
              {formatMoney(
                settlement.isSettled ? settlement.changeAmount : settlement.remainingAmount,
                currency,
                locale,
              )}
            </strong>
          </div>
          <div className="metricRow">
            <span>Status</span>
            <span className={`badge ${settlement.isSettled ? "ok" : ""}`}>
              {settlement.isSettled ? "Settled" : "Balance due"}
            </span>
          </div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 20 }}>
        <h2>Shared RBAC Permission Matrix</h2>
        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Permissions</th>
              </tr>
            </thead>
            <tbody>
              {USER_ROLES.map((role) => (
                <tr key={role}>
                  <td>
                    <span className="badge">{role}</span>
                  </td>
                  <td>{ROLE_PERMISSIONS[role].join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="note">
        <strong>Phase 1 scope:</strong> Real shared packages (<code>@pos/shared</code>,{" "}
        <code>@pos/database</code>, <code>@pos/validation</code>, <code>@pos/sync</code>,{" "}
        <code>@pos/ui</code>) are live here with zero mock database data. Supabase PostgreSQL,
        multi-tenant Auth/RLS, offline IndexedDB/Dexie + SQLite adapters, and checkout endpoints
        begin in Phase 2.
      </p>
    </main>
  );
}
