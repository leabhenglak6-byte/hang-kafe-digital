import test from "node:test";
import assert from "node:assert/strict";
import { isLocale } from "../src/index.ts";
test("accept only supported locales", () => {
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("km"), true);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(null), false);
});
