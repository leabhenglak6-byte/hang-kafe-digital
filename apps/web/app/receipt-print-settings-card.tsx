"use client";

import { useEffect, useState } from "react";

export type ReceiptPaperWidth = "58mm" | "80mm" | "A4";
const OPTIONS: Array<{ value: ReceiptPaperWidth; title: string; detail: string }> = [
  { value: "58mm", title: "58 mm", detail: "Compact thermal" },
  { value: "80mm", title: "80 mm", detail: "Standard thermal" },
  { value: "A4", title: "A4", detail: "Full page" },
];

export function receiptPrintStorageKey(businessId: string) { return `hang-kafe-receipt-width-${businessId}`; }

export function ReceiptPrintSettingsCard({ businessId, onNotice }: { businessId: string; onNotice: (message: string) => void }) {
  const [width, setWidth] = useState<ReceiptPaperWidth>("80mm");
  useEffect(() => {
    const saved = window.localStorage.getItem(receiptPrintStorageKey(businessId));
    if (saved === "58mm" || saved === "80mm" || saved === "A4") setWidth(saved);
  }, [businessId]);

  const save = (value: ReceiptPaperWidth) => {
    setWidth(value);
    window.localStorage.setItem(receiptPrintStorageKey(businessId), value);
    onNotice(`Receipt and table bill print size set to ${value}.`);
  };

  return <section className="card receiptPrintSettingsCard">
    <div><h2>Receipt &amp; table bill</h2><p>Choose the paper size for printed receipts and table bills on this device.</p></div>
    <div className="receiptPaperChoices" role="group" aria-label="Receipt paper size">
      {OPTIONS.map(option => <button type="button" key={option.value} aria-pressed={width === option.value}
        className={width === option.value ? "selected" : ""} onClick={() => save(option.value)}>
        <strong>{option.title}</strong><small>{option.detail}</small>
      </button>)}
    </div>
  </section>;
}
