import test from "node:test";
import assert from "node:assert/strict";
import {
  isUuid,
  optionalText,
  requiredText,
  validateBranchCode,
  validateCreateBranch,
  validateCreateBusiness,
  validateCreateProduct,
  validateEmail,
  validateExchangeRate,
  validatePassword,
  validateStaffInvite,
  validateSyncEnvelope,
} from "../src/index.ts";

const BIZ_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";
const OP_ID = "33333333-3333-4333-8333-333333333333";
const ENTITY_ID = "44444444-4444-4444-8444-444444444444";

test("primitive validators", () => {
  assert.equal(requiredText("  Hang Kafe  ", 20), "Hang Kafe");
  assert.equal(optionalText("   ", 20), null);
  assert.equal(isUuid(BIZ_ID), true);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(validateEmail("  Owner@HangKafe.com "), "owner@hangkafe.com");
  assert.throws(() => validateEmail("bad-email"));
  assert.equal(validatePassword("super-secret-123"), "super-secret-123");
  assert.throws(() => validatePassword("short"));
  assert.equal(validateExchangeRate(4100), 4100);
  assert.throws(() => validateExchangeRate(10));
  assert.equal(validateBranchCode("pp01"), "PP01");
  assert.throws(() => validateBranchCode("a"));
});

test("business and branch payload validation", () => {
  const validBiz = validateCreateBusiness({
    name: "Hang Kafe BKK1",
    slug: "hang-kafe-bkk1",
    defaultCurrency: "USD",
    defaultLocale: "km",
    exchangeRateKhrPerUsd: 4100,
    taxRateBps: 1000,
    email: "hello@hangkafe.com",
  });
  assert.equal(validBiz.ok, true);

  const invalidBiz = validateCreateBusiness({
    name: "",
    slug: "INVALID SLUG",
    defaultCurrency: "EUR",
    defaultLocale: "fr",
    exchangeRateKhrPerUsd: 50,
  });
  assert.equal(invalidBiz.ok, false);
  if (!invalidBiz.ok) {
    assert.ok(invalidBiz.errors.name);
    assert.ok(invalidBiz.errors.slug);
    assert.ok(invalidBiz.errors.defaultCurrency);
    assert.ok(invalidBiz.errors.defaultLocale);
    assert.ok(invalidBiz.errors.exchangeRateKhrPerUsd);
  }

  const branch = validateCreateBranch({
    businessId: BIZ_ID,
    code: "SR01",
    name: "Siem Reap Central",
  });
  assert.equal(branch.ok, true);
});

test("product, staff invite, and sync envelope validation", () => {
  const product = validateCreateProduct({
    businessId: BIZ_ID,
    categoryId: null,
    name: "Iced Latte",
    nameKm: "កាហ្វេឡាតេទឹកកក",
    barcode: "8850001234567",
    currency: "USD",
    unitAmount: 250,
    costAmount: 90,
    trackInventory: true,
  });
  assert.equal(product.ok, true);

  const badProduct = validateCreateProduct({
    businessId: "bad",
    name: "Test",
    barcode: "bad barcode!",
    currency: "USD",
    unitAmount: -1,
  });
  assert.equal(badProduct.ok, false);

  const invite = validateStaffInvite({
    businessId: BIZ_ID,
    email: "cashier@hangkafe.com",
    displayName: "Sokha",
    role: "cashier",
    branchIds: [BRANCH_ID],
  });
  assert.equal(invite.ok, true);

  const envelope = validateSyncEnvelope({
    id: OP_ID,
    idempotencyKey: "tablet-1:tx-1",
    businessId: BIZ_ID,
    branchId: BRANCH_ID,
    deviceId: "tablet-1",
    entityType: "sale",
    entityId: ENTITY_ID,
    action: "create",
    clientUpdatedAt: "2026-12-28T03:00:00Z",
  });
  assert.equal(envelope.ok, true);

  const badEnvelope = validateSyncEnvelope({
    id: OP_ID,
    idempotencyKey: "",
    businessId: BIZ_ID,
    branchId: BRANCH_ID,
    deviceId: "tablet-1",
    entityType: "unknown_table",
    entityId: ENTITY_ID,
    action: "truncate",
    clientUpdatedAt: "invalid-date",
  });
  assert.equal(badEnvelope.ok, false);
});
