import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_KHR_PER_USD,
  addMoney,
  applyBasisPoints,
  calculateOrderTotals,
  calculateTenderSettlement,
  convertMoney,
  createIdempotencyKey,
  formatMoney,
  formatReceiptNumber,
  generateId,
  hasPermission,
  isCurrency,
  isUserRole,
  lineTotal,
  roundToStep,
  subtractMoney,
  sumMoney,
  tShared,
} from "../src/index.ts";

test("line totals and arithmetic use safe integer units", () => {
  assert.equal(lineTotal(125, 3), 375);
  assert.equal(addMoney(125, 250), 375);
  assert.equal(subtractMoney(500, 125), 375);
  assert.equal(sumMoney([100, 250, 50]), 400);
  assert.throws(() => lineTotal(1, 0));
  assert.throws(() => lineTotal(Number.MAX_SAFE_INTEGER, 2));
  assert.throws(() => addMoney(Number.MAX_SAFE_INTEGER, 1));
});

test("currency guards, conversion, and KHR rounding", () => {
  assert.equal(isCurrency("USD"), true);
  assert.equal(isCurrency("KHR"), true);
  assert.equal(isCurrency("EUR"), false);
  assert.match(formatMoney(125, "USD"), /1\.25/);
  assert.match(formatMoney(4000, "KHR"), /4,000/);
  assert.equal(roundToStep(4149, 100), 4100);
  assert.equal(roundToStep(4150, 100), 4200);
  assert.equal(convertMoney(250, "USD", "KHR", 4100, 100), 10300);
  assert.equal(convertMoney(250, "USD", "KHR", 4100, 1), 10250);
  assert.equal(convertMoney(10250, "KHR", "USD", 4100), 250);
  assert.equal(convertMoney(500, "USD", "USD", DEFAULT_KHR_PER_USD), 500);
  assert.throws(() => convertMoney(100, "USD", "KHR", 0));
});

test("order totals with modifiers, discounts, and VAT", () => {
  const totals = calculateOrderTotals({
    lines: [
      { unitAmount: 250, modifierTotal: 50, quantity: 2, discountAmount: 100 },
      { unitAmount: 150, quantity: 1 },
    ],
    orderDiscountAmount: 50,
    taxRateBps: 1000,
    currency: "USD",
    exchangeRate: 4100,
  });
  // Line 1: (250 + 50) * 2 = 600, discount 100
  // Line 2: 150
  // Subtotal: 750, line discounts: 100, order discount: 50 -> taxable 600
  // Tax 10%: 60 -> total 660 cents ($6.60)
  assert.equal(totals.subtotalAmount, 750);
  assert.equal(totals.discountTotalAmount, 150);
  assert.equal(totals.taxableAmount, 600);
  assert.equal(totals.taxAmount, 60);
  assert.equal(totals.totalAmount, 660);
  assert.equal(totals.convertedCurrency, "KHR");
  assert.equal(totals.convertedTotalAmount, 27100);
  assert.equal(applyBasisPoints(1000, 1000), 100);
  assert.throws(() =>
    calculateOrderTotals({
      lines: [{ unitAmount: 100, quantity: 1, discountAmount: 200 }],
      currency: "USD",
    }),
  );
});

test("split-tender USD and KHR cash settlement", () => {
  const settled = calculateTenderSettlement(
    500,
    "USD",
    [
      { currency: "USD", amount: 300 },
      { currency: "KHR", amount: 12300 },
    ],
    4100,
  );
  // 12300 KHR / 4100 = 300 cents -> total paid = 600 cents, change = 100 cents
  assert.equal(settled.isSettled, true);
  assert.equal(settled.paidAmountInDueCurrency, 600);
  assert.equal(settled.changeAmount, 100);
  assert.equal(settled.remainingAmount, 0);

  const partial = calculateTenderSettlement(
    500,
    "USD",
    [{ currency: "USD", amount: 200 }],
    4100,
  );
  assert.equal(partial.isSettled, false);
  assert.equal(partial.remainingAmount, 300);
  assert.equal(partial.changeAmount, 0);
});

test("IDs, receipt numbers, roles, and shared translations", () => {
  const id = generateId();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(
    formatReceiptNumber("pp01", 7, new Date("2026-12-28T00:00:00Z")),
    "PP01-261228-00007",
  );
  assert.equal(createIdempotencyKey("tablet-1", "tx-1"), "tablet-1:tx-1");
  assert.equal(isUserRole("owner"), true);
  assert.equal(isUserRole("superuser"), false);
  assert.equal(hasPermission("owner", "business:billing"), true);
  assert.equal(hasPermission("cashier", "pos:sell"), true);
  assert.equal(hasPermission("cashier", "staff:manage"), false);
  assert.equal(hasPermission("viewer", "pos:sell"), false);
  assert.equal(tShared("pos.total", "en"), "Total");
  assert.equal(tShared("pos.total", "km"), "សរុប");
});
