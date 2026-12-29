import test from "node:test";
import assert from "node:assert/strict";
import api from "../src/index.ts";

test("health responds with service metadata and request ID", async () => {
  const response = await api.fetch(new Request("https://example.test/health"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.service, "pos-api");
  assert.equal(body.status, "ok");
  assert.ok(body.requestId);
  assert.equal(response.headers.get("X-Request-Id"), body.requestId);
});

test("meta endpoint exposes shared currencies, locales, and roles", async () => {
  const response = await api.fetch(new Request("https://example.test/api/v1/meta"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.phase, 1);
  assert.deepEqual(body.supportedCurrencies, ["USD", "KHR"]);
  assert.deepEqual(body.supportedLocales, ["en", "km"]);
  assert.equal(body.features.r2Storage, false);
});

test("OPTIONS preflight respects allowed origin and unknown routes return 404", async () => {
  const preflight = await api.fetch(
    new Request("https://example.test/api/v1/meta", {
      method: "OPTIONS",
      headers: { Origin: "https://pos.hangkafe.com" },
    }),
    { CORS_ALLOWED_ORIGIN: "https://pos.hangkafe.com" },
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://pos.hangkafe.com");

  const wrongMethod = await api.fetch(
    new Request("https://example.test/health", { method: "POST" }),
  );
  assert.equal(wrongMethod.status, 405);

  const missing = await api.fetch(new Request("https://example.test/missing"));
  assert.equal(missing.status, 404);
});

test("image upload returns 503 when R2 binding is missing and 201 when bound", async () => {
  const unbound = await api.fetch(
    new Request("https://example.test/api/v1/images", {
      method: "POST",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array([1, 2, 3, 4]),
    }),
  );
  assert.equal(unbound.status, 503);

  const store = new Map();
  const mockR2 = {
    async put(key, value, options) {
      store.set(key, { value: new Uint8Array(value), httpMetadata: options?.httpMetadata });
    },
    async get(key) {
      const item = store.get(key);
      if (!item) return null;
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(item.value);
            controller.close();
          },
        }),
        httpMetadata: item.httpMetadata,
      };
    },
  };

  const uploadRes = await api.fetch(
    new Request("https://example.test/api/v1/images", {
      method: "POST",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array([82, 73, 70, 70]),
    }),
    { POS_IMAGES: mockR2 },
  );
  assert.equal(uploadRes.status, 201);
  const uploaded = await uploadRes.json();
  assert.match(uploaded.key, /^products\/.+\.webp$/);
  assert.equal(uploaded.bytes, 4);

  const getRes = await api.fetch(new Request(uploaded.url), { POS_IMAGES: mockR2 });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get("Content-Type"), "image/webp");
  assert.equal((await getRes.arrayBuffer()).byteLength, 4);

  const badType = await api.fetch(
    new Request("https://example.test/api/v1/images", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "not-an-image",
    }),
    { POS_IMAGES: mockR2 },
  );
  assert.equal(badType.status, 415);
});
