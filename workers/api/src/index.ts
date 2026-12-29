import {
  DEFAULT_KHR_PER_USD,
  DEFAULT_KHR_ROUNDING_STEP,
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  USER_ROLES,
  generateId,
} from "../../../packages/shared/src/index.ts";

interface R2PutOptions {
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

interface R2ObjectBody {
  body: ReadableStream<Uint8Array>;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

interface R2BucketLike {
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: R2PutOptions): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
}

export interface ApiEnv {
  CORS_ALLOWED_ORIGIN?: string;
  POS_IMAGES?: R2BucketLike;
  PUBLIC_IMAGE_BASE_URL?: string;
}

const API_VERSION = "0.2.0";
const SERVICE_NAME = "pos-api";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB after client-side optimization

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function buildHeaders(request: Request, env?: ApiEnv, requestId?: string): Headers {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });

  if (requestId) headers.set("X-Request-Id", requestId);

  const origin = request.headers.get("Origin");
  const allowedOrigin = env?.CORS_ALLOWED_ORIGIN;
  const isLocalDevOrigin =
    origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000";
  if (
    origin &&
    (isLocalDevOrigin || (allowedOrigin && (allowedOrigin === "*" || allowedOrigin === origin)))
  ) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Request-Id, X-Idempotency-Key, X-Device-Id",
    );
    headers.set("Vary", "Origin");
  }

  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  request: Request,
  env?: ApiEnv,
  requestId?: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildHeaders(request, env, requestId),
  });
}

// Service liveness, metadata, and Cloudflare R2 optimized image upload/serving.
export default {
  async fetch(request: Request, env?: ApiEnv): Promise<Response> {
    const requestId = request.headers.get("X-Request-Id") ?? generateId();
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: buildHeaders(request, env, requestId) });
    }

    if (url.pathname === "/health") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed", requestId }, 405, request, env, requestId);
      }
      return jsonResponse(
        {
          service: SERVICE_NAME,
          status: "ok",
          version: API_VERSION,
          requestId,
        },
        200,
        request,
        env,
        requestId,
      );
    }

    if (url.pathname === "/api/v1/meta") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed", requestId }, 405, request, env, requestId);
      }
      return jsonResponse(
        {
          service: SERVICE_NAME,
          version: API_VERSION,
          phase: 1,
          supportedCurrencies: SUPPORTED_CURRENCIES,
          supportedLocales: SUPPORTED_LOCALES,
          roles: USER_ROLES,
          defaultExchangeRateKhrPerUsd: DEFAULT_KHR_PER_USD,
          defaultKhrRoundingStep: DEFAULT_KHR_ROUNDING_STEP,
          features: {
            database: false,
            auth: false,
            sync: false,
            r2Storage: Boolean(env?.POS_IMAGES),
          },
          requestId,
        },
        200,
        request,
        env,
        requestId,
      );
    }

    // Upload optimized product image to Cloudflare R2
    if (url.pathname === "/api/v1/images") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed", requestId }, 405, request, env, requestId);
      }
      if (!env?.POS_IMAGES) {
        return jsonResponse(
          {
            error: "Cloudflare R2 bucket (POS_IMAGES) is not bound yet.",
            requestId,
          },
          503,
          request,
          env,
          requestId,
        );
      }

      const rawType = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
      const ext = ALLOWED_IMAGE_TYPES[rawType];
      if (!ext) {
        return jsonResponse(
          {
            error: "Unsupported image type. Use WebP, JPEG, or PNG.",
            requestId,
          },
          415,
          request,
          env,
          requestId,
        );
      }

      const buffer = await request.arrayBuffer();
      if (buffer.byteLength === 0) {
        return jsonResponse({ error: "Empty image payload.", requestId }, 400, request, env, requestId);
      }
      if (buffer.byteLength > MAX_IMAGE_BYTES) {
        return jsonResponse(
          { error: "Image is larger than 2 MB after optimization.", requestId },
          413,
          request,
          env,
          requestId,
        );
      }

      const key = `products/${generateId()}.${ext}`;
      await env.POS_IMAGES.put(key, buffer, {
        httpMetadata: {
          contentType: rawType,
          cacheControl: "public, max-age=31536000, immutable",
        },
      });

      const baseUrl = env.PUBLIC_IMAGE_BASE_URL?.replace(/\/$/, "");
      const publicUrl = baseUrl
        ? `${baseUrl}/${key}`
        : `${url.origin}/api/v1/images/${encodeURIComponent(key)}`;

      return jsonResponse(
        {
          key,
          url: publicUrl,
          bytes: buffer.byteLength,
          contentType: rawType,
          requestId,
        },
        201,
        request,
        env,
        requestId,
      );
    }

    // Serve uploaded image from Cloudflare R2
    if (url.pathname.startsWith("/api/v1/images/") && request.method === "GET") {
      if (!env?.POS_IMAGES) {
        return jsonResponse(
          { error: "Cloudflare R2 bucket (POS_IMAGES) is not bound yet.", requestId },
          503,
          request,
          env,
          requestId,
        );
      }
      const key = decodeURIComponent(url.pathname.slice("/api/v1/images/".length));
      if (!key || key.includes("..")) {
        return jsonResponse({ error: "Invalid image key.", requestId }, 400, request, env, requestId);
      }
      const object = await env.POS_IMAGES.get(key);
      if (!object) {
        return jsonResponse({ error: "Image not found.", requestId }, 404, request, env, requestId);
      }
      const headers = new Headers({
        "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
        "Cache-Control": object.httpMetadata?.cacheControl ?? "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      return new Response(object.body, { status: 200, headers });
    }

    return jsonResponse({ error: "Not found", requestId }, 404, request, env, requestId);
  },
};
